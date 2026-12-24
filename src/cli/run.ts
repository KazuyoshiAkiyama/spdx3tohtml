import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { constants as osConstants } from 'node:os';
import { basename } from 'node:path';
import { addAbortSignal, Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import type { SpdxDocument } from '../model/document.ts';
import type { Lang, PageInput, Views } from '../html/page.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { TOOL_VERSION } from '../model/version.ts';
import type { UnmatchedProduct, VexStatement } from '../model/vex.ts';
import { defaultTitle, outputPath, parseCli, RECOMPUTE_COMMAND, resolveInput, type ParsedCli } from './args.ts';
import { ConfigError } from '../config/columns.ts';
import { parseColumnConfig } from './config.ts';
import { oneLine } from './one-line.ts';
import { parseOpenVex, VexError } from './openvex.ts';
import { recomputeVerificationCodes } from './verification-code.ts';
import { themeCss, THEME_NAMES, type ThemeName } from '../html/themes.ts';
import { ServeError, startServer } from './serve.ts';
import { openOutput, OutputError, put, readDocument, streamPage, StreamError, writeDocument, type ChunkSource, type InputFacts, type Output } from './stream.ts';

const HELP = `Usage: spdx3tohtml [input file] [options]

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

const RECOMPUTE_HELP = `Usage: spdx3tohtml ${RECOMPUTE_COMMAND} [input file] [options]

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
  signal?: StopSignal;
}

interface StopSignal extends AbortSignal {
  readonly reason: 'SIGINT' | 'SIGTERM';
}

type Assets = { css: string; js: string; graph: string; notices: string; defaultConfig: string; licenseTexts: () => LicenseTexts };
type Convert = Extract<ParsedCli, { kind: 'convert' }>;

export async function run(argv: string[], io: CliIo, assets: Assets): Promise<number> {
  const parsed = parseCli(argv);
  if (parsed.kind === 'help') {
    io.stdout.write(HELP);
    return 0;
  }
  if (parsed.kind === 'version') {
    io.stdout.write(`${TOOL_VERSION}\n`);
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
  if (parsed.kind === 'recompute') {
    if (parsed.input === null && io.stdinIsTTY) return fail(io, 1, RECOMPUTE_HELP);
    const document = await documentFrom(io, parsed.input, 'the output', '');
    return typeof document === 'number' ? document : recompute(io, parsed.input, parsed.output, document);
  }
  if (parsed.input === null && io.stdinIsTTY) return fail(io, 1, HELP);

  const extras = await loadExtras(io, parsed);
  if (typeof extras === 'number') return extras;
  let diff: { name: string; document: SpdxDocument } | undefined;
  if (parsed.diff !== null) {
    if (parsed.view === 'graph') return fail(io, 2, '--diff needs a table, and --view graph writes none');
    const prefix = `${oneLine(basename(parsed.diff))}: `;
    const base = await documentFrom(io, parsed.diff, 'the page', prefix);
    if (typeof base === 'number') return base;
    diff = { name: basename(parsed.diff), document: base };
  }
  const destination = outputPath(io.cwd, parsed.input, parsed.output);
  if (destination !== null) {
    const named: [string, string | null][] = [['--diff', parsed.diff], ['--config', parsed.config], ['--icon', parsed.icon], ...parsed.vex.map((path): [string, string] => ['--vex', path])];
    const clash = await outputClash(io, destination, parsed.input, named);
    if (clash !== null) return clash;
  }
  const written = await writeAtomically(io, destination, async (output) => {
    const read = await streamPage({
      source: inputSource(io, parsed.input),
      page: pageInput({ ...parsed, title: parsed.title ?? defaultTitle(parsed.input) }, assets, extras),
      ...(diff === undefined ? {} : { diff }),
      list: parsed.licenseTexts ? assets.licenseTexts : null,
      vex: extras.vex,
      put: (text) => put(output.sink, text),
    });
    output.sink.end();
    await finished(output.sink);
    return { read, html: parsed.serve ? await readFile(output.temporary).catch(() => null) : null };
  });
  if (typeof written === 'number') return written;
  const { read, html } = written;
  warn(io, inputWarnings(read.facts, 'the page', ''));
  warn(io, unmatchedWarnings(read.unmatched));

  if (!parsed.serve) return 0;
  if (html === null) return fail(io, 3, 'Serving failed');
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

function pageInput(options: { title: string; theme: ThemeName; lang: Lang; edit: boolean; view: Views }, assets: Pick<PageInput, 'css' | 'js' | 'graph' | 'notices'>, { icon, columns, vex }: Extras): Omit<PageInput, 'licenseTexts'> {
  return {
    title: options.title,
    css: `${assets.css}${themeCss(options.theme)}`,
    js: assets.js,
    graph: assets.graph,
    notices: assets.notices,
    lang: options.lang,
    ...(icon === null ? {} : { icon }),
    ...(options.edit ? {} : { edit: false }),
    ...(options.view === 'both' ? {} : { view: options.view }),
    ...(columns === null ? {} : { columns }),
    ...(vex.length === 0 ? {} : { vex: JSON.stringify(vex) }),
  };
}

function unmatchedWarnings(unmatched: readonly UnmatchedProduct[]): string[] {
  return [...new Set(unmatched.map(({ source, label }) => `${source}: ${label === '' ? 'a product without a package URL' : oneLine(label)} matches no package`))];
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

function inputSource(io: CliIo, input: string | null): ChunkSource {
  const source = input === null ? io.stdin : createReadStream(resolveInput(io.cwd, input), { highWaterMark: 1 << 20 });
  if (!(source instanceof Readable)) return source;
  // Node.js throws an 'error' event that has no listener; the iteration still reports the error, an abort included.
  source.on('error', () => {});
  return io.signal === undefined ? source : addAbortSignal(io.signal, source);
}

// Node.js reads a pending signal in the poll phase of the event loop, and only the second of two setImmediate callbacks is sure to come after one.
// A shell reports a command that signal N stopped as exit code 128 + N.
async function stopped(io: CliIo): Promise<number | null> {
  for (let turn = 0; turn < 2; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  return io.signal?.aborted ? 128 + osConstants.signals[io.signal.reason] : null;
}

async function documentFrom(io: CliIo, input: string | null, holder: string, prefix: string): Promise<SpdxDocument | number> {
  let read;
  try {
    read = await readDocument(inputSource(io, input));
  } catch (error) {
    if (!(error instanceof StreamError)) throw error;
    return await stopped(io) ?? fail(io, 2, `${prefix}${error.message}`);
  }
  warn(io, inputWarnings(read.facts, holder, prefix));
  return read.document;
}

function inputWarnings({ replaced, inexactNumbers }: InputFacts, holder: string, prefix: string): string[] {
  return [
    ...(replaced ? [`${prefix}the input held invalid UTF-8, and those bytes were replaced with U+FFFD`] : []),
    ...(inexactNumbers > 0 ? [`${prefix}${inexactNumbers} ${inexactNumbers === 1 ? 'number' : 'numbers'} in the input cannot be carried exactly, and ${holder} holds a different value`] : []),
  ];
}

function warn(io: CliIo, lines: readonly string[]): void {
  for (const line of lines) io.stderr.write(`Warning: ${line}\n`);
}

async function recompute(io: CliIo, input: string | null, output: string | null, document: SpdxDocument): Promise<number> {
  const result = recomputeVerificationCodes(document);
  const destination = output === null ? null : resolveInput(io.cwd, output);
  const clash = destination === null ? null : await outputClash(io, destination, input, []);
  if (clash !== null) return clash;
  const report = (): void => {
    for (const line of result.skipped) io.stderr.write(`Warning: skipped ${line}\n`);
    io.stderr.write(`Recomputed ${result.recomputed} package verification ${result.recomputed === 1 ? 'code' : 'codes'}, ${result.changed} changed, ${result.skipped.length} skipped\n`);
  };
  const written = await writeAtomically(io, destination, async ({ sink }) => {
    await writeDocument(result.document, (text) => put(sink, text));
    sink.end();
    await finished(sink);
    if (destination === null && (await stopped(io)) === null) report();
  });
  if (typeof written === 'number') return written;
  if (destination !== null) report();
  return 0;
}

async function writeAtomically<T extends object | void>(io: CliIo, destination: string | null, write: (output: Output) => Promise<T>): Promise<T | number> {
  let output;
  try {
    output = await openOutput(destination, io.stdout);
  } catch (error) {
    return fail(io, 3, error instanceof OutputError ? error.message : 'Cannot write the output');
  }
  try {
    const value = await write(output);
    const stop = await stopped(io);
    if (stop !== null) {
      await output.abort();
      return stop;
    }
    await output.commit();
    return value;
  } catch (error) {
    await output.abort();
    return await stopped(io) ?? (error instanceof StreamError ? fail(io, 2, error.message) : fail(io, 3, 'Cannot write the output'));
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

async function outputClash(io: CliIo, destination: string, input: string | null, named: readonly [string, string | null][]): Promise<number | null> {
  if (input !== null && await sameFile(resolveInput(io.cwd, input), destination)) return fail(io, 1, 'The output path is the input file');
  for (const [option, path] of named) {
    if (path !== null && await sameFile(resolveInput(io.cwd, path), destination)) return fail(io, 1, `The output path is the file that ${option} names`);
  }
  return null;
}

async function sameFile(left: string, right: string): Promise<boolean> {
  try {
    const [one, other] = await Promise.all([stat(left, { bigint: true }), stat(right, { bigint: true })]);
    // An inode number of 0 identifies no file, so the real paths decide.
    if (one.ino === 0n || other.ino === 0n) return await realpath(left) === await realpath(right);
    return one.dev === other.dev && one.ino === other.ino;
  } catch {
    return false;
  }
}

function fail(io: CliIo, code: number, message: string): number {
  io.stderr.write(`${message.endsWith('\n') ? message : `${message}\n`}`);
  return code;
}
