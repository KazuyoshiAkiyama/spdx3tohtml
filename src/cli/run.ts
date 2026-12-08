import { readFile, writeFile } from 'node:fs/promises';
import packageJson from '../../package.json' with { type: 'json' };
import { DocumentError, parseDocument, serializeDocument } from '../model/document.ts';
import { renderPage } from '../html/page.ts';
import { outputPath, parseCli, resolveInput } from './args.ts';
import { ServeError, startServer } from './serve.ts';

export const VERSION = packageJson.version;

export const HELP = `使い方: spdx3tohtml [入力ファイル] [オプション]

オプション:
  -o, --output <パス>   出力先。- は標準出力。省略時は入力ファイル名の拡張子を .html に替えてカレントディレクトリへ書く
  -t, --title <文字列>  HTML の title。省略時は SPDX Workbench
      --serve           127.0.0.1 だけで生成した HTML を配信し続ける
  -p, --port <番号>     --serve のポート。省略時は 4173。0 は空きポート
  -h, --help            使い方を表示して終了する
  -v, --version         バージョンを表示して終了する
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
      return fail(io, 2, '入力を読めません');
    }
  }

  let document;
  try {
    document = parseDocument(text);
  } catch (error) {
    const message = error instanceof DocumentError ? error.message : '入力は JSON ではありません';
    return fail(io, 2, message);
  }

  const html = renderPage({
    title: parsed.title,
    css: assets.css,
    js: assets.js,
    documentJson: serializeDocument(document),
  });
  const destination = outputPath(io.cwd, parsed.input, parsed.output);
  if (destination === null) {
    io.stdout.write(html);
  } else {
    try {
      await writeFile(destination, html);
    } catch {
      return fail(io, 3, '出力を書けません');
    }
  }

  if (!parsed.serve) return 0;
  try {
    const server = await startServer(html, parsed.port);
    io.stdout.write(`${server.url}\n`);
    await serveUntilStop(io.signal, server.close);
    return 0;
  } catch (error) {
    const message = error instanceof ServeError ? error.message : '配信に失敗しました';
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

async function readStdin(stdin: AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function fail(io: CliIo, code: number, message: string): number {
  io.stderr.write(`${message.endsWith('\n') ? message : `${message}\n`}`);
  return code;
}
