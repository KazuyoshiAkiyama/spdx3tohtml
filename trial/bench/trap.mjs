// Stops the kernel in a later click, and where WebAssembly is off at the start, and checks that the page says so.
// usage: node trap.mjs <kernel.html>
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(new URL('../../scripts/browser/package.json', import.meta.url))('playwright');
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
      return { module, instance: { exports: { ...exports, view: () => (window.isBroken ? exports.set_ranks(0, 999) : exports.view()) } } };
    };
  });
  await page.goto(url);
  await page.waitForSelector('.tabulator-row');
  await page.evaluate(() => { window.isBroken = true; });
  await page.locator('[tabulator-field="c-name"] .column-title').click();
  await page.waitForTimeout(300);
  expect('a trap in a sort', 'Cannot read the input', await appText(page));
}
{
  const page = await browser.newPage();
  await page.addInitScript(() => { WebAssembly.instantiate = () => Promise.reject(new WebAssembly.CompileError('code generation disallowed by embedder')); });
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#app').innerText !== '');
  expect('a browser that refuses the module', 'This browser cannot open or export this page. Open it in a newer browser', await appText(page));
}
await browser.close();
process.exitCode = failures > 0 ? 1 : 0;
