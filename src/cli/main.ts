import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';
import { GRAPH_SCRIPT } from '../html/page.ts';
import { run } from './run.ts';

const here = dirname(fileURLToPath(import.meta.url));
const controller = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => controller.abort(signal));

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  process.stderr.write(`${error.message}\n`);
  process.exit(3);
});

try {
  const code = await run(process.argv.slice(2), {
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    cwd: process.cwd(),
    stdinIsTTY: Boolean(process.stdin.isTTY),
    signal: controller.signal,
  }, {
    css: readFileSync(join(here, 'app.css'), 'utf8'),
    js: readFileSync(join(here, 'app.js'), 'utf8'),
    graph: readFileSync(join(here, GRAPH_SCRIPT.file), 'utf8'),
    notices: readFileSync(join(here, 'notices.json'), 'utf8'),
    defaultConfig: readFileSync(join(here, 'default-columns.yaml'), 'utf8'),
    licenseTexts: () => JSON.parse(brotliDecompressSync(readFileSync(join(here, 'license-texts.json.br'))).toString()),
  });
  process.exitCode = code;
} catch (error) {
  const message = error instanceof Error ? error.message : 'Unexpected failure';
  process.stderr.write(`${message}\n`);
  process.exitCode = 3;
}
