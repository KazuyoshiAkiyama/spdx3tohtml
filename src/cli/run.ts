import { readFile, realpath, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import packageJson from '../../package.json' with { type: 'json' };
import { DocumentError, parseDocument, serializeDocument, type SpdxDocument } from '../model/document.ts';
import { renderPage } from '../html/page.ts';
import { packText } from '../html/packed.ts';
import { namesLicense, usedTexts, type LicenseTexts } from '../model/license-texts.ts';
import { vexFacts, type VexStatement } from '../model/vex.ts';
import { defaultTitle, outputPath, parseCli, RECOMPUTE_COMMAND, resolveInput } from './args.ts';
import { ConfigError } from '../config/columns.ts';
import { parseColumnConfig } from './config.ts';
import { oneLine, parseOpenVex, VexError } from './openvex.ts';
import { recomputeVerificationCodes } from './verification-code.ts';
import { themeCss, THEME_NAMES } from '../html/themes.ts';
import { ServeError, startServer } from './serve.ts';

export const VERSION = packageJson.version;

export const HELP = `Usage: spdx3tohtml [input file] [options]

Options:
  -o, --output <path>   Output path. - writes to stdout. The default replaces a .json or .jsonld suffix with .html in the current directory. Standard input writes spdx3tohtml.html
  -t, --title <text>    HTML title. The default is the name of the input file without its .json or .jsonld suffix. Standard input uses spdx3tohtml
      --lang <ja|en>    Initial language of the page. The default is en
      --icon <file>     Image for the favicon and the header: png, svg, jpg or ico
      --theme <name>    Colors of the page. The default is default. One of:
${themeLines()}
      --edit <on|off>   off writes a page without Edit mode, which can read and save the document, not change it. The default is on
      --view <both|table|graph>
                        table writes a page with the tables only, graph a page with the graph only. The default is both
      --config <file>   YAML file that sets the columns of the tables: which columns, their order, and their settings. Any SPDX property of a table's elements can be a column. The default is the layout that --print-default-config prints
      --vex <file>      OpenVEX 0.2.x file whose statements the page shows: a Vulnerabilities tab, and a status badge on each package that a statement names. Give the option again for more files. A later file wins over an earlier one, and a file wins over the document. It needs a table, so --view graph is an error
      --diff <file>     Older SPDX 3 document to compare with. The page shows the input file and marks in the tables what was added, removed, and changed since the older one. It cannot edit or save. It needs a table, so --view graph is an error
      --compress        Compress the document inside the page, and the older one of --diff, with gzip. The page is smaller and decompresses them when it opens. Save HTML writes a compressed page again. It needs a browser that has DecompressionStream. The default is off
      --license-texts <on|off>
                        off leaves out the texts of the SPDX License List. By default the page shows the text of a license that the document names by its identifier on the list without its text. The saved document never holds these texts
      --print-default-config
                        Print the default column configuration, with a comment on every column and setting, and exit
      --serve           Keep serving the HTML on 127.0.0.1 only
  -p, --port <number>   Port for --serve. The default is 4173. 0 picks a free port
  -h, --help            Show usage and exit
  -v, --version         Show the version and exit

Subcommand:
  spdx3tohtml ${RECOMPUTE_COMMAND} [input file] [-o <path>]
                        Compute each PackageVerificationCode again and write the document as JSON
`;

function themeLines(): string {
  const lines: string[] = [];
  for (let at = 0; at < THEME_NAMES.length; at += 4) lines.push(`                        ${THEME_NAMES.slice(at, at + 4).join(', ')}`);
  return lines.join(',\n');
}

export const RECOMPUTE_HELP = `Usage: spdx3tohtml ${RECOMPUTE_COMMAND} [input file] [options]

Reads an SPDX 3 JSON-LD document and computes again every PackageVerificationCode
that a package carries in verifiedUsing, from the SHA-1 hashes of the files that
the package contains. The input file is not changed.

Options:
  -o, --output <path>   Output path. The default, and -, write to stdout
  -h, --help            Show usage and exit
`;

export interface CliIo {
  stdin: AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  cwd: string;
  stdinIsTTY: boolean;
  signal?: AbortSignal;
}

export async function run(
  argv: string[],
  io: CliIo,
  assets: { css: string; js: string; notices: string; defaultConfig: string; licenseTexts: () => LicenseTexts },
): Promise<number> {
  const parsed = parseCli(argv);
  if (parsed.kind === 'help') {
    io.stdout.write(HELP);
    return 0;
  }
  if (parsed.kind === 'version') {
    io.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (parsed.kind === 'default-config') {
    io.stdout.write(assets.defaultConfig);
    return 0;
  }
  if (parsed.kind === 'recompute-help') {
    io.stdout.write(RECOMPUTE_HELP);
    return 0;
  }
  if (parsed.kind === 'error') return fail(io, 1, parsed.message);

  const read = await readDocument(io, parsed.input, parsed.kind === 'recompute' ? RECOMPUTE_HELP : HELP, parsed.kind === 'recompute' ? 'the output' : 'the page');
  if (typeof read === 'number') return read;
  const document = read;
  if (parsed.kind === 'recompute') return recompute(io, parsed.input, parsed.output, document);

  let icon: string | null = null;
  if (parsed.icon !== null) {
    const type = iconType(parsed.icon);
    if (type === null) return fail(io, 1, 'The icon is not a png, svg, jpg or ico file');
    try {
      icon = `data:${type};base64,${(await readFile(resolveInput(io.cwd, parsed.icon))).toString('base64')}`;
    } catch {
      return fail(io, 2, 'Cannot read the icon');
    }
  }
  let columns: string | null = null;
  if (parsed.config !== null) {
    let source: string;
    try {
      source = await readFile(resolveInput(io.cwd, parsed.config), 'utf8');
    } catch {
      return fail(io, 2, 'Cannot read the config file');
    }
    try {
      columns = JSON.stringify(parseColumnConfig(source));
    } catch (error) {
      if (error instanceof ConfigError) return fail(io, 2, error.message);
      throw error;
    }
  }
  let vex: readonly VexStatement[] = [];
  if (parsed.vex.length > 0 && parsed.view === 'graph') return fail(io, 2, '--vex needs a table, and --view graph writes none');
  for (const path of parsed.vex) {
    let source: string;
    try {
      source = await readFile(resolveInput(io.cwd, path), 'utf8');
    } catch {
      return fail(io, 2, `Cannot read the OpenVEX file ${path}`);
    }
    try {
      vex = vex.concat(parseOpenVex(source, basename(path)));
    } catch (error) {
      if (error instanceof VexError) return fail(io, 2, oneLine(error.message));
      throw error;
    }
  }
  let old: SpdxDocument | null = null;
  if (parsed.diff !== null) {
    if (parsed.view === 'graph') return fail(io, 2, '--diff needs a table, and --view graph writes none');
    const base = await readDocument(io, parsed.diff, HELP, 'the page', `${oneLine(basename(parsed.diff))}: `);
    if (typeof base === 'number') return base;
    old = base;
  }
  warnUnmatched(io, document, vex);
  const licenseTexts = parsed.licenseTexts && namesLicense(document) ? usedTexts(assets.licenseTexts(), document) : null;
  const embed = async (json: string): Promise<string> => (parsed.compress ? packText(json) : json);
  const html = renderPage({
    title: parsed.title ?? defaultTitle(parsed.input),
    css: `${assets.css}${themeCss(parsed.theme)}`,
    js: assets.js,
    documentJson: await embed(serializeDocument(document)),
    notices: assets.notices,
    lang: parsed.lang,
    ...(icon === null ? {} : { icon }),
    ...(parsed.edit ? {} : { edit: false }),
    ...(parsed.view === 'both' ? {} : { view: parsed.view }),
    ...(columns === null ? {} : { columns }),
    ...(vex.length === 0 ? {} : { vex: JSON.stringify(vex) }),
    ...(licenseTexts === null ? {} : { licenseTexts: JSON.stringify(licenseTexts) }),
    ...(old === null || parsed.diff === null ? {} : { diff: { name: basename(parsed.diff), documentJson: await embed(serializeDocument(old)) } }),
    ...(parsed.compress ? { packed: true } : {}),
  });
  const destination = outputPath(io.cwd, parsed.input, parsed.output);
  if (destination === null) {
    io.stdout.write(html);
  } else {
    if (parsed.input !== null && await samePath(resolveInput(io.cwd, parsed.input), destination)) {
      return fail(io, 1, 'The output path is the input file');
    }
    if (parsed.diff !== null && await samePath(resolveInput(io.cwd, parsed.diff), destination)) {
      return fail(io, 1, 'The output path is the file that --diff names');
    }
    try {
      await writeFile(destination, html);
    } catch {
      return fail(io, 3, 'Cannot write the output');
    }
  }

  if (!parsed.serve) return 0;
  try {
    const server = await startServer(html, parsed.port);
    io.stdout.write(`${server.url}\n`);
    await serveUntilStop(io.signal, server.close);
    return 0;
  } catch (error) {
    const message = error instanceof ServeError ? error.message : 'Serving failed';
    return fail(io, 3, message);
  }
}

function warnUnmatched(io: CliIo, document: SpdxDocument, vex: readonly VexStatement[]): void {
  const lines = new Set<string>();
  for (const { product, claims } of vexFacts(document, vex).findings) {
    if (product?.kind !== 'unmatched') continue;
    for (const { source } of claims) lines.add(`Warning: ${source}: ${product.label === '' ? 'a product without a package URL' : oneLine(product.label)} matches no package\n`);
  }
  for (const line of lines) io.stderr.write(line);
}

const ICON_TYPE: Readonly<Record<string, string>> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  ico: 'image/x-icon',
};

function iconType(path: string): string | null {
  const extension = /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
  return Object.hasOwn(ICON_TYPE, extension) ? ICON_TYPE[extension] ?? null : null;
}

async function readDocument(io: CliIo, input: string | null, help: string, holder: string, prefix = ''): Promise<SpdxDocument | number> {
  let bytes: Uint8Array;
  if (input === null) {
    if (io.stdinIsTTY) return fail(io, 1, help);
    bytes = await readStdin(io.stdin);
  } else {
    try {
      bytes = await readFile(resolveInput(io.cwd, input));
    } catch {
      return fail(io, 2, `${prefix}Cannot read the input`);
    }
  }
  const decoded = decodeInput(bytes);

  let document;
  let inexactNumbers = 0;
  try {
    document = parseDocument(decoded.text, { onInexactNumber: () => { inexactNumbers += 1; } });
  } catch (error) {
    const message = error instanceof DocumentError ? error.message : 'The input is not JSON';
    return fail(io, 2, `${prefix}${message}`);
  }
  if (decoded.replaced) {
    io.stderr.write(`Warning: ${prefix}the input held invalid UTF-8, and those bytes were replaced with U+FFFD\n`);
  }
  if (inexactNumbers > 0) {
    io.stderr.write(`Warning: ${prefix}${inexactNumbers} ${inexactNumbers === 1 ? 'number' : 'numbers'} in the input cannot be carried exactly, and ${holder} holds a different value\n`);
  }
  return document;
}

async function recompute(io: CliIo, input: string | null, output: string | null, document: SpdxDocument): Promise<number> {
  const result = recomputeVerificationCodes(document);
  const json = serializeDocument(result.document);
  if (output === null) {
    io.stdout.write(json);
  } else {
    const destination = resolveInput(io.cwd, output);
    if (input !== null && await samePath(resolveInput(io.cwd, input), destination)) {
      return fail(io, 1, 'The output path is the input file');
    }
    try {
      await writeFile(destination, json);
    } catch {
      return fail(io, 3, 'Cannot write the output');
    }
  }
  for (const line of result.skipped) io.stderr.write(`Warning: skipped ${line}\n`);
  io.stderr.write(`Recomputed ${result.recomputed} package verification ${result.recomputed === 1 ? 'code' : 'codes'}, ${result.changed} changed, ${result.skipped.length} skipped\n`);
  return 0;
}

async function serveUntilStop(signal: AbortSignal | undefined, close: () => Promise<void>): Promise<void> {
  if (signal?.aborted) {
    await close();
    return;
  }
  await new Promise<void>((resolve) => {
    if (!signal) return;
    signal.addEventListener('abort', () => {
      void close().then(() => resolve());
    }, { once: true });
  });
}

async function samePath(left: string, right: string): Promise<boolean> {
  try {
    return await realpath(left) === await realpath(right);
  } catch {
    return false;
  }
}

async function readStdin(stdin: AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function decodeInput(bytes: Uint8Array): { text: string; replaced: boolean } {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), replaced: false };
  } catch {
    return { text: new TextDecoder('utf-8', { fatal: false }).decode(bytes), replaced: true };
  }
}

function fail(io: CliIo, code: number, message: string): number {
  io.stderr.write(`${message.endsWith('\n') ? message : `${message}\n`}`);
  return code;
}
