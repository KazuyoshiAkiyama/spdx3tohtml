// Stops the kernel in a later click, and where WebAssembly is off at the start, and makes an edit that it refuses, and checks that the page says so. Cuts the page at three places. Also checks that the hashes get their random number first, and that a page of --serve opens.
// usage: node scripts/kernel-trap.mjs <page.html>, of the command with --view table
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { trackPending, waitForRender } from './wait-for-render.mjs';

const { chromium } = createRequire(new URL('./browser/package.json', import.meta.url))('playwright');
const url = pathToFileURL(resolve(process.argv[2])).href, browser = await chromium.launch();
let failures = 0;
const expect = (what, wanted, found) => { if (wanted !== found) failures++; console.log(wanted === found ? 'ok' : 'FAILED', what, JSON.stringify(found.slice(0, 90))); };
const appText = (page) => page.locator('#app').innerText();

{
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const { instantiate } = WebAssembly;
    // The kernel gets ranks for a column that it does not have, which is a trap of its own code.
    WebAssembly.instantiate = async (...args) => {
      const { instance, module } = await instantiate(...args), { exports } = instance;
      window.called = [];
      const seen = Object.fromEntries(Object.entries(exports).map(([name, value]) => [name, typeof value === 'function' ? (...given) => { window.called.push(name); return value(...given); } : value]));
      return { module, instance: { exports: { ...seen, view: () => (window.isBroken ? exports.set_ranks(0, 999) : exports.view()) } } };
    };
  });
  await page.goto(url);
  await page.waitForSelector('.tabulator-row');
  expect('the first call', 'seed', await page.evaluate(() => window.called[0]));
  await page.evaluate(() => { window.isBroken = true; });
  await page.locator('[tabulator-field="c-name"] .column-title').click();
  await page.waitForFunction(() => !document.querySelector('.tabulator-row'));
  expect('a trap in a sort', 'The page stopped because of a fault or because the memory was full. Reload it to go on. Changes that were not exported are lost', await appText(page));
}
{
  const page = await browser.newPage(), cell = page.locator('.tabulator-row').first().locator('[tabulator-field="c-id"]');
  await page.addInitScript(trackPending);
  await page.goto(url);
  await page.locator('[data-role="mode-edit"]').click();
  await cell.scrollIntoViewIfNeeded();
  const before = await cell.innerText();
  await cell.dblclick();
  await page.keyboard.press('Control+A');
  await page.evaluate(() => document.execCommand('insertText', false, 'i'.repeat(40_000)));
  await page.keyboard.press('Enter');
  await waitForRender(page);
  expect('a refused edit', 'The change was refused: operation 0: more than 32768 bytes in an id', await page.locator('[data-role="clip-status"]').innerText());
  await page.keyboard.press('Escape');
  await waitForRender(page);
  expect('the cell after it', before, await cell.innerText());
}
{
  const html = readFileSync(resolve(process.argv[2]), 'latin1'), folder = mkdtempSync(join(tmpdir(), 'spdx3-cut-')), file = join(folder, 'cut.html');
  for (const [where, mark] of [['style', '<style>'], ['program', '<script id="app-script">'], ['document', 'id="image">']]) {
    writeFileSync(file, html.slice(0, html.indexOf(mark) + 2000), 'latin1');
    const page = await browser.newPage();
    await page.goto(pathToFileURL(file).href);
    await page.waitForFunction(() => /^Cannot/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
    expect(`a page that is cut in the ${where}`, 'Cannot read the input. The file is damaged or cut off. Get it again', (await page.locator('body').innerText()).trim());
    await page.close();
  }
  rmSync(folder, { recursive: true });
}
{
  const page = await browser.newPage();
  await page.addInitScript(() => { WebAssembly.instantiate = () => Promise.reject(new WebAssembly.CompileError('code generation disallowed by embedder')); });
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#app').innerText !== '');
  expect('a browser that refuses the module', 'This page needs WebAssembly, and it is not available here. Open the page in a newer browser, or turn WebAssembly on. If the page is part of a website, ask its operator to allow WebAssembly', await appText(page));
}
{
  const page = await browser.newPage();
  await page.addInitScript(() => { delete window.WebAssembly; });
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#app').innerText.startsWith('This page needs'));
  expect('a browser without WebAssembly', 'This page needs WebAssembly, and it is not available here. Open the page in a newer browser, or turn WebAssembly on. If the page is part of a website, ask its operator to allow WebAssembly', await appText(page));
}
{
  const page = await browser.newPage(), fromRoot = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
  const command = spawn(process.execPath, [fromRoot('dist/cli.js'), fromRoot('fixtures/yocto-like-sample.spdx.json'), '-o', `${resolve(process.argv[2])}.served.html`, '--serve', '-p', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const [served] = await once(command.stdout, 'data');
  await page.goto(String(served).trim());
  await page.waitForFunction(() => document.querySelector('.tabulator-row') || document.querySelector('#app').innerText.startsWith('This page needs'));
  expect('a page of --serve', 'opens', await page.locator('.tabulator-row').count() > 0 ? 'opens' : await appText(page));
  command.kill();
}
await browser.close();
process.exitCode = failures > 0 ? 1 : 0;
