import { readFile, realpath, writeFile } from 'node:fs/promises';
import packageJson from '../../package.json' with { type: 'json' };
import { DocumentError, parseDocument, serializeDocument } from '../model/document.ts';
import { renderPage } from '../html/page.ts';
import { outputPath, parseCli, resolveInput } from './args.ts';
import { ServeError, startServer } from './serve.ts';

export const VERSION = packageJson.version;

export const HELP = `Usage: spdx3tohtml [input file] [options]

Options:
  -o, --output <path>   Output path. - writes to stdout. The default replaces a .json or .jsonld suffix with .html in the current directory. Standard input writes spdx3tohtml.html
  -t, --title <text>    HTML title. The default is spdx3tohtml
      --lang <ja|en>    Initial language of the page. The default is en
      --serve           Keep serving the HTML on 127.0.0.1 only
  -p, --port <number>   Port for --serve. The default is 4173. 0 picks a free port
  -h, --help            Show usage and exit
  -v, --version         Show the version and exit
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
  assets: { css: string; js: string },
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
  if (parsed.kind === 'error') return fail(io, 1, parsed.message);

  let text: string;
  if (parsed.input === null) {
    if (io.stdinIsTTY) return fail(io, 1, HELP);
    text = await readStdin(io.stdin);
  } else {
    try {
      text = await readFile(resolveInput(io.cwd, parsed.input), 'utf8');
    } catch {
      return fail(io, 2, 'Cannot read the input');
    }
  }

  let document;
  try {
    document = parseDocument(text);
  } catch (error) {
    const message = error instanceof DocumentError ? error.message : 'The input is not JSON';
    return fail(io, 2, message);
  }

  const html = renderPage({
    title: parsed.title,
    css: assets.css,
    js: assets.js,
    documentJson: serializeDocument(document),
    lang: parsed.lang,
  });
  const destination = outputPath(io.cwd, parsed.input, parsed.output);
  if (destination === null) {
    io.stdout.write(html);
  } else {
    if (parsed.input !== null && await samePath(resolveInput(io.cwd, parsed.input), destination)) {
      return fail(io, 1, 'The output path is the input file');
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

async function readStdin(stdin: AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function fail(io: CliIo, code: number, message: string): number {
  io.stderr.write(`${message.endsWith('\n') ? message : `${message}\n`}`);
  return code;
}
