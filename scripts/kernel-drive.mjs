// Drives two pages of one document with the same mouse and keys, and compares what they show, copy and save.
// usage: node scripts/kernel-drive.mjs <today.html> <kernel.html> <folder for screenshots> [header search, default lib] [table search, default e] [tables or panel, default tables]
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { trackPending, waitForRender } from './wait-for-render.mjs';

const { chromium } = createRequire(new URL('./browser/package.json', import.meta.url))('playwright');
const [today, onKernel, shots, query = 'lib', within = 'e', part = 'tables'] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });

// The rows on the screen at the top and at the bottom, with titles and links of their cells.
async function shown(page) {
  const box = page.locator('.tabulator-tableholder'), rows = [];
  if (await box.count()) {
    const scrolled = async (toEnd) => { await box.evaluate((element, toEnd) => { element.scrollTop = toEnd ? element.scrollHeight : 0; }, toEnd); await waitForRender(page); return page.evaluate(drawnRows); };
    rows.push(await scrolled(false), await scrolled(true));
    await scrolled(false);
  }
  return { rows, ...await page.evaluate(around) };
}

// The grid keeps rows above and below the screen, and how many depends on the scrolls before.
const drawnRows = () => [...document.querySelectorAll('.tabulator-row')].filter((row) => {
  const box = row.closest('.tabulator-tableholder').getBoundingClientRect(), { top, bottom } = row.getBoundingClientRect();
  return bottom > box.top && top < box.bottom;
}).map((row) => [row.dataset.change, ...[...row.querySelectorAll('.tabulator-cell')].map((cell) => `${cell.innerText}|${cell.title || ''}|${cell.querySelectorAll('a,button').length}`)].join('\t'));

function around() {
  return {
    status: document.querySelector('[data-role="table-shown"]')?.innerText,
    changes: [...document.querySelectorAll('[data-role="change-switch"] > *')].map((part) => [part.innerText, part.getAttribute('aria-pressed')]),
    tabs: [...document.querySelectorAll('[role=tab]')].map((tab) => tab.innerText),
    panel: document.querySelector('[data-role="document-tab"]')?.innerText,
    validation: document.querySelector('#validation').innerText,
    hash: location.hash,
    heads: [...document.querySelectorAll('.tabulator-col')].map((head) => [head.innerText, head.getAttribute('aria-sort')]),
  };
}

// The details panel without the choice of related elements, which today's page of a document that is not large has only beside a graph.
function panel() {
  const side = document.querySelector('#details-panel').cloneNode(true), box = document.querySelector('#side').getBoundingClientRect(), { activeElement: active } = document;
  for (const control of side.querySelectorAll('[data-role^="details-go-to"]')) control.remove();
  return {
    label: document.querySelector('[data-role="details-panel-label"]').innerText,
    text: side.textContent,
    names: [...side.querySelectorAll('button')].map((button) => button.title),
    fields: [...document.querySelectorAll('#details-panel :is(input, textarea)')].map((field) => [field.dataset.key, field.value, field.checked, field.readOnly, field.getAttribute('role'), field.getBoundingClientRect().height]),
    focus: [active.tagName, active.dataset.key, active.dataset.role],
    box: [box.left, box.top, box.width],
    notice: document.querySelector('[data-role="view-notice"]')?.hidden,
    undo: ['undo', 'redo'].map((name) => document.querySelector(`[data-role="${name}"]`)?.disabled),
    validation: document.querySelector('#validation').innerText,
    hash: location.hash,
  };
}

async function drivePanel({ page, role, note, shot, clipboard }) {
  const { keyboard } = page, field = (key) => page.locator(`#details-panel :is(input, textarea)[data-key="${key}"]`), noted = (what) => note(`panel: ${what}`, () => page.evaluate(panel));
  const click = (selector) => page.locator(`#details-panel ${selector}`).first().click();
  const fill = async (key, value) => { await field(key).fill(value); await keyboard.press('Tab'); await noted(`${key} = ${value}`); };
  const add = async (key, json) => {
    await page.locator('.add-property input:not([type=checkbox])').fill(key);
    await page.locator('.add-property textarea').fill(json);
    await page.locator('.add-property input[type=checkbox]').check();
    await click('.add-property button');
    await noted(`new property ${key} = ${json}`);
  };
  for (const tab of ['packages', 'files', 'vulnerabilities', 'licenses', 'relationships', 'other']) {
    await page.locator(`[data-tab="${tab}"]`).click();
    await waitForRender(page);
    if (await page.locator('.tabulator-row').count() === 0) continue;
    await page.locator('.tabulator-row .tabulator-cell').nth(1).click();
    await noted(`a row of ${tab}`);
    await keyboard.press('ArrowDown');
    await noted(`the next row of ${tab}`);
    await shot(`panel-${tab}`);
    await click('[data-role="copy-element"]');
    await note(`panel: copy of the element of ${tab}`, clipboard);
    await field('type').click();
    await keyboard.type('x');
    await noted(`a key in the panel of ${tab} in View mode`);
    await keyboard.press('Escape');
    await noted('the notice closed');
  }
  await page.locator('[data-tab="files"]').click();
  await waitForRender(page);
  await page.locator('.tabulator-row .tabulator-cell').nth(1).click();
  await waitForRender(page);
  if (await page.locator('[data-role="license-relationship"]').count()) {
    await click('[data-role="license-relationship"]');
    await noted('the relationship of a license');
    await page.goBack();
    await noted('back from it');
  }
  await role('mode-edit').click();
  await page.locator('[data-tab="packages"]').click();
  await waitForRender(page);
  await page.locator('.tabulator-row .tabulator-cell').nth(1).click();
  await noted('Edit mode');
  await fill('name', 'a new name');
  await note('the table after an edit of the panel');
  const id = await field('spdxId').inputValue();
  for (const value of ['', 'urn:new:id']) await fill('spdxId', value);
  await page.locator('.tabulator-row').nth(1).locator('.tabulator-cell').nth(1).click();
  await waitForRender(page);
  await fill('spdxId', 'urn:new:id');
  await fill('spdxId', id);
  for (const [key, json] of [['x_text', '"a"'], ['x_number', '7'], ['x_flag', 'true'], ['x_json', '[1]'], ['x_text', '2'], ['x_bad', '[1']]) await add(key, json);
  for (const [key, value] of [['x_number', 'abc'], ['x_number', '1e400'], ['x_number', '8'], ['x_json', '{'], ['x_json', '{"a": [2]}']]) await fill(key, value);
  await field('x_flag').click();
  await noted('a checkbox');
  await click('button[data-key="x_text"]');
  await noted('a property deleted');
  await field('name').focus();
  await noted('the list of a field');
  await shot('panel-edit');
  await keyboard.press('Escape');
  for (const name of ['undo', 'undo', 'undo', 'redo']) {
    await role(name).click();
    await noted(name);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await noted('on a phone');
  await shot('panel-phone');
  await page.setViewportSize({ width: 1440, height: 900 });
  await role('mode-view').click();
  await noted('View mode');
}

// The control is not in each of today's pages, so the page is compared with what the control said.
async function driveRelated({ page }) {
  const label = () => page.locator('[data-role="details-panel-label"]').innerText(), choice = page.locator('[data-role="details-go-to-choice"]');
  await page.locator('[data-tab="licenses"]').click();
  await waitForRender(page);
  await page.locator('.tabulator-row .tabulator-cell').nth(1).click();
  await waitForRender(page);
  const first = await label(), count = await choice.locator('option').count();
  for (let at = 0; at < Math.min(count, 5); at++) {
    const name = (await choice.locator('option').nth(at).innerText()).replace(/^.*?: /, '');
    await choice.selectOption({ index: at });
    await page.locator('#details-panel button[data-role="details-go-to"]').click();
    await waitForRender(page);
    const isThere = (await label()).startsWith(name), isSelected = await page.locator('.tabulator-row[aria-selected="true"], .tabulator-row.selected').count() > 0;
    await page.goBack();
    await waitForRender(page);
    if (!isThere || !isSelected || await label() !== first) throw new Error(`The related element ${name} or its row was not shown, or Back did not return from it`);
  }
  console.log(`went to ${Math.min(count, 5)} of ${count} related elements and back`);
}

// The rows of each kind of change in a tab, with the details and the full list of changes of the first and the last one.
async function driveChanges({ page, role, note, shot }, tab) {
  for (const kind of ['added', 'removed', 'changed']) {
    await role(`show-${kind}`).click();
    await note(`${tab}: rows that were ${kind}`);
    await shot(`${tab}-${kind}`);
    const rows = page.locator('.tabulator-row');
    for (const at of await rows.count() ? ['first', 'last'] : []) {
      await rows[at]().locator('.tabulator-cell').nth(3).click({ position: { x: 8, y: 4 } });
      await note(`${tab}: details of the ${at} row that was ${kind}`, () => page.evaluate(panel));
      const open = rows[at]().locator('.cell-change button');
      if (await open.count() === 0) continue;
      await open.click();
      await note(`${tab}: changes of the ${at} row`, () => page.locator('[data-role="cell-popup"]').innerText());
      await role('cell-popup-close').click();
    }
    await page.goBack();
    await note(`${tab}: back from a row that was ${kind}`);
    await page.goForward();
    await note(`${tab}: forward to it`);
    await role(`show-${kind}`).click();
  }
  await note(`${tab}: all changes`);
}

async function drive(browser, side, file) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage(), log = [], errors = [], { keyboard } = page;
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(trackPending);
  const role = (name) => page.locator(`[data-role="${name}"]:visible`).first();
  const head = (id) => page.locator(`.tabulator-col[tabulator-field="c-${id}"]`);
  const popup = () => page.evaluate(() => document.querySelector('.table-floating')?.innerText);
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  const shot = (name) => page.screenshot({ path: `${shots}/${side}-${name}.png` });
  const note = async (what, read = () => shown(page)) => { await waitForRender(page); log.push([what, await read()]); };

  await page.goto(pathToFileURL(resolve(file)).href);
  await page.waitForSelector('.tabulator-row');
  const isDiff = await page.locator('[data-role="change-switch"]').count() > 0;
  const save = async () => {
    const [saved] = await Promise.all([page.waitForEvent('download'), role('export-json').click()]), path = `${shots}/${side}-${part}.json`;
    await saved.saveAs(path);
    log.push(['export', [saved.suggestedFilename(), createHash('sha256').update(readFileSync(path)).digest('hex')]]);
  };
  if (part === 'panel') {
    const tools = { page, role, note, shot, clipboard };
    await drivePanel(tools);
    // Differs until the page on the kernel writes a new CreationInfo for an edited document.
    await save();
    if (side === 'kernel') await driveRelated(tools);
    await context.close();
    return { log, errors };
  }
  // For each tab the columns to sort by and those to filter by value. A tab without rows is only drawn.
  const TABS = {
    packages: [['version', 'version', 'name'], ['version', 'dependencies']], files: [['id', 'id', 'hashes'], ['name', 'package']],
    vulnerabilities: [['status', 'vulnerability'], ['status', 'product']], licenses: [['name', 'text'], ['kind', 'usedBy']],
    relationships: [['from', 'to', 'to'], ['relationshipType', 'to']], other: [['type', 'summary'], ['type', 'profile']],
  };
  for (const [tab, [sorts, filters]] of Object.entries(TABS)) {
    await page.locator(`[data-tab="${tab}"]`).click();
    await note(tab);
    await shot(tab);
    if (await page.locator('.tabulator-row').count() === 0) continue;
    if (isDiff) {
      await driveChanges({ page, role, note, shot }, tab);
      sorts.push('change');
      filters.push('change');
    }
    for (const id of sorts) {
      await head(id).locator('.column-title').click();
      await note(`${tab}: sort by ${id}`);
    }
    const property = page.locator('.tabulator-col[tabulator-field^="c-property:"] .column-title').first();
    if (await property.count()) {
      await property.click();
      await note(`${tab}: sort by a property`);
    }
    await role('search').click();
    await keyboard.type(query);
    await note(`${tab}: search`);
    await keyboard.press('Control+A');
    await keyboard.press('Delete');
    await note(`${tab}: search cleared`);
    await role('table-search').click();
    await keyboard.type(within);
    await keyboard.press('Enter');
    await note(`${tab}: search of the table`);
    await keyboard.press('Escape');
    await note(`${tab}: search of the table cleared`);
    for (const id of filters) {
      await head(id).locator('[data-role="column-filter"]').click();
      await note(`${tab}: filter values of ${id}`, popup);
      await shot(`${tab}-filter-${id}`);
      const boxes = page.locator('.table-floating input[type=checkbox]');
      if (await boxes.count() > 1) {
        await boxes.nth(1).click();
        await page.locator('.table-floating [data-role="filter-apply"]').click();
        await note(`${tab}: filter by value of ${id}`);
      }
      await keyboard.press('Escape');
      await waitForRender(page);
      if (await role('filters-clear').count()) await role('filters-clear').click();
      await note(`${tab}: filter of ${id} cleared`);
    }
    if (await role('page-next').count()) {
      await role('page-next').click();
      await note(`${tab}: page 2`);
      await head(sorts[0]).click({ button: 'right' });
      await role('column-menu-select').click();
      await keyboard.press('Control+C');
      await note(`${tab}: copy of the column ${sorts[0]}, with the rows of all pages`, clipboard);
    }
    await page.locator('.tabulator-row .tabulator-cell').nth(1).click();
    await keyboard.press('Control+C');
    await note(`${tab}: copy of a cell`, clipboard);
    await keyboard.press('Shift+ArrowDown');
    await keyboard.press('Shift+ArrowRight');
    await keyboard.press('Control+C');
    await note(`${tab}: copy of a block`, clipboard);
    await role('columns-open').click();
    await note(`${tab}: columns`, popup);
    await page.locator('.table-floating input[type=checkbox]').nth(1).click();
    await keyboard.press('Escape');
    await note(`${tab}: a column hidden`);
  }
  await page.locator('[data-tab="document"]').click();
  await note('document');
  await shot('document');
  // Without the graph only the address of the page chooses a type.
  for (const [what, hash] of [['one type', 'type=software_File&tab=files'], ['no type', 'tab=packages']]) {
    await page.evaluate((hash) => { location.hash = hash; }, hash);
    await note(what);
  }
  await page.locator('.tabulator-row .tabulator-cell').nth(1).click({ button: 'right' });
  await role('menu-scope').click();
  for (const tab of [...Object.keys(TABS), 'document']) {
    await page.locator(`[data-tab="${tab}"]`).click();
    await note(`${tab} in the scope of a package`);
  }
  await shot('scope');
  await page.goBack();
  await note('back');
  await page.goForward();
  await note('forward');
  await role('scope-clear').click();
  await note('scope cleared');
  if (!isDiff) await save();
  await role('menu').click();
  await page.locator('[data-lang="ja"]:visible').click();
  await role('menu').click();
  await note('files in Japanese');
  await shot('files-ja');
  await context.close();
  return { log, errors };
}

const browser = await chromium.launch();
const left = await drive(browser, 'today', today), right = await drive(browser, 'kernel', onKernel);
await browser.close();
let different = 0;
left.log.forEach(([what, value], i) => {
  const [a, b] = [value, right.log[i]?.[1]].map((side) => JSON.stringify(side) ?? '');
  if (a === b) return;
  different++;
  let from = 0;
  while (a[from] === b[from]) from++;
  console.log(`DIFFERENT ${what}\n   today  ${a.slice(Math.max(0, from - 60), from + 140)}\n   kernel ${b.slice(Math.max(0, from - 60), from + 140)}`);
});
const errors = [...left.errors, ...right.errors], rows = left.log.reduce((sum, [, value]) => sum + (value?.rows?.flat().length ?? 0), 0);
console.log(`${left.log.length} steps with ${rows} drawn rows, ${different} different, ${errors.length} errors in the console`, ...errors.slice(0, 5));
process.exitCode = different + errors.length > 0 ? 1 : 0;
