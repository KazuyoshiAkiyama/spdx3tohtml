import { constants } from 'node:buffer';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { gzipSync } from 'node:zlib';
import packageJson from '../../package.json' with { type: 'json' };
import { DocumentError, parseDocument, serializeWhole, type SpdxDocument } from '../model/document.ts';
import { renderPage } from '../html/page.ts';
import type { Packed } from '../html/packed.ts';
import { namesLicense, usedTexts, type LicenseTexts } from '../model/license-texts.ts';
import { vexFacts, type VexStatement } from '../model/vex.ts';
import { defaultTitle, outputPath, parseCli, RECOMPUTE_COMMAND, resolveInput, type ParsedCli } from './args.ts';
import { ConfigError } from '../config/columns.ts';
import { parseColumnConfig } from './config.ts';
import { oneLine } from './one-line.ts';
import { parseOpenVex, VexError } from './openvex.ts';
import { rootKeyProblemOf } from './root-keys.ts';
import { recomputeVerificationCodes } from './verification-code.ts';
import { themeCss, THEME_NAMES } from '../html/themes.ts';
import { ServeError, startServer } from './serve.ts';
import { openChunks, openFile, openOutput, STREAM_FROM, streamPage, StreamError, WHOLE_UP_TO, wholeRefusal, type InputFacts, type Opened, type PageInput } from './stream.ts';

export const VERSION = packageJson.version;

const pack = (json: string): Packed => gzipSync(json, { level: 6 }).toString('base64') as Packed;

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

type Assets = { css: string; js: string; notices: string; defaultConfig: string; licenseTexts: () => LicenseTexts };
type Convert = Extract<ParsedCli, { kind: 'convert' }>;
type Streamed = Extract<Opened, { kind: 'stream' }>;

export async function run(
  argv: string[],
  io: CliIo,
  assets: Assets,
  limits = { streamFrom: STREAM_FROM, wholeUpTo: WHOLE_UP_TO },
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

  const recomputing = parsed.kind === 'recompute';
  const wholeReader = recomputing ? 'the rehash command' : parsed.diff !== null ? '--diff' : parsed.serve ? '--serve' : null;
  const tooLargeFrom = limits.wholeUpTo + 1;
  const opened = await openInput(io, parsed.input, recomputing ? RECOMPUTE_HELP : HELP, '', wholeReader === null ? limits.streamFrom : tooLargeFrom);
  if (typeof opened === 'number') return opened;
  if (opened.kind === 'stream') {
    if (wholeReader === null && parsed.kind === 'convert') return runStreamed(io, parsed, opened, assets);
    return fail(io, 2, wholeRefusal(opened.atLeast, limits.wholeUpTo, wholeReader ?? 'the rehash command'));
  }
  const document = parseInput(io, opened.bytes, recomputing ? 'the output' : 'the page', '');
  if (typeof document === 'number') return document;
  if (parsed.kind === 'recompute') return recompute(io, parsed.input, parsed.output, document);

  const extras = await loadExtras(io, parsed);
  if (typeof extras === 'number') return extras;
  const { vex } = extras;
  let diff: { name: string; packedDocument: Packed } | null = null;
  if (parsed.diff !== null) {
    if (parsed.view === 'graph') return fail(io, 2, '--diff needs a table, and --view graph writes none');
    const prefix = `${oneLine(basename(parsed.diff))}: `;
    const opened = await openInput(io, parsed.diff, HELP, prefix, tooLargeFrom);
    if (typeof opened === 'number') return opened;
    if (opened.kind === 'stream') return fail(io, 2, `${prefix}${wholeRefusal(opened.atLeast, limits.wholeUpTo, '--diff')}`);
    const base = parseInput(io, opened.bytes, 'the page', prefix);
    if (typeof base === 'number') return base;
    const oldJson = serialize(io, base, prefix);
    if (typeof oldJson === 'number') return oldJson;
    diff = { name: basename(parsed.diff), packedDocument: pack(oldJson) };
  }
  if (vex.length > 0) warnUnmatched(io, document, vex);
  const json = serialize(io, document, '');
  if (typeof json === 'number') return json;
  const licenseTexts = parsed.licenseTexts && namesLicense(document) ? usedTexts(assets.licenseTexts(), document) : null;
  const html = renderPage({
    ...pageInput(parsed, assets, extras),
    packedDocument: pack(json),
    ...(licenseTexts === null ? {} : { licenseTexts: JSON.stringify(licenseTexts) }),
    ...(diff === null ? {} : { diff }),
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

interface Extras {
  icon: string | null;
  columns: string | null;
  vex: readonly VexStatement[];
}

async function loadExtras(io: CliIo, parsed: Convert): Promise<Extras | number> {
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
  return { icon, columns, vex };
}

function pageInput(parsed: Convert, assets: Assets, { icon, columns, vex }: Extras): PageInput {
  return {
    title: parsed.title ?? defaultTitle(parsed.input),
    css: `${assets.css}${themeCss(parsed.theme)}`,
    js: assets.js,
    notices: assets.notices,
    lang: parsed.lang,
    ...(icon === null ? {} : { icon }),
    ...(parsed.edit ? {} : { edit: false }),
    ...(parsed.view === 'both' ? {} : { view: parsed.view }),
    ...(columns === null ? {} : { columns }),
    ...(vex.length === 0 ? {} : { vex: JSON.stringify(vex) }),
  };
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

async function openInput(io: CliIo, input: string | null, help: string, prefix: string, streamFrom: number): Promise<Opened | number> {
  if (input === null) return io.stdinIsTTY ? fail(io, 1, help) : openChunks(io.stdin, streamFrom);
  try {
    return await openFile(resolveInput(io.cwd, input), streamFrom);
  } catch {
    return fail(io, 2, `${prefix}Cannot read the input`);
  }
}

function parseInput(io: CliIo, bytes: Uint8Array, holder: string, prefix: string): SpdxDocument | number {
  const decoded = decodeInput(bytes);

  let document;
  let inexactNumbers = 0;
  try {
    document = parseDocument(decoded.text, { onInexactNumber: () => { inexactNumbers += 1; } });
  } catch (error) {
    if (!(error instanceof DocumentError)) return fail(io, 2, `${prefix}The input is not JSON`);
    // A problem of the root keys comes before a problem of @graph, because the stream path cannot know which of two @graph keys JSON.parse keeps.
    return fail(io, 2, `${prefix}${(isObjectText(decoded.text) ? rootKeyProblemOf(decoded.text) : null) ?? error.message}`);
  }
  const problem = rootKeyProblemOf(decoded.text);
  if (problem !== null) return fail(io, 2, `${prefix}${problem}`);
  warnInput(io, { replaced: decoded.replaced, inexactNumbers }, holder, prefix);
  return document;
}

function isObjectText(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

function warnInput(io: CliIo, { replaced, inexactNumbers }: InputFacts, holder: string, prefix: string): void {
  if (replaced) {
    io.stderr.write(`Warning: ${prefix}the input held invalid UTF-8, and those bytes were replaced with U+FFFD\n`);
  }
  if (inexactNumbers > 0) {
    io.stderr.write(`Warning: ${prefix}${inexactNumbers} ${inexactNumbers === 1 ? 'number' : 'numbers'} in the input cannot be carried exactly, and ${holder} holds a different value\n`);
  }
}

async function runStreamed(io: CliIo, parsed: Convert, input: Streamed, assets: Assets): Promise<number> {
  const extras = await loadExtras(io, parsed);
  if (typeof extras === 'number') return extras;
  const { vex } = extras;
  const destination = outputPath(io.cwd, parsed.input, parsed.output);
  if (destination !== null && parsed.input !== null && await samePath(resolveInput(io.cwd, parsed.input), destination)) {
    return fail(io, 1, 'The output path is the input file');
  }
  let output;
  try {
    output = await openOutput(destination, io.stdout);
  } catch {
    return fail(io, 3, 'Cannot write the output');
  }
  let read;
  try {
    read = await streamPage({ source: input.source, page: pageInput(parsed, assets, extras), list: parsed.licenseTexts ? assets.licenseTexts() : null, vex, sink: output.sink });
    await output.commit();
  } catch (error) {
    await output.abort();
    return error instanceof StreamError ? fail(io, 2, error.message) : fail(io, 3, 'Cannot write the output');
  }
  warnInput(io, read.facts, 'the page', '');
  if (read.unmatched !== null) warnUnmatched(io, read.unmatched, vex);
  else if (vex.length > 0) io.stderr.write('Warning: the products of --vex are not checked against the packages, because the input is read as a stream and the check needs vulnerabilities that the stream path did not keep\n');
  return 0;
}

async function recompute(io: CliIo, input: string | null, output: string | null, document: SpdxDocument): Promise<number> {
  const result = recomputeVerificationCodes(document);
  const json = serialize(io, result.document, '');
  if (typeof json === 'number') return json;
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

function serialize(io: CliIo, document: SpdxDocument, prefix: string): string | number {
  try {
    return serializeWhole(document, constants.MAX_STRING_LENGTH);
  } catch (error) {
    if (error instanceof DocumentError) return fail(io, 2, `${prefix}${error.message}`);
    throw error;
  }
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
