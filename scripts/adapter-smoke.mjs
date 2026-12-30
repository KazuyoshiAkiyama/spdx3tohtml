// Opens a page with an adapter from a server, and checks what only a browser enforces: the policy, and the origin of a sandboxed frame.
// usage: node scripts/adapter-smoke.mjs <document.json>, after npm run build
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(new URL('./browser/package.json', import.meta.url))('playwright');
const root = fileURLToPath(new URL('..', import.meta.url)), folder = mkdtempSync(join(tmpdir(), 'spdx3-adapter-')), text = readFileSync(resolve(process.argv[2]));
let failures = 0;
const expect = (what, wanted, found) => { const isRight = JSON.stringify(wanted) === JSON.stringify(found); if (!isRight) failures++; console.log(isRight ? 'ok' : 'FAILED', what, JSON.stringify(found)?.slice(0, 200)); };

const requests = [], asked = Promise.withResolvers();
let holds = true, html = '';
async function serve(answer) {
  const server = createServer(answer).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}
const data = (request, response) => {
  requests.push({ to: request.headers.host, origin: request.headers.origin, cookie: request.headers.cookie });
  response.writeHead(200, { 'access-control-allow-origin': '*' }).end('{}');
};
const listed = await serve(data), unlisted = await serve(data);
const own = await serve(async (request, response) => {
  if (request.url === '/document') {
    if (holds) asked.resolve(response);
    else response.end(text);
  } else if (request.url === '/save') {
    const parts = await request.toArray();
    requests.push({ saved: Buffer.concat(parts).toString() });
    response.end();
  } else if (request.url === '/frame') response.setHeader('content-type', 'text/html').end('<iframe sandbox="allow-scripts" src="/viewer"></iframe>');
  else response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'session=1' }).end(html);
});
writeFileSync(join(folder, 'adapter.js'), `globalThis.spdx3tohtmlAdapter = {
  apiVersion: 1, name: 'Smoke',
  async load({ signal }) {
    globalThis.reached = await Promise.all(${JSON.stringify([listed.origin, unlisted.origin])}.map((url) => fetch(url).then(() => true, () => false)));
    if (origin === 'null') return { text: 'no document' };
    return { text: await (await fetch('/document', { signal })).text(), title: 'loaded' };
  },
  async save({ text }) { await fetch('/save', { method: 'POST', body: text }); },
};`);
const made = spawnSync(process.execPath, [join(root, 'dist', 'cli.js'), '--adapter', join(folder, 'adapter.js'), '--adapter-connect', 'self', '--adapter-connect', listed.origin, '--lang', 'en', '-o', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 });
if (made.status !== 0) throw new Error(made.stderr);
html = made.stdout;

const browser = await chromium.launch();
try {
  const page = await browser.newPage(), button = page.locator('[data-role="adapter-button"]');
  await page.goto(`${own.origin}/viewer`);
  const pending = await asked.promise;
  expect('a listed and an unlisted origin', [true, false], await page.evaluate(() => globalThis.reached));
  expect('the requests that arrived', [new URL(listed.origin).host], requests.map(({ to }) => to));
  const closed = once(pending, 'close');
  await button.click();
  await closed;
  expect('the button after Cancel', 'Try again', await button.innerText());
  holds = false;
  await button.click();
  await page.locator('[data-role="save"]').waitFor();
  expect('the title', 'loaded', await page.title());
  requests.length = 0;
  await page.keyboard.press('Control+s');
  await page.locator('[data-role="export-notice-text"]').waitFor();
  expect('the notice after a save', true, (await page.locator('[data-role="export-notice-text"]').innerText()).startsWith('Smoke saved the document.'));
  expect('the elements that were saved', JSON.parse(text)['@graph'].length, JSON.parse(requests[0].saved)['@graph'].length);

  requests.length = 0;
  await page.goto(`${own.origin}/frame`);
  await page.frameLocator('iframe').locator('[data-role="adapter-button"]:has-text("Try again")').waitFor();
  expect('the request of a sandboxed frame', [{ to: new URL(listed.origin).host, origin: 'null' }], requests);
} finally {
  await browser.close();
  for (const { server } of [own, listed, unlisted]) {
    server.closeAllConnections();
    server.close();
  }
  rmSync(folder, { recursive: true, force: true });
}
console.log(failures === 0 ? 'ADAPTER OK' : 'ADAPTER FAIL');
process.exitCode = failures === 0 ? 0 : 1;
