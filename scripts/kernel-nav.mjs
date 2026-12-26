// Times from the start of navigation to the first rows, and the longest task until half a second after them. The sides run in turn, each run in a new browser.
// usage: node scripts/kernel-nav.mjs <folder with name-side.html> <name> <side,side,...> <runs> [actions]   (actions: also times sorts, searches, filters and a page turn, once a side and tab)
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(new URL('./browser/package.json', import.meta.url))('playwright');
const [folder, name, sideList, runs, actions] = process.argv.slice(2), sides = sideList.split(',');
const results = {};

const spread = (list) => { const sorted = [...list].sort((a, b) => a - b), [low, middle, high] = [sorted[0], sorted[sorted.length >> 1], sorted.at(-1)].map((ms) => ms.toFixed(0)); return `${middle} (${low} to ${high})`; };

// Resident memory of the largest renderer now and at its peak, MiB.
function memory() {
  const found = readdirSync('/proc').filter((pid) => /^\d+$/.test(pid)).flatMap((pid) => {
    try {
      if (!readFileSync(`/proc/${pid}/cmdline`, 'latin1').includes('--type=renderer')) return [];
      const status = readFileSync(`/proc/${pid}/status`, 'latin1');
      return [['VmRSS', 'VmHWM'].map((key) => Number(new RegExp(`${key}:\\s+(\\d+)`).exec(status)?.[1] ?? 0) / 1024)];
    } catch {
      return []; // The process ended.
    }
  });
  return found.sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
}

function watch() {
  window.tasks = [];
  new PerformanceObserver((list) => window.tasks.push(...list.getEntries().map(({ duration }) => duration))).observe({ type: 'longtask', buffered: true });
  const wanted = location.hash.slice(5);
  let isClicked = false;
  const look = () => {
    // Today's page starts on another tab when the document is stored.
    const tab = document.querySelector(`[data-tab="${wanted}"]`);
    if (tab && tab.getAttribute('aria-selected') !== 'true' && !isClicked) { isClicked = true; tab.click(); }
    if (document.querySelector('.tabulator-row')) setTimeout(() => { window.firstRows = performance.now(); });
    else requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  // From an input to the frame after it.
  window.timed = (types) => new Promise((done) => {
    let start = 0;
    const begin = () => { if (start) return; start = performance.now(); requestAnimationFrame(() => setTimeout(() => done(performance.now() - start))); };
    types.forEach((type) => window.addEventListener(type, begin, { capture: true, once: true }));
  });
}

async function act(page, tab) {
  const done = [];
  const time = async (what, types, work) => { const timed = page.evaluate((list) => window.timed(list), types); await page.waitForTimeout(60); await work(); done.push(`${what} ${(await timed).toFixed(0)}`); await page.waitForTimeout(150); };
  const role = (of) => page.locator(`[data-role=${of}]`);
  const search = async (field, text) => { await role(field).evaluate((input, value) => { input.value = value; input.focus(); }, text); await time(`${field} "${text}"`, ['keydown'], () => page.keyboard.press('Enter')); };
  for (const id of tab === 'files' ? ['id', 'id', 'hashes', 'name', 'package'] : ['name', 'files', 'dependencies', 'notice']) {
    const title = page.locator(`[tabulator-field="c-${id}"] .column-title`);
    await title.evaluate((element) => element.scrollIntoView({ inline: 'center' }));
    await time(`sort ${id}`, ['pointerdown', 'click'], () => title.click());
  }
  for (const text of ['libabsl', 'a, b', 'e', '']) await search('search', text);
  for (const text of ['perl', 'sha256: ab', 'a, b', '']) await search('table-search', text);
  if (await role('page-next').count()) await time('page turn', ['click'], () => role('page-next').click());
  await time('filter of Name opens', ['click'], () => page.locator('[data-filter-column=name]').click());
  await page.locator('.table-floating input[type=checkbox]').nth(1).click();
  await time('filter applies', ['click'], () => role('filter-apply').click());
  return done.join(', ');
}

for (let run = 0; run < Number(runs); run++) for (const tab of ['packages', 'files']) for (const side of [...sides.slice(run % sides.length), ...sides.slice(0, run % sides.length)]) {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => console.log('ERROR', side, String(error)));
  page.setDefaultTimeout(120_000);
  await page.addInitScript(watch);
  await page.goto(`${pathToFileURL(resolve(folder, `${name}-${side}.html`))}#tab=${tab}`);
  await page.waitForFunction(() => window.firstRows > 0);
  await page.waitForTimeout(500);
  const [firstRows, tasks] = await page.evaluate(() => [window.firstRows, window.tasks]);
  (results[`${tab} ${side}`] ??= []).push([firstRows, Math.max(0, ...tasks), ...memory()]);
  if (run === 0) console.log(tab, side, 'tasks over 50 ms:', tasks.map((ms) => ms.toFixed(0)).join(' ') || 'none');
  if (actions && run === 0) console.log(tab, side, await act(page, tab), 'MiB now, at the peak', memory().map(Math.round).join(' '));
  await browser.close();
}
for (const [key, list] of Object.entries(results)) console.log(name, key, ['first rows ms', 'longest task ms', 'renderer MiB', 'peak MiB'].map((what, i) => `${what} ${spread(list.map((run) => run[i]))}`).join('; '), `n=${list.length}`);
