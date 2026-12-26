// Drives two pages of one document with the same mouse and keys, and compares what they show, copy and save.
// usage: node scripts/kernel-drive.mjs <today.html> <kernel.html> <folder for screenshots> [header search, default lib] [table search, default e]
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { trackPending, waitForRender } from './wait-for-render.mjs';

const { chromium } = createRequire(new URL('./browser/package.json', import.meta.url))('playwright');
const [today, onKernel, shots, query = 'lib', within = 'e'] = process.argv.slice(2);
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
}).map((row) => [...row.querySelectorAll('.tabulator-cell')].map((cell) => `${cell.innerText}|${cell.title || ''}|${cell.querySelectorAll('a,button').length}`).join('\t'));

function around() {
  return {
    status: document.querySelector('[data-role="table-shown"]')?.innerText,
    tabs: [...document.querySelectorAll('[role=tab]')].map((tab) => tab.innerText),
    panel: document.querySelector('[data-role="document-tab"]')?.innerText,
    hash: location.hash,
    heads: [...document.querySelectorAll('.tabulator-col')].map((head) => [head.innerText, head.getAttribute('aria-sort')]),
  };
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
  // For each tab the columns to sort by and those to filter by value. A tab without rows has no headings to click.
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
  const [saved] = await Promise.all([page.waitForEvent('download'), role('export-json').click()]), path = await saved.path();
  log.push(['export', [saved.suggestedFilename(), createHash('sha256').update(readFileSync(path)).digest('hex')]]);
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
