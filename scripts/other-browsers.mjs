// A short use of one page in Firefox or WebKit, the engine of Safari. Chromium has scripts/browser-smoke.mjs.
// usage: xvfb-run -a node scripts/other-browsers.mjs <firefox | webkit>, after npm run build
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonInPage } from '../test/support/page-json.ts';
import { IMAGE_ID } from '../src/html/documents.ts';
import { DEADLINE, trackPending, waitForRender } from './wait-for-render.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const engine = process.argv[2];
const { [engine]: browserType } = createRequire(new URL('./browser/package.json', import.meta.url))('playwright');
const folder = mkdtempSync(join(tmpdir(), 'spdx3-browser-')), html = join(folder, 'page.html');
const made = spawnSync(process.execPath, [join(root, 'dist', 'cli.js'), join(root, 'fixtures', 'small-package.spdx.json'), '--lang', 'en', '-o', html], { encoding: 'utf8' });
assert.equal(made.status, 0, made.stderr);

// Firefox has no WebGL without a screen.
const browser = await browserType.launch({ headless: engine !== 'firefox' });
try {
  const page = await browser.newPage({ acceptDownloads: true }), errors = [];
  page.setDefaultTimeout(DEADLINE / 4);
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.addInitScript(trackPending);
  await page.goto(pathToFileURL(html).href);
  await waitForRender(page);
  // The name in a row is a link to the graph.
  const pressRow = () => page.locator('.tabulator-row').first().locator('[tabulator-field="c-version"]').click();
  const role = (name) => page.locator(`[data-role="${name}"]`);
  const step = async (name, run) => {
    await run();
    await waitForRender(page);
    assert.deepEqual(errors, [], `${name}: the page reported an error`);
    console.log('ok', name);
  };

  await step('table', async () => {
    await pressRow();
    await page.locator('#details-panel textarea[data-key="name"]').waitFor();
  });
  await step('graph', async () => {
    await role('graph-view').click();
    await waitForRender(page);
    const drawn = await page.evaluate(() => document.querySelector('#graph').labelBoxes().length);
    assert.ok(drawn > 0, 'the graph draws no label');
  });
  await step('package tree', async () => {
    await role('packages-view').click();
    await waitForRender(page);
    await role('card-row').first().locator('.card').click();
    await role('card-details').locator('h2').waitFor();
  });
  await step('edit and undo', async () => {
    await role('table-view').click();
    await role('mode-edit').click();
    await waitForRender(page);
    const name = page.locator('#details-panel textarea[data-key="name"]');
    await pressRow();
    const before = await name.inputValue();
    for (const text of ['undone', 'kept']) {
      await name.fill(text);
      await name.press('Tab');
      await waitForRender(page);
      if (text === 'kept') break;
      await role('undo').click();
      await waitForRender(page);
      assert.equal(await name.inputValue(), before, 'Undo did not restore the name');
    }
  });
  await step('save', async () => {
    const saved = page.waitForEvent('download');
    await page.keyboard.press('Control+s');
    const savedPage = readFileSync(await (await saved).path(), 'utf8');
    assert.ok(JSON.parse(jsonInPage(savedPage, IMAGE_ID.main))['@graph'].some((element) => element.name === 'kept'), 'the saved file lacks the edit');
  });
  console.log(`${engine} ${browser.version()} OK`);
} finally {
  await browser.close();
  rmSync(folder, { recursive: true, force: true });
}
