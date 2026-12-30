import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { IMAGE_ID } from '../src/html/documents.ts';
import { jsonInPage } from '../test/support/page-json.ts';
import { DEADLINE, trackPending, waitForRender } from './wait-for-render.mjs';

let chromium;
let axeSource;
try {
  const installed = createRequire(new URL('./browser/package.json', import.meta.url));
  ({ chromium } = installed('./node_modules/playwright'));
  axeSource = readFileSync(installed.resolve('./node_modules/axe-core/axe.min.js'), 'utf8');
} catch {
  console.error('playwright or axe-core is not installed: run npm ci --prefix scripts/browser');
  process.exit(2);
}

const target = process.argv[2];
if (!target) {
  console.error('usage: node browser-smoke.mjs <generated.html> [screenshot-prefix] [interact | jump | keyboard | diff | vex]\nSMOKE_VIEW=desktop or SMOKE_VIEW=iphone runs one of the two viewports');
  process.exit(2);
}
const shotPrefix = process.argv[3] ?? '/tmp/smoke';
const mode = process.argv[4] ?? '';
const COMMAND = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
if (!['', 'interact', 'jump', 'keyboard', 'diff', 'vex'].includes(mode)) {
  console.error(`unknown mode: ${mode}`);
  process.exit(2);
}

// The page takes the save picker when it starts, so the stand-in is there before it. Until a step sets another answer, the picker closes, as headless Chromium closes its own.
function fakeSavePicker() {
  // Chromium opens the picker only for 5 s after a key press or a click. navigator.userActivation cannot tell here: each evaluate of this script counts as one too.
  let pressed = -Infinity;
  for (const type of ['keydown', 'mousedown']) {
    window.addEventListener(type, (event) => {
      if (event.isTrusted && event.key !== 'Escape') pressed = performance.now();
    }, true);
  }
  window.smoke.unprompted = 0;
  window.smoke.proposed = [];
  window.smoke.pick = () => Promise.reject(new DOMException('', 'AbortError'));
  window.showSaveFilePicker = (options) => {
    if (performance.now() - pressed > 5000) {
      window.smoke.unprompted += 1;
      return Promise.reject(new DOMException('', 'SecurityError'));
    }
    window.smoke.proposed.push(options?.suggestedName);
    return window.smoke.pick(options);
  };
}

const documentInFile = (html = readFileSync(target, 'utf8')) => JSON.parse(jsonInPage(html, IMAGE_ID.main));

async function answer(page, reply) {
  const asking = page.locator('dialog[data-role="confirm-dialog"][open]');
  if ((await asking.count()) === 0) return null;
  const question = await asking.locator('[data-role="confirm-text"]').innerText();
  await asking.locator(`[data-role="confirm-${reply}"]`).press('Enter');
  await waitForRender(page);
  return question;
}

async function reloadPage(page) {
  await page.goto(pathToFileURL(target).href);
  await waitForRender(page);
}

async function wheel(page, deltaY) {
  const before = await page.evaluate(() => window.smoke.wheels);
  await page.mouse.wheel(0, deltaY);
  await page.waitForFunction((count) => window.smoke.wheels > count, before);
  await waitForRender(page);
}

function objectCount(page) {
  return page.evaluate(() => {
    const shown = /(\d+)\D+(\d+)\D*$/.exec(document.querySelector('[data-role="counts"]').textContent.split(' · ')[1] ?? '');
    return shown ? Math.max(Number(shown[1]), Number(shown[2])) : -1;
  });
}

async function interactions(page, name) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await page.click('[data-role="graph-view"]');
  await page.waitForSelector('canvas');
  await waitForRender(page);
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  const bulkBefore = await page.isDisabled('[data-role="bulk"]');
  if (!bulkBefore) fail('Create relationships is enabled before any selection');
  await page.check('[data-role="box-select"]');
  await waitForRender(page);
  const box = await page.locator('#graph').boundingBox();
  await page.mouse.move(box.x + 4, box.y + box.height - 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  await page.mouse.move(box.x + box.width - 4, box.y + 4, { steps: 8 });
  await page.mouse.up();
  await waitForRender(page);
  if (await page.isDisabled('[data-role="bulk"]')) {
    fail('Create relationships stayed disabled after a box select over the whole graph');
    return;
  }
  await page.click('[data-role="bulk"]');
  await waitForRender(page);
  const offered = await page.locator('[data-role="bulk-target"] option').count();
  const total = (await documentInFile())['@graph'].length;
  if (offered >= total) fail(`the box selected nothing: ${offered} targets offered for ${total} objects`);
  await page.click('[data-role="bulk-apply"]');
  await waitForRender(page);
  const status = await page.textContent('[data-role="bulk-status"]');
  const created = Number(/\d+/.exec(status ?? '')?.[0] ?? 0);
  console.log(name, 'box select:', JSON.stringify({ total, offered, status }));
  if (created < 1) fail(`Create relationships created nothing after a box select: ${status}`);
  await page.mouse.move(box.x + 2, box.y + box.height - 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 6, box.y + box.height - 6, { steps: 4 });
  await page.mouse.up();
  await waitForRender(page);
  if (!(await page.isDisabled('[data-role="bulk"]'))) fail('an empty box kept the earlier selection for Create relationships');
  await page.uncheck('[data-role="box-select"]');
  await waitForRender(page);

  const beforeCreate = await objectCount(page);
  await page.click('[data-role="palette-type"][data-type="software_File"]');
  await waitForRender(page);
  if ((await objectCount(page)) !== beforeCreate + 1) fail('a palette click did not create an element');
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-key'));
  if (focused !== 'name') fail(`the name field did not take the focus after a palette click: ${focused}`);
  if (!(await page.locator('[data-role="connect-handle"]').isVisible())) {
    fail('the new element shows no connect handle');
    return;
  }
  await page.click('[data-role="connect-handle"]');
  let target = null;
  for (let y = box.y + 20; y < box.y + box.height && !target; y += 16) {
    for (let x = box.x + 50; x < box.x + Math.min(box.width, 520) && !target; x += 16) {
      await page.mouse.move(x, y);
      await waitForRender(page);
      const state = await page.evaluate(() => {
        const ring = document.querySelector('[data-role="connect-ring"]');
        return ring && !ring.hidden ? ring.dataset.state : null;
      });
      if (state === 'legal') target = { x, y };
    }
  }
  if (!target) {
    fail('no legal target got a ring while a connection was pending');
    return;
  }
  const focusNow = () => page.evaluate(() => {
    const node = document.activeElement;
    return !node || node === document.body ? null : [node.tagName.toLowerCase(), node.id, node.dataset.role].filter(Boolean).join(' ');
  });
  const drop = async () => {
    await page.mouse.down();
    await page.mouse.up();
    await waitForRender(page);
  };
  const before = await focusNow();
  await drop();
  const closed = [];
  for (const close of ['Escape', 'connect-cancel']) {
    if (close === 'Escape') await page.keyboard.press('Escape');
    else await page.locator('[data-role="connect-cancel"]').press('Enter');
    await waitForRender(page);
    const after = await focusNow();
    closed.push(after);
    if ((await page.locator('[data-role="connect-chooser"]').count()) !== 0) fail(`${close} leaves the connect chooser open`);
    if (after === null) fail(`the connect chooser closes by ${close} and loses the focus`);
    await page.click('[data-role="connect-handle"]');
    await page.mouse.move(target.x, target.y);
    await waitForRender(page);
    await drop();
  }
  console.log(name, 'connect chooser focus:', JSON.stringify({ before, closed }));
  const offeredTypes = await page.locator('[data-role="connect-type"]').count();
  if (offeredTypes < 2) fail(`the chooser offered ${offeredTypes} relationship types`);
  await page.locator('[data-role="connect-type"]').first().click();
  await waitForRender(page);
  const connected = await page.textContent('[data-role="bulk-status"]');
  console.log(name, 'connect:', JSON.stringify({ target, offeredTypes, connected }));
  if ((await objectCount(page)) !== beforeCreate + 2) fail('choosing a type did not add a relationship');
  await page.click('[data-role="undo"]');
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  if ((await objectCount(page)) !== beforeCreate) fail('two undos did not remove the new element and its relationship');

  await page.click('[data-role="table-view"]');
  await waitForRender(page);
  const field = page.locator('#details-panel textarea[data-key="name"]');
  const rowCount = Math.min(await page.locator('.tabulator-row').count(), 30);
  for (let row = 0; row < rowCount && (await field.count()) === 0; row += 1) {
    await page.locator('.tabulator-row').nth(row).locator('.tabulator-cell').nth(2).click();
    await waitForRender(page);
  }
  if ((await field.count()) === 0) {
    fail('no table row opened an object with a name');
    return;
  }
  const key = 'name';
  const original = await field.inputValue();
  await field.fill(`${original}\nsecond line`);
  await field.blur();
  await waitForRender(page);
  const stored = await page.locator(`#details-panel textarea[data-key="${key}"]`).inputValue();
  console.log(name, 'multi-line edit:', JSON.stringify({ key, stored }));
  if (stored !== `${original}\nsecond line`) fail(`a line break was lost in ${key}: ${JSON.stringify(stored)}`);
  await page.locator('.tabulator-row').first().focus();
  await page.keyboard.press('Enter');
  await waitForRender(page);
  if ((await page.locator('#details-panel textarea').count()) < 1) fail('a focused table row did not select with Enter');
}

async function phonePaste(page, name) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  const wanted = '9.9.9-phone';
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate((value) => navigator.clipboard.writeText(value), wanted);
  await page.click('[data-role="table-view"]');
  await page.click('[data-role="tab"][data-tab="packages"]');
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  const cell = page.locator('.tabulator-row').first().locator('.tabulator-cell[tabulator-field="c-version"]');
  const before = await cell.innerText();
  const box = await cell.boundingBox();
  await cell.dispatchEvent('touchstart', { touches: [{ identifier: 1, clientX: box.x + 4, clientY: box.y + 4 }] });
  await waitForRender(page);
  await cell.dispatchEvent('touchend');
  await waitForRender(page);
  const paste = page.locator('[data-role="menu-paste-cell"]');
  if ((await paste.count()) !== 1) {
    fail('a long press on a version cell in Edit offers no Paste');
    await page.click('[data-role="mode-view"]');
    return;
  }
  await paste.tap();
  await waitForRender(page);
  const after = await cell.innerText();
  console.log(name, 'long press and paste:', JSON.stringify({ before, after }));
  if (after !== wanted) fail(`a paste from the menu of a long press left the cell at "${after}"`);
  await page.click('[data-role="undo"]');
  await page.click('[data-role="mode-view"]');
  await waitForRender(page);
}

async function focusReturn(page, name) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  const press = async (selector, key) => {
    await page.locator(selector).press(key);
    await waitForRender(page);
  };
  const what = () => page.evaluate(() => {
    const node = document.activeElement;
    return !node || node === document.body ? 'nothing' : [node.tagName.toLowerCase(), node.dataset.role, node.dataset.key ?? node.dataset.type, node.className].filter(Boolean).join(' ');
  });
  const back = async (selector, when) => {
    if (!(await page.evaluate((wanted) => document.activeElement?.matches(wanted) === true, selector))) fail(`after ${when}, the focus is on ${await what()} and not on ${selector}`);
  };
  const open = async (selector) => (await page.locator(`${selector}[open]`).count()) === 1;
  const facts = [];

  await page.click('[data-role="graph-view"]');
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  const opener = '[data-role="open-element"]';
  for (const close of ['Escape', 'button']) {
    await press(opener, 'Enter');
    if ((await page.locator('dialog[open] [data-role="create-element"]').count()) !== 1) fail('Enter on Other type opens no element dialog');
    if (close === 'Escape') await page.keyboard.press('Escape');
    else await page.locator('dialog[open] button').first().press('Enter');
    await waitForRender(page);
    await back(opener, `the element dialog closes by ${close}`);
  }

  await page.click('[data-role="table-view"]');
  await waitForRender(page);
  const grid = '.tabulator-tableholder';
  await page.click('[data-role="mode-view"]');
  await page.focus(grid);
  await page.keyboard.press('ArrowDown');
  for (const close of ['Escape', 'notice-close']) {
    await press(grid, 'F2');
    if (close === 'Escape') await page.keyboard.press('Escape');
    else await press('[data-role="notice-close"]', 'Enter');
    await waitForRender(page);
    await back(grid, `the view notice closes by ${close}`);
  }
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);

  const field = () => page.evaluate(() => document.getElementById(document.querySelector('.tabulator-tableholder').getAttribute('aria-activedescendant'))?.getAttribute('tabulator-field'));
  for (let step = 0; step < 12 && (await field()) !== 'c-version'; step += 1) await press(grid, 'ArrowRight');
  for (const close of ['Escape', 'paste-cancel']) {
    await page.focus(grid);
    await press(grid, 'Shift+F10');
    if ((await page.locator('[data-role="menu-paste-cell"]').count()) === 0) {
      fail('the menu of a cell in Edit offers no Paste');
      break;
    }
    await press('[data-role="menu-paste-cell"]', 'Enter');
    if (!(await open('dialog[data-role="paste-dialog"]'))) {
      facts.push(['paste', 'the clipboard was read, so no dialog']);
      break;
    }
    if (close === 'Escape') await page.keyboard.press('Escape');
    else await press('[data-role="paste-cancel"]', 'Enter');
    await waitForRender(page);
    await back(grid, `the paste dialog closes by ${close}`);
  }

  const graph = (await documentInFile())['@graph'];
  const creator = graph.find((obj) => obj.type === 'CreationInfo')?.createdBy?.[0];
  const creatorName = graph.find((obj) => obj.spdxId === creator)?.name;
  const rowNamed = async (wanted) => {
    await page.fill('input[data-role="search"]', wanted);
    await waitForRender(page);
    for (const tab of await page.locator('[data-role="tab"][data-tab]').evaluateAll((tabs) => tabs.map((tab) => tab.dataset.tab))) {
      await page.click(`[data-role="tab"][data-tab="${tab}"]`);
      await waitForRender(page);
      const row = page.locator('.tabulator-row').filter({ has: page.locator('[tabulator-field="c-name"]', { hasText: new RegExp(`^${wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
      if ((await row.count()) > 0) return row.first();
    }
    return null;
  };
  const row = creatorName ? await rowNamed(creatorName) : null;
  if (!row) fail(`no row shows the creator ${creatorName ?? creator}`);
  else {
    const selected = '.tabulator-row[aria-selected="true"]';
    await row.focus();
    await page.keyboard.press('Enter');
    await waitForRender(page);
    for (const close of ['Escape', 'cascade-cancel']) {
      await press(selected, 'Delete');
      if (!(await open('dialog[data-role="cascade-dialog"]'))) {
        fail(`Delete on ${creatorName}, whom a CreationInfo names, opens no cascade dialog`);
        break;
      }
      if (close === 'Escape') await page.keyboard.press('Escape');
      else await press('[data-role="cascade-cancel"]', 'Enter');
      await waitForRender(page);
      await back(selected, `the cascade dialog closes by ${close}`);
    }
    await press(selected, 'Delete');
    await press('[data-role="cascade-keep"]', 'Enter');
    facts.push(['deleted by keyboard', creatorName, await what()]);
    if ((await row.count()) !== 0) fail(`Delete, then Delete only this, left ${creatorName} in the table`);
    if (await page.evaluate(() => !document.activeElement || document.activeElement === document.body)) fail('the delete by keyboard loses the focus');
    await page.keyboard.press('Control+z');
    await waitForRender(page);
  }

  const collection = graph.find((obj) => obj.element?.length > 1 && obj.rootElement?.length === 1);
  const rootName = graph.find((obj) => obj.spdxId === collection?.rootElement[0])?.name;
  const root = rootName ? await rowNamed(rootName) : null;
  if (root) {
    await root.focus();
    await page.keyboard.press('Enter');
    await waitForRender(page);
    await page.keyboard.press('Delete');
    await waitForRender(page);
    if (await open('dialog[data-role="cascade-dialog"]')) await press('[data-role="cascade-all"]', 'Enter');
    // Whether the page asks depends on what names the root in this fixture.
    await answer(page, 'yes');
    if (!(await open('dialog[data-role="root-dialog"]'))) fail(`the delete of the root ${rootName} opens no root dialog`);
    else {
      await page.keyboard.press('Escape');
      await waitForRender(page);
      facts.push(['root dialog closed', await what()]);
      if (await page.evaluate(() => !document.activeElement || document.activeElement === document.body)) fail('the root dialog closes without giving the focus back');
    }
  } else if (rootName) fail(`no row shows the root ${rootName}`);
  else facts.push(['root dialog', 'no collection lists elements to choose from']);
  console.log(name, 'focus return:', JSON.stringify(facts));
}

const MIN_GRAPH_AREA_SHARE = 40;

async function palette(page, name) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await page.click('[data-role="graph-view"]');
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  const area = await page.evaluate(() => {
    const box = document.querySelector('.graph-area').getBoundingClientRect();
    return { width: Math.round(box.width), height: Math.round(box.height), share: Math.round((box.height / window.innerHeight) * 100) };
  });
  console.log(name, 'graph area in Edit:', JSON.stringify(area));
  if (area.share < MIN_GRAPH_AREA_SHARE) fail(`the graph area is ${area.share}% of the height of the window in Edit, under ${MIN_GRAPH_AREA_SHARE}%`);
  const other = page.locator('[data-role="open-element"]');
  await other.scrollIntoViewIfNeeded();
  await waitForRender(page);
  const reached = await other.evaluate((button) => {
    const box = button.getBoundingClientRect();
    return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === button;
  });
  if (!reached) fail('the Other type control of the palette cannot be reached in Edit');
  else {
    await other.click();
    await waitForRender(page);
    if ((await page.locator('dialog[open]').count()) !== 1) fail('the Other type control opened no dialog');
    await page.keyboard.press('Escape');
  }
  console.log(name, 'palette:', JSON.stringify({ reached }));
  await page.click('[data-role="mode-view"]');
}

async function labelFacts(page) {
  return page.evaluate(() => {
    const graph = document.querySelector('#graph');
    const boxes = graph.labelBoxes?.();
    if (!boxes) return null;
    const area = graph.getBoundingClientRect();
    const control = document.querySelector('.depth-host').getBoundingClientRect();
    const cut = boxes.filter((box) => box.left < 0 || box.right > area.width).length;
    const covered = boxes.filter((box) => area.left + box.left < control.right && control.left < area.left + box.right && area.top + box.top < control.bottom && control.top < area.top + box.bottom).length;
    let collisions = 0;
    for (let left = 0; left < boxes.length; left += 1) {
      for (let right = left + 1; right < boxes.length; right += 1) {
        const a = boxes[left];
        const b = boxes[right];
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) collisions += 1;
      }
    }
    return { labels: boxes.length, collisions, cut, covered };
  });
}

async function labels(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  for (const graphStyle of ['simplified', 'full']) {
    await page.click(`[data-role="graph-${graphStyle}"]`);
    await page.click('[data-role="zoom-fit"]');
    await waitForRender(page);
    const fitted = await labelFacts(page);
    if (fitted === null) {
      fail('the graph does not report its label boxes');
      return;
    }
    const edgeText = await page.evaluate(() => document.querySelector('#graph').edgeLabels?.() ?? null);
    if (edgeText === null) fail('the graph does not report its edge label settings');
    else if (edgeText.rendered !== false || edgeText.labelled !== 0) fail(`${graphStyle} graph: edges can carry text: ${JSON.stringify(edgeText)}`);
    if (fitted.labels < 1) fail(`${graphStyle} graph: no label is drawn at the initial fit`);
    if (fitted.collisions > 0) fail(`${graphStyle} graph: ${fitted.collisions} label collisions at the initial fit`);
    if (fitted.cut > 0) fail(`${graphStyle} graph: the edge of the graph area cuts ${fitted.cut} labels at the initial fit`);
    if (fitted.covered > 0) fail(`${graphStyle} graph: the depth control covers ${fitted.covered} labels at the initial fit`);
    const box = await page.locator('#graph').boundingBox();
    const seen = [fitted.labels];
    for (const [fx, fy] of [[0.3, 0.3], [0.55, 0.5]]) {
      await page.click('[data-role="zoom-fit"]');
      await waitForRender(page);
      await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy);
      for (let step = 1; step <= 6; step += 1) {
        await wheel(page, -240);
        const facts = await labelFacts(page);
        seen.push(facts.labels);
        if (facts.collisions > 0) fail(`${graphStyle} graph: ${facts.collisions} label collisions after ${step} wheel steps at ${fx},${fy}`);
        if (step === 3 && fx === 0.3) await page.screenshot({ path: `${shotPrefix}-${name}-${graphStyle}-zoom.png` });
      }
    }
    console.log(name, `labels (${graphStyle}):`, JSON.stringify(seen));
    if (Math.max(...seen) < 2) fail(`${graphStyle} graph: zooming in never showed two labels`);
  }
  await page.click('[data-role="graph-simplified"]');
  await page.click('[data-role="zoom-fit"]');
  await waitForRender(page);
}

const LABELS = {
  en: { toolbar: 'Graph', tab: 'Packages', dialog: 'Licenses and notices' },
  ja: { toolbar: 'グラフ', tab: 'パッケージ', dialog: 'ライセンスと著作権表示' },
};

async function language(page, name) {
  const fail = (message) => problems.push(`[${name}] language: ${message}`);
  await reloadPage(page);
  const written = await page.evaluate(() => document.documentElement.lang);
  const other = written === 'en' ? 'ja' : 'en';
  for (const lang of [written, other, written]) {
    await page.click('[data-role="menu"]');
    await page.click(`[data-role="lang"] button[data-lang="${lang}"]`);
    await page.click('[data-role="menu-licenses"]');
    await waitForRender(page);
    const seen = await page.evaluate(() => ({
      html: document.documentElement.lang,
      pressed: document.querySelector('[data-role="lang"] [aria-pressed="true"]')?.dataset.lang,
      toolbar: document.querySelector('[data-role="graph-view"]').getAttribute('aria-label'),
      tab: document.querySelector('[data-role="tab"][data-tab="packages"]')?.firstChild?.textContent,
      dialog: document.querySelector('dialog[open] h2')?.textContent,
    }));
    await page.keyboard.press('Escape');
    await waitForRender(page);
    const wanted = { html: lang, pressed: lang, ...LABELS[lang] };
    if (JSON.stringify(seen) !== JSON.stringify(wanted)) fail(`after the choice of ${lang} in Menu the page shows ${JSON.stringify(seen)}, not ${JSON.stringify(wanted)}`);
    if (lang !== other) continue;
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-role="export-html"]')]);
    const opens = /<html lang="([^"]*)"/.exec(readFileSync(await download.path(), 'utf8').slice(0, 400))?.[1];
    if (opens !== other) fail(`the page that Export HTML writes after the choice of ${other} opens in ${opens}`);
  }
  console.log(name, 'language:', JSON.stringify({ written, other }));
}

// The distance of the first two nodes on the screen, which grows and shrinks with the zoom.
function nodeSpread(page) {
  return page.evaluate(() => {
    const graph = document.querySelector('#graph');
    const [a, b] = graph.nodePlaces().filter((node) => node.index >= 0).slice(0, 2).map((node) => graph.nodeAt(node.index));
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  });
}

async function zoomButtons(page, name, fail) {
  const fitted = await nodeSpread(page);
  if (fitted === 0) return fail('the first two nodes of the graph are at one place, so no zoom can be measured');
  const zoomed = [];
  for (const role of ['zoom-in', 'zoom-out', 'zoom-out']) {
    await page.click(`[data-role="${role}"]`);
    await waitForRender(page);
    zoomed.push((await nodeSpread(page)) / fitted);
  }
  console.log(name, 'zoom buttons, the distance of two nodes against the fit:', JSON.stringify(zoomed));
  if (!(zoomed[0] > 1.2)) fail(`Zoom in changed the distance of two nodes on the screen by the factor ${zoomed[0]}`);
  if (Math.abs(zoomed[1] - 1) > 0.01) fail(`Zoom out after Zoom in left the distance of two nodes at ${zoomed[1]} of the fit`);
  if (!(zoomed[2] < 0.85)) fail(`Zoom out changed the distance of two nodes on the screen by the factor ${zoomed[2]}`);
  await page.click('[data-role="zoom-fit"]');
  await waitForRender(page);
}

async function depthByWheel(page, name, fail) {
  const depth = () => page.evaluate(() => {
    const slider = document.querySelector('[data-role="depth"]');
    return { now: Number(slider.getAttribute('aria-valuenow')), max: Number(slider.getAttribute('aria-valuemax')), shown: !document.querySelector('.depth-host').hidden };
  });
  const all = await depth();
  if (!all.shown || all.max < 2 || all.now !== all.max) return fail(`the graph opens at the depth ${JSON.stringify(all)}, so the wheel has no depth to take away`);
  const fitted = await nodeSpread(page);
  const area = await page.locator('#graph').boundingBox();
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.keyboard.down('Alt');
  // At the last depth a step up has no depth to add, so only a zoom could change the graph.
  await wheel(page, -120);
  if (Math.abs((await nodeSpread(page)) / fitted - 1) > 0.01) fail('the wheel with Alt zoomed the graph');
  await wheel(page, 120);
  const fewer = await depth();
  await wheel(page, -120);
  const again = await depth();
  await page.keyboard.up('Alt');
  console.log(name, 'depth by Alt and the wheel:', JSON.stringify([all.now, fewer.now, again.now]));
  if (fewer.now !== all.now - 1) fail(`one wheel step down with Alt changed the depth from ${all.now} to ${fewer.now}`);
  if (again.now !== all.now) fail(`one wheel step up with Alt changed the depth from ${fewer.now} to ${again.now}`);
}

async function depthBadges(page, name, fail) {
  // The badges have a canvas of their own, so each of its pixels is part of a badge.
  const badges = () => page.evaluate(() => {
    const canvas = document.querySelector('canvas.badge-layer');
    const probe = document.createElement('canvas').getContext('2d');
    probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--graph-badge');
    probe.fillRect(0, 0, 1, 1);
    const [red, green, blue] = probe.getImageData(0, 0, 1, 1).data;
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const found = { drawn: 0, pill: 0, text: 0 };
    for (let at = 0; at < data.length; at += 4) {
      if (data[at + 3] > 0) found.drawn += 1;
      if (data[at + 3] !== 255) continue;
      if (data[at] === red && data[at + 1] === green && data[at + 2] === blue) found.pill += 1;
      else found.text += 1;
    }
    return found;
  });
  const none = await badges();
  if (none.drawn > 0) fail(`at all depths, where no node is hidden, the badge layer has ${none.drawn} pixels`);
  await page.click('[data-role="depth-step"][data-step="1"]');
  await waitForRender(page);
  const counts = await page.textContent('[data-role="counts"]');
  const nodes = /(\d+)\D+(\d+)\D+1\D*$/.exec(counts);
  const some = await badges();
  console.log(name, 'badges at depth 1:', JSON.stringify({ counts: nodes?.[0], ...some }));
  if (!nodes || Number(nodes[1]) >= Number(nodes[2])) fail(`the depth 1 hides no node, so no badge is due: ${counts}`);
  else if (some.pill === 0) fail(`at depth 1, which shows ${nodes[1]} of ${nodes[2]} nodes, no node has a badge in the badge colour`);
  else if (some.text === 0) fail('the badges at depth 1 have no +N text');
  await page.click('[data-role="depth-step"][data-step="all"]');
  await waitForRender(page);
}

async function paletteDrag(page, name, fail) {
  const before = await objectCount(page);
  await page.locator('[data-role="palette-type"][data-type="software_File"]').dragTo(page.locator('#graph'));
  await waitForRender(page);
  const made = await page.evaluate(() => ({ type: document.querySelector('[data-role="details-type"]')?.textContent, focus: document.activeElement?.getAttribute('data-key') }));
  console.log(name, 'palette drag:', JSON.stringify(made));
  if ((await objectCount(page)) !== before + 1) return fail('a drag from the palette onto the graph area created no element');
  if (made.type !== 'software_File') fail(`a drag of software_File from the palette created ${made.type}`);
  if (made.focus !== 'name') fail(`the name field did not take the focus after a palette drag: ${made.focus}`);
}

// Starts from the selected element, which the palette drag has just created.
async function refusedConnection(page, name, fail) {
  const handle = page.locator('[data-role="connect-handle"]');
  if (!(await handle.isVisible())) return fail('the selected element shows no connect handle');
  const ringAt = async (node) => {
    await page.mouse.move(node.x, node.y);
    return page.evaluate(() => {
      const ring = document.querySelector('[data-role="connect-ring"]');
      const note = document.querySelector('.connect-note');
      return { state: ring.hidden ? null : ring.dataset.state, note: note.hidden ? null : note.textContent, beside: note.getBoundingClientRect().left >= ring.getBoundingClientRect().right };
    });
  };
  const before = await objectCount(page);
  // Moves the outermost rows, where the elements without a legal relationship are, off the edge that nodesByRoom leaves out.
  await page.click('[data-role="zoom-out"]');
  await waitForRender(page);
  await handle.click();
  const targets = { legal: null, illegal: null };
  for (const node of await nodesByRoom(page)) {
    const ring = await ringAt(node);
    if (ring.state) targets[ring.state] ??= { ...node, ...ring };
    if (targets.legal && targets.illegal) break;
  }
  console.log(name, 'connect targets:', JSON.stringify(targets));
  if (!targets.illegal || !targets.legal) return fail(`the graph has no node that the selected element can connect to, or none that it cannot: ${JSON.stringify(targets)}`);
  if (targets.legal.note !== null) fail(`a target that can be connected has the note "${targets.legal.note}"`);
  if (!targets.illegal.note) fail('a target that cannot be connected has no note that says so');
  else if (!targets.illegal.beside) fail('the note of a target that cannot be connected is not beside its ring');
  await ringAt(targets.illegal);
  await page.mouse.down();
  await page.mouse.up();
  await waitForRender(page);
  if ((await page.locator('[data-role="connect-chooser"]').count()) !== 0) fail('a drop on a target that cannot be connected opens the chooser of relationship types');
  if ((await objectCount(page)) !== before) fail('a drop on a target that cannot be connected created a relationship');
  if (await page.locator('.connect-note').isVisible()) fail('the note stays after the drop on a target that cannot be connected');
}

// The gestures of the graph that no other check makes.
async function graphGestures(page, name) {
  const fail = (message) => problems.push(`[${name}] graphGestures: ${message}`);
  await reloadPage(page);
  await page.click('[data-role="graph-view"]');
  await page.waitForSelector('canvas');
  await page.click('[data-role="zoom-fit"]');
  await waitForRender(page);
  await zoomButtons(page, name, fail);
  await depthByWheel(page, name, fail);
  await depthBadges(page, name, fail);
  if ((await page.locator('[data-role="mode-edit"]').count()) === 0) return;
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  await paletteDrag(page, name, fail);
  await refusedConnection(page, name, fail);
}

// The nodes that a press can hit, the one with the most room around it first.
function nodesByRoom(page) {
  return page.evaluate(() => {
    const graph = document.querySelector('#graph');
    const area = graph.getBoundingClientRect();
    const all = graph.nodePlaces().filter((node) => node.index >= 0).flatMap((node) => {
      const at = graph.nodeAt(node.index);
      return at ? [{ index: node.index, x: area.left + at.x, y: area.top + at.y }] : [];
    });
    const room = (node) => Math.min(...all.filter((other) => other !== node).map((other) => Math.hypot(other.x - node.x, other.y - node.y)));
    return all.filter((node) => node.x > area.left + 90 && node.x < area.right - 90 && node.y > area.top + 60 && node.y < area.bottom - 60
      && graph.contains(document.elementFromPoint(node.x, node.y))).map((node) => ({ ...node, room: room(node) })).sort((a, b) => b.room - a.room);
  });
}

async function labelPriority(page, name) {
  const fail = (message) => problems.push(`[${name}] labelPriority: ${message}`);
  await reloadPage(page);
  await page.click('[data-role="graph-view"]');
  await page.click('[data-role="graph-simplified"]');
  await page.click('[data-role="zoom-fit"]');
  await waitForRender(page);
  const [chosen] = await nodesByRoom(page);
  if (!chosen) return fail('the graph has no node to click');
  await page.mouse.click(chosen.x, chosen.y);
  await waitForRender(page);
  // Picked after the click, whose details panel can cover a node. A label on another line cannot collide with the label of the selected node, which would drop it.
  const pointed = (await nodesByRoom(page)).find((node) => node.index !== chosen.index && Math.abs(node.y - chosen.y) > 120);
  if (!pointed) return fail('the graph has no second node far from the selected one');
  await page.mouse.move(pointed.x, pointed.y);
  await waitForRender(page);
  const order = await page.evaluate(() => document.querySelector('#graph').labelBoxes().map((box) => box.id));
  console.log(name, 'labelPriority:', JSON.stringify({ chosen: chosen.index, pointed: pointed.index, order }));
  if (order[0] !== `n${chosen.index}` || order[1] !== `n${pointed.index}`) fail(`the labels are placed in the order ${order.join(' ')}, not the selected node n${chosen.index}, then the node under the pointer n${pointed.index}, then the neighbours`);
  await page.mouse.move(0, 0);
}

async function toolbar(page, name, roles) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  const facts = await page.evaluate((wanted) => wanted.map((role) => {
    const button = document.querySelector(`button[data-role="${role}"]`);
    if (!button) return { role, missing: true };
    const icon = button.querySelector('svg.icon');
    const label = button.querySelector('[data-label]');
    const box = button.getBoundingClientRect();
    const iconBox = icon?.getBoundingClientRect();
    return {
      role,
      icon: !!iconBox && iconBox.width >= 12 && iconBox.height >= 12,
      title: button.title,
      label: button.getAttribute('aria-label'),
      hiddenText: !!label && label.getBoundingClientRect().width <= 2,
      width: box.width,
      height: box.height,
      emoji: /\p{Extended_Pictographic}/u.test(button.textContent ?? ''),
      disabled: button.disabled,
      opacity: Number(getComputedStyle(button).opacity),
    };
  }), roles);
  for (const fact of facts) {
    if (fact.missing) fail(`the toolbar has no ${fact.role} button`);
    else if (!fact.icon) fail(`the ${fact.role} button draws no icon`);
    else if (!fact.title || fact.title !== fact.label) fail(`the ${fact.role} button has no tooltip that is also its name`);
    else if (fact.emoji) fail(`the ${fact.role} button shows an emoji`);
    else if (fact.width < 24 || fact.height < 24) fail(`the ${fact.role} button is ${fact.width}x${fact.height}`);
    else if (fact.hiddenText && fact.width > 48) fail(`the icon-only ${fact.role} button is ${fact.width}px wide`);
  }
  const undo = facts.find((fact) => fact.role === 'undo');
  if (undo && !undo.missing && !(undo.disabled && undo.opacity < 0.8)) fail('Undo does not look disabled before any change');
}

async function detailsLayout(page, name, shotPrefix, where) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  for (const mode of ['edit', 'view']) {
    await page.click(`[data-role="mode-${mode}"]`);
    await waitForRender(page);
    const facts = await page.evaluate(() => {
      const side = document.querySelector('#side');
      const label = (el) => `${el.tagName.toLowerCase()}[${(el.dataset.key ?? el.dataset.role ?? el.textContent ?? '').trim().slice(0, 24)}]`;
      const items = [...side.querySelectorAll('label, textarea, input, button, p, li, h2, h3, select')].filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      });
      const overlaps = [];
      for (let left = 0; left < items.length; left += 1) {
        for (let right = left + 1; right < items.length; right += 1) {
          const a = items[left];
          const b = items[right];
          if (a.contains(b) || b.contains(a)) continue;
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          const width = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
          const height = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
          if (width > 1 && height > 1) overlaps.push(`${label(a)} over ${label(b)}`);
        }
      }
      const panel = side.getBoundingClientRect();
      const outside = items.filter((el) => {
        const box = el.getBoundingClientRect();
        return box.right > panel.right + 1 || box.left < panel.left - 1;
      }).map(label);
      const spilled = items.filter((el) => !['TEXTAREA', 'INPUT', 'SELECT'].includes(el.tagName) && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible').map(label);
      return { properties: side.querySelectorAll('.property').length, overlaps, outside, spilled };
    });
    console.log(name, `details panel (${where}, ${mode}):`, JSON.stringify({ properties: facts.properties, overlaps: facts.overlaps.length, outside: facts.outside.length, spilled: facts.spilled.length }));
    if (facts.properties < 5) fail(`the details panel shows ${facts.properties} properties on the ${where} page`);
    if (facts.overlaps.length > 0) fail(`${where} page, ${mode}: details panel boxes overlap: ${facts.overlaps.slice(0, 5).join('; ')}`);
    if (facts.outside.length > 0) fail(`${where} page, ${mode}: details panel boxes run outside the panel: ${facts.outside.slice(0, 5).join('; ')}`);
    if (facts.spilled.length > 0) fail(`${where} page, ${mode}: details panel text runs out of its box: ${facts.spilled.slice(0, 5).join('; ')}`);
    if (mode !== 'edit') continue;
    const scroll = (top) => page.evaluate((to) => {
      const side = document.querySelector('#side');
      side.scrollTop = to === 'end' ? side.scrollHeight : to === 'properties' ? Math.max(0, (side.querySelector('.property')?.offsetTop ?? 0) - side.offsetTop - 8) : 0;
    }, top);
    await scroll('properties');
    await page.screenshot({ path: `${shotPrefix}-${name}-details-${where}.png` });
    await scroll('end');
    await page.screenshot({ path: `${shotPrefix}-${name}-details-${where}-end.png` });
    await scroll('start');
  }
}

// A popup that closes must not scroll the table back to the control that opened it.
async function menuAfterScroll(page, name) {
  const top = () => page.evaluate(() => Math.round(document.querySelector('.tabulator-tableholder').scrollTop));
  if (await page.evaluate(() => { const grid = document.querySelector('.tabulator-tableholder'); return grid.scrollHeight - grid.clientHeight < 250; })) {
    console.log(name, 'the table is too short to scroll under a row menu');
    return;
  }
  await page.locator('[data-role="row-menu-open"]').first().click();
  await waitForRender(page);
  const box = await page.locator('.tabulator-tableholder').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await wheel(page, 250);
  const before = await top();
  await page.locator('[data-role="table-shown"]').click();
  await waitForRender(page);
  const after = await top();
  console.log(name, 'table scroll around a closed row menu:', JSON.stringify({ before, after }));
  if (before === 0 || after !== before) problems.push(`[${name}] closing the row menu moved the table from ${before} to ${after}`);
}

async function columnFilter(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  const shownCount = async () => Number(((await page.textContent('[data-role="table-shown"]')) ?? '').replace(/[,.](?=\d{3})/g, '').match(/\d+/g)?.map(Number).sort((a, b) => a - b)[0] ?? -1);
  const popups = () => page.locator('[data-role="filter-popup"]').count();
  const funnel = page.locator('[data-role="column-filter"][data-filter-column="purpose"]');
  if ((await funnel.count()) !== 1) {
    fail('the purpose column has no funnel button');
    return;
  }
  const before = await shownCount();
  await funnel.click();
  await waitForRender(page);
  if ((await popups()) !== 1) {
    fail('the funnel button opened no filter');
    return;
  }
  const offered = await page.locator('[data-role="filter-value"]').count();
  if (offered < 1) fail('the filter of the purpose column lists no value');
  const inside = await page.evaluate(() => {
    const box = document.querySelector('[data-role="filter-popup"]').getBoundingClientRect();
    return box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
  });
  if (!inside) fail('the filter runs outside the viewport');
  await page.locator('[data-role="filter-all"]').uncheck();
  await page.locator('[data-role="filter-value"]').first().check();
  await page.screenshot({ path: `${shotPrefix}-${name}-filter.png` });
  await page.click('[data-role="filter-apply"]');
  await waitForRender(page);
  const after = await shownCount();
  const state = await page.evaluate(() => {
    const button = document.querySelector('[data-role="column-filter"][data-filter-column="purpose"]');
    return { pressed: button?.getAttribute('aria-pressed'), focused: document.activeElement === button, rows: document.querySelectorAll('.tabulator-row').length };
  });
  console.log(name, 'filter:', JSON.stringify({ before, after, offered, ...state }));
  const narrows = offered > 1;
  if (narrows && !(after >= 1 && after < before)) fail(`one checked value of ${offered} left ${after} of ${before} rows`);
  if (narrows && state.pressed !== 'true') fail('the heading does not show its filter as active');
  if (!state.focused) fail('the focus did not return to the funnel button');
  await funnel.click();
  await waitForRender(page);
  await page.locator('[data-role="table-shown"]').click();
  await waitForRender(page);
  if ((await popups()) !== 0) fail('a press outside the filter left it open');
  if (!(await funnel.evaluate((button) => button === document.activeElement))) fail('a press outside the filter did not give the focus back to the funnel button');
  await page.locator('.tabulator-col [data-column="name"]').click({ button: 'right' });
  await page.click('[data-role="column-menu-filter"]');
  await waitForRender(page);
  if ((await popups()) !== 1) fail('the filter item of the heading menu opened no filter');
  await page.keyboard.press('Escape');
  await waitForRender(page);
  if ((await popups()) !== 0) fail('Escape did not close the filter');
  await page.screenshot({ path: `${shotPrefix}-${name}-filtered.png` });
  if (!narrows) return;
  await page.click('[data-role="filters-clear"]');
  await waitForRender(page);
  if ((await shownCount()) !== before) fail('clearing the filters did not bring every row back');
  if ((await page.locator('[data-role="filters-clear"]').count()) !== 0) fail('the clear control stayed after the filters were cleared');
}

// A link in a cell must not turn a drag over the cells into a drag of the link.
async function dragOverLinks(page, name) {
  const cells = page.locator('.tabulator-cell[tabulator-field="c-download"]');
  if ((await cells.count()) < 3 || (await cells.first().locator('a').count()) === 0) {
    console.log(name, 'no three rows with links to drag over');
    return;
  }
  await cells.first().scrollIntoViewIfNeeded();
  await waitForRender(page);
  const from = await cells.first().locator('a').boundingBox();
  const to = await cells.nth(2).boundingBox();
  if (!from || !to) {
    problems.push(`[${name}] the download column has no link to drag over`);
    return;
  }
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 30, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await waitForRender(page);
  const selected = await page.locator('.tabulator-cell.tabulator-range-selected[tabulator-field="c-download"]').count();
  console.log(name, 'cells selected by a drag over links:', selected);
  if (selected !== 3) problems.push(`[${name}] a drag over three links selected ${selected} cells`);
}

async function packageFindings(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  const landed = (key) => page.evaluate((wanted) => {
    const rows = [...document.querySelectorAll('.tabulator-row[aria-selected="true"]')];
    const row = rows[0];
    const box = row?.getBoundingClientRect();
    const text = (field) => row?.querySelector(`[tabulator-field="c-${field}"]`)?.textContent ?? null;
    return {
      tab: document.querySelector('[data-role="tab"][aria-selected="true"]')?.dataset.tab,
      marked: rows.length,
      vulnerability: text('vulnerability'),
      product: text('product'),
      scope: document.querySelector('#table-view [data-role="scope-chip"]')?.textContent ?? '',
      count: Number((document.querySelector('[data-role="tab"][data-tab="vulnerabilities"] .tab-count')?.textContent ?? '').replace(/\D/g, '')),
      seen: !!row && row.contains(document.elementFromPoint(box.left + 60, box.top + box.height / 2)),
      focused: !!row && row === document.activeElement,
      wanted,
    };
  }, key);
  let unscoped = 0;
  const back = async () => {
    const clear = page.locator('#table-view [data-role="scope-clear"]');
    if ((await clear.count()) > 0) await clear.click();
    await page.click('[data-role="tab"][data-tab="packages"]');
    await waitForRender(page);
    await page.waitForSelector('.tabulator-row');
  };
  await back();
  const heading = page.locator('.tabulator-col[tabulator-field="c-vulnerabilities"] .column-title');
  await heading.click();
  await waitForRender(page);
  const badges = (await page.locator('.tabulator-col[tabulator-field="c-vex"]').count()) > 0;
  for (const role of badges ? ['package-finding', 'package-findings'] : ['package-finding']) {
    const entry = page.locator(`[data-role="${role}"]`).first();
    if ((await entry.count()) === 0) {
      fail(`the Packages table has no ${role} while the Vulnerabilities tab has rows`);
      continue;
    }
    await entry.scrollIntoViewIfNeeded();
    await waitForRender(page);
    if (role === 'package-finding') await page.screenshot({ path: `${shotPrefix}-${name}-package-findings.png` });
    if (role === 'package-finding') {
      const hidden = await page.evaluate(() => [...document.querySelectorAll('.tabulator-cell[tabulator-field="c-vulnerabilities"]')].flatMap((cell) => {
        const box = cell.getBoundingClientRect();
        return [...cell.querySelectorAll('button, .vex-badge')].filter((part) => {
          const own = part.getBoundingClientRect();
          return own.width === 0 || own.right > box.right + 1 || own.bottom > box.bottom + 1 || part.scrollWidth > part.clientWidth + 1;
        }).map((part) => part.textContent);
      }));
      if (hidden.length > 0) fail(`the Vulnerabilities column cuts off ${hidden.join(', ')}`);
      const wrong = await page.evaluate(() => [...document.querySelectorAll('.tabulator-cell[tabulator-field="c-vulnerabilities"]')].filter((cell) => {
        const chips = cell.querySelectorAll('[data-role="package-finding"]').length + Number(cell.querySelector('[data-role="package-findings-more"]')?.textContent ?? 0);
        const total = cell.querySelector('[data-role="package-findings-total"]');
        const [all, open] = (total?.textContent.match(/\d+/g) ?? [0, 0]).map(Number);
        return all !== chips || open > all || (total !== null && total.getBoundingClientRect().bottom > cell.getBoundingClientRect().bottom + 1);
      }).length);
      if (wrong > 0) fail(`${wrong} cells of the Vulnerabilities column give no total, or a wrong one`);
    }
    const from = await entry.evaluate((button) => ({ label: button.firstChild.textContent, product: button.closest('.tabulator-row').querySelector('[tabulator-field="c-name"]').textContent }));
    await entry.click();
    await waitForRender(page);
    const facts = await landed(from);
    console.log(name, `${role}:`, JSON.stringify(facts));
    if (role === 'package-finding') unscoped = facts.count;
    if (facts.tab !== 'vulnerabilities' || facts.marked !== 1 || facts.product !== from.product) fail(`${role} did not lead to one row of its package`);
    else if (role === 'package-finding' && facts.vulnerability !== from.label) fail('an entry led to the row of another vulnerability');
    else if (role === 'package-findings' && (!facts.scope.includes(from.product) || facts.count >= unscoped)) fail('package-findings did not narrow the Vulnerabilities tab to its package');
    else if (!facts.seen || !facts.focused) fail(`${role} left its row outside the viewport or without the focus`);
    if (role === 'package-finding') await page.screenshot({ path: `${shotPrefix}-${name}-finding-row.png` });
    await back();
  }
  await heading.click();
  await heading.click();
  await waitForRender(page);
  return badges;
}

async function vulnerabilityTab(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await page.click('[data-role="tab"][data-tab="vulnerabilities"]');
  await waitForRender(page);
  await page.waitForSelector('.tabulator-row');
  const statuses = () => page.evaluate(() => [...document.querySelectorAll('.tabulator-cell[tabulator-field="c-status"]')].map((cell) => cell.querySelector('.vex-badge')?.dataset.status ?? ''));
  const all = await statuses();
  await page.locator('[data-role="column-filter"][data-filter-column="status"]').click();
  await page.waitForSelector('[data-role="filter-popup"]');
  const offered = await page.locator('[data-role="filter-value"]').evaluateAll((boxes) => boxes.map((box) => box.dataset.value).filter((value) => value !== ''));
  if (offered.length < 1) {
    fail('the filter of the status column offers no status');
    return;
  }
  await page.locator('[data-role="filter-all"]').uncheck();
  await page.locator(`[data-role="filter-value"][data-value="${offered[0]}"]`).check();
  await page.click('[data-role="filter-apply"]');
  await waitForRender(page);
  const kept = await statuses();
  console.log(name, 'vulnerabilities:', JSON.stringify({ before: all.length, after: kept.length, status: offered[0] }));
  if (kept.length < 1 || kept.some((status) => status !== offered[0])) fail(`filtering the status column by ${offered[0]} left the statuses ${[...new Set(kept)].join(', ')}`);
  await page.screenshot({ path: `${shotPrefix}-${name}-vulnerabilities.png` });

  await page.click('[data-role="filters-clear"]');
  await waitForRender(page);
  const link = page.locator('.tabulator-cell[tabulator-field="c-product"] [data-role="package-graph"]').first();
  if ((await link.count()) === 0) {
    fail('no product of the vulnerabilities tab is a link to its package');
  } else {
    const label = await link.textContent();
    await link.click();
    await waitForRender(page);
    await page.waitForSelector('canvas');
    const landed = await page.evaluate(() => ({ page: document.querySelector('.shell')?.getAttribute('data-shown-view'), chip: document.querySelector('#graph-view [data-role="scope-chip"]')?.textContent ?? null }));
    if (landed.page !== 'graph' || !landed.chip?.includes(label ?? '\u0000')) fail(`following ${label} did not open its graph: ${JSON.stringify(landed)}`);
    await page.click('#graph-view [data-role="scope-clear"]');
    await page.click('[data-role="table-view"]');
    await page.waitForSelector('.tabulator-row');
    await waitForRender(page);
  }
  await page.click('[data-role="tab"][data-tab="packages"]');
  await waitForRender(page);
  await page.waitForSelector('.tabulator-row');
}

async function cellEdit(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await page.click('[data-role="tab"][data-tab="packages"]');
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  const cell = page.locator('.tabulator-row').first().locator('.tabulator-cell[tabulator-field="c-purpose"]');
  const before = await cell.innerText();
  await cell.dblclick();
  await waitForRender(page);
  const editor = page.locator('input[data-role="cell-editor"]');
  if ((await editor.count()) !== 1) {
    fail('a double click on a purpose cell opened no editor');
    await page.click('[data-role="mode-view"]');
    return;
  }
  const options = page.locator('[data-role="combobox-option"]');
  const offered = await options.allInnerTexts();
  if (!offered.includes('install') || offered.length < 20) fail(`the purpose editor lists ${offered.length} candidates`);
  const inside = await page.evaluate(() => {
    const list = document.querySelector('[data-role="combobox-list"]');
    const input = document.querySelector('input[data-role="cell-editor"]');
    if (!list || !input) return false;
    const box = list.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    const apart = box.top >= field.bottom || box.bottom <= field.top;
    return apart && box.height > 0 && box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
  });
  if (!inside) fail('the candidate list is hidden, covers its input, or runs outside the viewport');
  await page.screenshot({ path: `${shotPrefix}-${name}-cell-edit.png` });
  const [typed, wanted] = before === 'install' ? ['arc', 'archive'] : ['ins', 'install'];
  await page.keyboard.type(typed);
  await waitForRender(page);
  const narrowed = await options.allInnerTexts();
  if (narrowed[0] !== wanted) fail(`typing "${typed}" lists ${JSON.stringify(narrowed)}`);
  await options.first().click();
  await waitForRender(page);
  const after = await cell.innerText();
  const stored = await page.evaluate(() => document.querySelector('#details-panel [data-key="software_primaryPurpose"]')?.value);
  console.log(name, 'cell edit:', JSON.stringify({ before, offered: offered.length, narrowed, after, stored }));
  if (after !== wanted || stored !== wanted) fail(`the chosen purpose is "${after}" in the cell and "${stored}" in the details panel`);
  if ((await page.locator('[data-role="combobox-list"]').count()) !== 0) fail('the candidate list stayed after the edit');
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  if ((await cell.innerText()) !== before) fail('Undo did not restore the purpose');
  await page.click('[data-role="mode-view"]');
}

async function cellCommitKeepsScroll(page, name) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await page.click('[data-role="tab"][data-tab="packages"]');
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  const scroll = () => page.evaluate(() => { const holder = document.querySelector('.tabulator-tableholder'); return [holder.scrollLeft, holder.scrollTop]; });
  for (const way of name === 'desktop' ? ['editor', 'menu'] : ['touch']) {
    const [field, value] = way === 'touch' ? ['c-version', '9.9.9-smoke'] : ['c-homePage', `https://smoke.example/${way}`];
    const cell = page.locator('.tabulator-row').nth(6).locator(`.tabulator-cell[tabulator-field="${field}"]`);
    if ((await cell.count()) === 0) {
      console.log(name, `commit by ${way} keeps the scroll: skipped: the table has no seventh row with ${field}`);
      continue;
    }
    await cell.evaluate((element) => element.scrollIntoView({ block: 'end', inline: 'center' }));
    await waitForRender(page);
    const before = await scroll();
    if (way === 'editor') {
      await cell.dblclick();
      await page.locator('input[data-role="cell-editor"]').fill(value);
      await page.keyboard.press('Enter');
    } else {
      if (way === 'menu') await cell.click({ button: 'right' });
      else {
        const at = await cell.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const y = Math.round(box.top + box.height / 2);
          const plain = (x) => { const hit = document.elementFromPoint(x, y); return !!hit && element.contains(hit) && !hit.closest('button, a, .tabulator-col-resize-handle'); };
          for (let x = Math.round(box.left + 24); x < box.right - 24; x += 4) if (plain(x) && plain(x - 14) && plain(x + 14)) return { x, y };
          return null;
        });
        if (!at) {
          fail('no point of the version cell is on top for a touch hold');
          break;
        }
        const touch = await page.context().newCDPSession(page);
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
        await page.waitForSelector('[data-role="row-menu"]');
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await waitForRender(page);
      }
      if ((await page.locator('[data-role="menu-paste-cell"]').count()) !== 1) {
        fail(`the ${way} menu of a version cell has no Paste into cell`);
        break;
      }
      await page.click('[data-role="menu-paste-cell"]');
      await page.locator('[data-role="paste-field"]').fill(value);
      await page.click('[data-role="paste-ok"]');
    }
    await waitForRender(page);
    const after = await scroll();
    const shown = await cell.innerText();
    console.log(name, `${way} commit into a cell at the bottom edge:`, JSON.stringify({ before, after, shown }));
    if (before[0] === 0 || before[1] === 0) fail(`the table did not scroll before the ${way} commit`);
    if (after[0] !== before[0] || after[1] !== before[1]) fail(`the ${way} commit into a cell moved the table from ${before} to ${after}`);
    if (shown !== value) fail(`the ${way} commit left "${shown}" in the cell`);
    await page.click('[data-role="undo"]');
    await waitForRender(page);
  }
  await page.click('[data-role="mode-view"]');
}

function parseTsv(text) {
  const lines = [];
  let line = [];
  let field = '';
  let quoted = false;
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[at + 1] === '"') { field += '"'; at++; } else quoted = false;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === '\t') { line.push(field); field = ''; }
    else if (char === '\n') { line.push(field); lines.push(line); line = []; field = ''; }
    else field += char;
  }
  line.push(field);
  lines.push(line);
  return text === '' ? [] : lines;
}

async function pasted(page) {
  await page.evaluate(() => {
    const area = document.createElement('textarea');
    area.dataset.smoke = 'paste';
    document.body.append(area);
    area.focus();
  });
  await page.keyboard.press('Control+V');
  await waitForRender(page);
  return page.evaluate(() => {
    const area = document.querySelector('textarea[data-smoke="paste"]');
    const value = area.value;
    area.remove();
    return value;
  });
}

async function pastedTable(page) {
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.contentEditable = 'true';
    box.dataset.smoke = 'paste-html';
    document.body.append(box);
    box.focus();
  });
  await page.keyboard.press('Control+V');
  await waitForRender(page);
  return page.evaluate(() => {
    const box = document.querySelector('[data-smoke="paste-html"]');
    const lines = box.querySelector('table') ? [...box.querySelectorAll('tr')].map((row) => [...row.cells].map((cell) => cell.innerText)) : null;
    box.remove();
    return lines;
  });
}

async function primeClipboard(page, text) {
  await page.evaluate((value) => {
    const area = document.createElement('textarea');
    area.dataset.smoke = 'prime';
    area.value = value;
    document.body.append(area);
    area.select();
  }, text);
  await page.keyboard.press('Control+C');
  await page.evaluate(() => document.querySelector('textarea[data-smoke="prime"]').remove());
}

async function clipboardParts(page) {
  return page.evaluate(async () => {
    const parts = {};
    for (const item of await navigator.clipboard.read()) for (const type of item.types) parts[type] = await (await item.getType(type)).text();
    return parts;
  });
}

async function dragCells(page, from, to) {
  const start = await from.boundingBox();
  const end = await to.boundingBox();
  await page.mouse.move(start.x + 6, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + 6, end.y + end.height / 2, { steps: 8 });
  await page.mouse.up();
  await waitForRender(page);
}

function shownRange(page) {
  return page.evaluate(() => [...document.querySelectorAll('.tabulator-row')]
    .map((row) => [...row.querySelectorAll('.tabulator-cell.tabulator-range-selected:not(.tabulator-range-row-header)')].map((cell) => cell.textContent))
    .filter((line) => line.length > 0));
}

async function copyByMenu(page, fail, role, said) {
  await page.evaluate(() => { document.querySelector('[data-role="clip-status"]').textContent = ''; });
  await page.click(`[data-role="row-menu"] [data-role="${role}"]`);
  const done = await page.waitForFunction((wanted) => document.querySelector('[data-role="clip-status"]')?.textContent === wanted, said, { timeout: 5000 }).then(() => true, () => false);
  await waitForRender(page);
  if (!done) fail(`${role} says "${await page.textContent('[data-role="clip-status"]')}", not "${said}"`);
}

async function tabToUnrenderedRow(page, name) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  const selected = () => page.inputValue('#details-panel [data-key="name"]');
  await page.click('[data-role="tab"][data-tab="files"]');
  await waitForRender(page);
  await page.waitForSelector('.tabulator-row .tabulator-cell[tabulator-field="c-purpose"]');
  await page.locator('.tabulator-row .tabulator-cell[tabulator-field="c-purpose"]').first().click();
  await waitForRender(page);
  const before = await selected();
  await page.evaluate(() => {
    const holder = document.querySelector('.tabulator-tableholder');
    holder.scrollTop = holder.scrollHeight;
  });
  await waitForRender(page);
  const unrendered = (await page.locator('.tabulator-row[aria-selected="true"]').count()) === 0;
  if (unrendered) {
    await page.keyboard.press('Tab');
    await waitForRender(page);
    const after = await selected();
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-selected'));
    console.log(name, 'Tab to a row that is scrolled away:', JSON.stringify({ before, after, focused }));
    if (after !== before) fail(`Tab with the details panel row scrolled away moved the details panel from "${before}" to "${after}"`);
    if (focused !== 'true') fail('Tab with the details panel row scrolled away did not focus that row');
  } else console.log(name, 'Tab to a row that is scrolled away: skipped: every row is rendered');
  await page.click('[data-role="tab"][data-tab="packages"]');
  await waitForRender(page);
  await page.waitForSelector('.tabulator-row .tabulator-cell[tabulator-field="c-version"]');
}

async function copyOfCutCopyright(page, name) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  const cell = page.locator('.tabulator-row').first().locator('.tabulator-cell[tabulator-field="c-copyright"]');
  await page.click('[data-role="mode-edit"]');
  await cell.scrollIntoViewIfNeeded();
  await cell.click();
  await waitForRender(page);
  const field = page.locator('#details-panel textarea[data-key="software_copyrightText"]');
  if ((await field.count()) === 0) console.log(name, 'copy of a cut copyright: skipped: the first package has none');
  else {
    const wanted = `${await field.inputValue()}\nsecond line`;
    await field.fill(wanted);
    await field.blur();
    await waitForRender(page);
    await cell.click();
    await waitForRender(page);
    const shown = await cell.innerText();
    await page.keyboard.press('Control+C');
    const copied = await pasted(page);
    console.log(name, 'copy of a cut copyright:', JSON.stringify({ shown, copied }));
    if (shown.includes('second line')) fail('not tested: the copyright cell shows more than its first line, so the copy check has no cut text');
    if (copied !== wanted) fail(`the copy of a copyright of two lines is ${JSON.stringify(copied)}`);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    try {
      await cell.click();
      await waitForRender(page);
      await page.keyboard.press('Shift+ArrowDown');
      await waitForRender(page);
      await page.keyboard.press('Control+C');
      const parts = await clipboardParts(page);
      const lines = parseTsv(parts['text/plain'] ?? '');
      console.log(name, 'block copy of a copyright of two lines:', JSON.stringify({ parts, lines }));
      if (lines.length !== 2 || lines[0]?.[0] !== wanted) fail(`Shift+ArrowDown and Ctrl+C from a copyright of two lines pasted ${JSON.stringify(lines)}`);
      if (!(parts['text/plain'] ?? '').startsWith(`"${wanted.replaceAll('"', '""')}"\n`)) fail('the TSV of a block does not keep the line break of the copyright inside one quoted field');
      if (!/<br style="mso-data-placement: ?same-cell;?">/.test(parts['text/html'] ?? '')) fail(`the HTML of a block joins the lines of the copyright with no same-cell <br>: ${parts['text/html']}`);
    } finally {
      await page.context().clearPermissions();
    }
    await page.click('[data-role="undo"]');
    await waitForRender(page);
    await page.evaluate(() => { document.querySelector('#side').scrollTop = 0; });
  }
  await page.click('[data-role="mode-view"]');
  await waitForRender(page);
}

async function rangeCopy(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await page.click('[data-role="tab"][data-tab="packages"]');
  await waitForRender(page);
  await page.waitForSelector('.tabulator-row');
  const rows = page.locator('.tabulator-row');
  const wanted = Math.min(await rows.count(), 3);
  const fields = await rows.first().locator('.tabulator-cell').evaluateAll((cells) => cells.map((cell) => cell.getAttribute('tabulator-field')));
  const idAt = fields.indexOf('c-id');
  if (idAt < 1) return fail('the Packages tab has no spdxId cell to copy');
  const last = Math.min(idAt + 1, fields.length - 1);
  const width = last;
  const copyBlock = async () => {
    const from = await rows.nth(0).locator('.tabulator-cell').nth(1).boundingBox();
    const to = await rows.nth(wanted - 1).locator('.tabulator-cell').nth(last).boundingBox();
    await page.mouse.move(from.x + 6, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
    await page.mouse.move(to.x + 6, to.y + to.height / 2, { steps: 5 });
    await page.mouse.up();
    await waitForRender(page);
    await page.keyboard.press('Control+C');
    return parseTsv(await pasted(page));
  };
  await primeClipboard(page, 'smoke-untouched');
  await page.keyboard.press('Control+C');
  const untouched = await pasted(page);
  console.log(name, 'copy before any selection:', JSON.stringify(untouched));
  if (untouched !== 'smoke-untouched') fail(`Ctrl+C before any selection replaced the clipboard with ${JSON.stringify(untouched)}`);

  const table = await copyBlock();
  const idColumn = idAt - 1;
  const titles = await page.evaluate((count) => [...document.querySelectorAll('.tabulator-row')].slice(0, count).map((row) => row.querySelector('.tabulator-cell[tabulator-field="c-id"] .tail-first')?.title ?? null), wanted);
  console.log(name, 'range copy:', JSON.stringify({ wanted, width, lines: table.length, fields: table.map((line) => line.length), id: table[0]?.[idColumn] }));
  if (table.length !== wanted) fail(`a drag over ${wanted} rows pasted ${table.length} lines`);
  if (table.some((line) => line.length !== width)) fail(`a drag over ${width} columns pasted lines of ${table.map((line) => line.length).join(',')} fields`);
  titles.forEach((title, at) => {
    if (title === null || table[at]?.[idColumn] !== title) fail(`the pasted spdxId of row ${at + 1} is "${table[at]?.[idColumn]}", not "${title}"`);
  });
  await page.screenshot({ path: `${shotPrefix}-${name}-range.png` });

  await primeClipboard(page, 'smoke-before');
  await page.click('[data-role="table-shown"]');
  await page.keyboard.press('Control+C');
  const outside = parseTsv(await pasted(page));
  console.log(name, 'copy with the focus outside the grid:', JSON.stringify({ lines: outside.length }));
  if (JSON.stringify(outside) !== JSON.stringify(table)) fail('Ctrl+C with the focus outside the grid did not copy the range');

  if (wanted > 1) {
    await rows.nth(1).locator('.tabulator-cell[tabulator-field="c-version"]').click();
    await waitForRender(page);
    const inspected = () => page.evaluate(() => document.querySelector('.tabulator-row[aria-selected="true"] .tabulator-cell[tabulator-field="c-id"] .tail-first')?.title ?? null);
    const before = await inspected();
    await page.keyboard.press('Tab');
    await waitForRender(page);
    const after = await inspected();
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-selected'));
    console.log(name, 'Tab from the grid:', JSON.stringify({ before, after, focused }));
    if (before === null || after !== before) fail(`Tab from the grid moved the details panel from "${before}" to "${after}"`);
    if (focused !== 'true') fail('Tab from the grid did not focus the details panel row');
  }
  await tabToUnrenderedRow(page, name);

  const search = page.locator('input[data-role="table-search"]');
  await search.fill('smoke-no-such-row');
  await waitForRender(page);
  await page.waitForFunction(() => document.querySelectorAll('.tabulator-row').length === 0);
  await primeClipboard(page, 'smoke-zero-rows');
  await page.focus('.tabulator-tableholder');
  await page.keyboard.press('Control+C');
  const empty = await pasted(page);
  console.log(name, 'copy from a table with no rows:', JSON.stringify(empty));
  if (empty !== 'smoke-zero-rows') fail(`Ctrl+C on a table with no rows replaced the clipboard with "${empty}"`);
  await search.fill('');
  await waitForRender(page);
  await page.waitForSelector('.tabulator-row');

  await page.locator('#details-panel h2, #details-panel h3, #details-panel label').first().click({ clickCount: 3 });
  await waitForRender(page);
  if (await page.evaluate(() => getSelection().isCollapsed)) fail('not tested: a triple click in the details panel selected no text before Select column');
  await page.locator('.tabulator-col[tabulator-field="c-id"]').click({ button: 'right' });
  await page.click('[data-role="column-menu-select"]');
  await page.keyboard.press('Control+C');
  const column = parseTsv(await pasted(page));
  const shown = (await page.textContent('[data-role="table-shown"]')) ?? '';
  const numbers = shown.replace(/[,.](?=\d{3})/g, '').match(/\d+/g) ?? [];
  console.log(name, 'select column:', JSON.stringify({ shown, lines: column.length, fields: column[0]?.length }));
  if (!numbers.includes(String(column.length))) fail(`Select column pasted ${column.length} lines while the table shows "${shown}"`);
  if (column.some((line) => line.length !== 1)) fail('Select column pasted more than one field per line');
  await primeClipboard(page, 'smoke-copy-column');
  await page.locator('.tabulator-col[tabulator-field="c-id"]').click({ button: 'right' });
  await page.screenshot({ path: `${shotPrefix}-${name}-heading-menu.png` });
  await page.click('[data-role="column-menu-copy"]');
  await waitForRender(page);
  if (JSON.stringify(parseTsv(await pasted(page))) !== JSON.stringify(column)) fail('Copy column copied something else than Select column and Ctrl+C');

  if (width < 2) return;
  await page.locator('.tabulator-col[tabulator-field="c-id"]').click({ button: 'right' });
  await page.click('[data-role="column-menu-hide"]');
  await waitForRender(page);
  await page.waitForSelector('[data-role="column-strip"][data-strip="id"]');
  await page.waitForSelector('.tabulator-row');
  const narrowed = await copyBlock();
  console.log(name, 'copy over a hidden column:', JSON.stringify({ fields: narrowed.map((line) => line.length) }));
  if (narrowed.length !== wanted || narrowed.some((line) => line.length !== width - 1)) fail(`a drag over ${width} columns with one hidden pasted lines of ${narrowed.map((line) => line.length).join(',')} fields`);
  await primeClipboard(page, 'smoke-hidden-only');
  const top = await rows.nth(0).locator('.tabulator-cell[tabulator-field="c-id"]').boundingBox();
  const bottom = await rows.nth(wanted - 1).locator('.tabulator-cell[tabulator-field="c-id"]').boundingBox();
  await page.mouse.move(top.x + top.width / 2, top.y + top.height / 2);
  await page.mouse.down();
  await page.mouse.move(bottom.x + bottom.width / 2, bottom.y + bottom.height / 2, { steps: 5 });
  await page.mouse.up();
  await waitForRender(page);
  const picked = await page.evaluate(() => [...new Set([...document.querySelectorAll('.tabulator-range-selected')].map((cell) => cell.getAttribute('tabulator-field')))]);
  await page.keyboard.press('Control+C');
  const hiddenOnly = await pasted(page);
  console.log(name, 'copy of a hidden column alone:', JSON.stringify({ picked, pasted: hiddenOnly }));
  if (picked.join() !== 'c-id') fail(`a drag down the hidden spdxId column selected ${picked.join(',')}`);
  else if (hiddenOnly !== 'smoke-hidden-only') fail(`Ctrl+C on a range of a hidden column alone replaced the clipboard with ${JSON.stringify(hiddenOnly)}`);
  await page.click('[data-role="column-strip"][data-strip="id"]');
  await waitForRender(page);
  await page.waitForSelector('.tabulator-col[tabulator-field="c-id"] .column-title');
}

async function rangeMenuCopy(page, name) {
  const probe = await cellHandleReader(page, name);
  if (!probe) return;
  const { fail, cell, state } = probe;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const rightClick = async (target) => {
    await target.click({ button: 'right' });
    await waitForRender(page);
    const entry = page.locator('[data-role="row-menu"] [data-role^="menu-copy-cell"]');
    return { kept: (await state()).selected, role: await entry.getAttribute('data-role'), label: ((await entry.textContent()) ?? '').trim() };
  };
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  try {
    await dragCells(page, cell(0, 1), cell(1, 3));
    const shown = await shownRange(page);
    await primeClipboard(page, 'smoke-keyed-block');
    await page.keyboard.press('Control+C');
    const keyed = parseTsv(await pasted(page));
    const keyedTable = await pastedTable(page);
    console.log(name, 'Ctrl+C of a block:', JSON.stringify({ shown, keyed, keyedTable }));
    if (shown.length !== 2 || shown.some((line) => line.length !== 3)) fail(`a drag over 2 rows and 3 columns selected ${JSON.stringify(shown)}`);
    if (!same(keyed, shown)) fail(`Ctrl+C of a block pasted ${JSON.stringify(keyed)}, not the selected cells ${JSON.stringify(shown)}`);
    if (!same(keyedTable, shown)) fail(`Ctrl+C of a block pasted ${JSON.stringify(keyedTable)} as HTML, not a table of the selected cells`);

    await primeClipboard(page, 'smoke-menu-block');
    await dragCells(page, cell(0, 1), cell(1, 3));
    const inside = await rightClick(cell(1, 2));
    await copyByMenu(page, fail, 'menu-copy-cells', 'Copied 6 cells.');
    const menuText = parseTsv(await pasted(page));
    const menuTable = await pastedTable(page);
    console.log(name, 'menu copy of a block:', JSON.stringify({ ...inside, menuText, menuTable }));
    if (inside.kept !== 6) fail(`a right click inside a block of 6 cells left ${inside.kept} cells selected`);
    if (inside.role !== 'menu-copy-cells' || inside.label !== 'Copy selected cells') fail(`the row menu inside a cell range offers ${inside.role} "${inside.label}"`);
    if (!same(menuText, shown)) fail(`the menu copy of a block pasted ${JSON.stringify(menuText)}, not the selected cells ${JSON.stringify(shown)}`);
    if (!same(menuTable, shown)) fail(`the menu copy of a block pasted ${JSON.stringify(menuTable)} as HTML, not a table of the selected cells`);

    await primeClipboard(page, 'smoke-menu-one');
    await cell(0, 1).click(PADDING_CORNER);
    await waitForRender(page);
    const wanted = (await shownRange(page))[0]?.[0];
    const one = await rightClick(cell(0, 1));
    await copyByMenu(page, fail, 'menu-copy-cell', 'Cell copied.');
    const oneParts = await clipboardParts(page);
    console.log(name, 'menu copy of one cell:', JSON.stringify({ ...one, wanted, oneParts }));
    if (one.kept !== 1 || one.role !== 'menu-copy-cell' || one.label !== 'Copy cell') fail(`the row menu of one selected cell offers ${one.role} "${one.label}" with ${one.kept} cells selected`);
    if (!wanted || !same(oneParts, { 'text/plain': wanted })) fail(`the menu copy of one cell wrote ${JSON.stringify(oneParts)}, not the text "${wanted}" alone`);

    // The existing rule of Tabulator: a right click outside the block makes that cell the range.
    await dragCells(page, cell(0, 1), cell(1, 3));
    const outside = await rightClick(cell(2, 1));
    console.log(name, 'right click outside a block:', JSON.stringify(outside));
    if (outside.kept !== 1 || outside.role !== 'menu-copy-cell') fail(`a right click outside a block left ${outside.kept} cells selected and offers ${outside.role}`);
    await page.keyboard.press('Escape');
    await waitForRender(page);
  } finally {
    await page.context().clearPermissions();
  }
}

const PADDING_CORNER = { position: { x: 4, y: 4 } };
const atCorner = (s) => s.count === 1 && s.shown && Math.abs(s.dx ?? 99) <= 1 && Math.abs(s.dy ?? 99) <= 1;

async function cellHandleReader(page, name) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  const rows = page.locator('.tabulator-row');
  for (const tab of ['packages', 'files', 'relationships', 'licenses']) {
    await page.click(`[data-role="tab"][data-tab="${tab}"]`);
    await waitForRender(page);
    if ((await rows.count()) >= 3) break;
  }
  if ((await rows.count()) < 3) return void fail('not tested: no tab has 3 rows for the cell handle');
  const state = () => page.evaluate(() => {
    const handles = [...document.querySelectorAll('[data-role="cell-handle"]')];
    const [one] = handles;
    const owner = one?.closest('.tabulator-cell');
    const box = one?.getBoundingClientRect();
    const own = owner?.getBoundingClientRect();
    return {
      count: handles.length,
      shown: !!one && getComputedStyle(one).display !== 'none',
      key: owner?.closest('.tabulator-row')?.dataset.key ?? null,
      field: owner?.getAttribute('tabulator-field') ?? null,
      dx: box && own ? Math.round(own.left + owner.clientLeft + owner.clientWidth - box.right) : null,
      dy: box && own ? Math.round(own.top + owner.clientTop + owner.clientHeight - box.bottom) : null,
      selected: document.querySelectorAll('.tabulator-cell.tabulator-range-selected:not(.tabulator-range-row-header)').length,
      inspected: document.querySelector('.tabulator-row[aria-selected="true"]')?.dataset.key ?? null,
    };
  });
  return {
    fail,
    rows,
    state,
    handle: page.locator('[data-role="cell-handle"]'),
    cell: (row, column) => rows.nth(row).locator('.tabulator-cell').nth(column),
  };
}

async function cellHandleMouse(page, name, shotPrefix) {
  const probe = await cellHandleReader(page, name);
  if (!probe) return;
  const { fail, rows, state, handle, cell } = probe;
  const copyTsv = async () => {
    await page.keyboard.press('Control+C');
    return parseTsv(await pasted(page));
  };
  const to = await cell(2, 2).boundingBox();
  await primeClipboard(page, 'smoke-handle');
  await dragCells(page, cell(0, 1), cell(2, 2));
  const block = await copyTsv();

  await primeClipboard(page, 'smoke-handle-drag');
  await cell(0, 1).click(PADDING_CORNER);
  await waitForRender(page);
  const one = await state();
  console.log(name, 'cell handle after a click:', JSON.stringify(one));
  if (!atCorner(one)) fail(`a click on a cell leaves ${one.count} cell handles, shown: ${one.shown}, ${one.dx}px from the right and ${one.dy}px from the bottom of its cell`);
  const inspected = one.inspected;

  const at = await handle.boundingBox();
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await waitForRender(page);
  const dragged = await state();
  const table = await copyTsv();
  console.log(name, 'cell handle drag:', JSON.stringify({ dragged, lines: table.length, fields: table.map((line) => line.length) }));
  if (dragged.selected !== 6) fail(`a drag of the handle over 3 rows and 2 columns selected ${dragged.selected} cells`);
  if (table.length !== 3 || table.some((line) => line.length !== 2)) fail(`Ctrl+C after a drag of the handle pasted ${JSON.stringify(table)}`);
  if (JSON.stringify(table) !== JSON.stringify(block)) fail('a drag of the handle copied another block than a plain drag over the same cells');
  if (dragged.inspected !== inspected) fail(`a drag of the handle moved the details panel from ${inspected} to ${dragged.inspected}`);
  if (!atCorner(dragged)) fail('the handle is not at the corner of the dragged range');
  const handleShown = await shownRange(page);
  const handleTable = await pastedTable(page);
  await primeClipboard(page, 'smoke-handle-menu');
  let handleMenu;
  let handleMenuTable;
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  try {
    await cell(1, 1).click({ button: 'right' });
    await waitForRender(page);
    await copyByMenu(page, fail, 'menu-copy-cells', 'Copied 6 cells.');
    handleMenu = parseTsv(await pasted(page));
    handleMenuTable = await pastedTable(page);
  } finally {
    await page.context().clearPermissions();
  }
  console.log(name, 'copy of a handle block:', JSON.stringify({ handleShown, handleTable, handleMenu, handleMenuTable }));
  if (JSON.stringify(table) !== JSON.stringify(handleShown)) fail(`Ctrl+C after a drag of the handle pasted ${JSON.stringify(table)}, not the selected cells ${JSON.stringify(handleShown)}`);
  if (JSON.stringify(handleTable) !== JSON.stringify(handleShown)) fail(`Ctrl+C after a drag of the handle pasted ${JSON.stringify(handleTable)} as HTML`);
  if (JSON.stringify(handleMenu) !== JSON.stringify(handleShown)) fail(`the menu copy after a drag of the handle pasted ${JSON.stringify(handleMenu)}`);
  if (JSON.stringify(handleMenuTable) !== JSON.stringify(handleShown)) fail(`the menu copy after a drag of the handle pasted ${JSON.stringify(handleMenuTable)} as HTML`);
  const rowKey = await rows.nth(2).evaluate((row) => row.dataset.key);
  if (dragged.key !== rowKey) fail('the handle is not in the last row of the dragged range');
  await page.screenshot({ path: `${shotPrefix}-${name}-handle.png` });

  const room = await page.evaluate(() => { const h = document.querySelector('.tabulator-tableholder'); return h.scrollHeight - h.clientHeight; });
  if (room <= 0) console.log(name, 'cell handle scroll: skipped: the table does not overflow');
  else {
    const scrollTo = async (end) => {
      const top = await page.evaluate((end) => { const h = document.querySelector('.tabulator-tableholder'); h.scrollTop = end === 'bottom' ? h.scrollHeight : 0; return h.scrollTop; }, end);
      await waitForRender(page);
      return { top, scrolled: await state() };
    };
    const bottom = await scrollTo('bottom');
    const back = await scrollTo('top');
    console.log(name, 'cell handle scroll:', JSON.stringify({ room, bottom, back }));
    if (bottom.top <= 0) fail(`the table holder did not scroll though it overflows by ${room}px`);
    const { scrolled } = back;
    if (!atCorner(scrolled) || scrolled.key !== dragged.key || scrolled.field !== dragged.field) fail(`the handle left the corner of the range after a scroll down and back: ${JSON.stringify(scrolled)}`);
  }

  await page.click('[data-role="table-shown"]');
  const leftMany = await state();
  if (!leftMany.shown) fail('the handle of a range of several cells is hidden after the focus left the grid');
  await cell(0, 1).click(PADDING_CORNER);
  await page.click('[data-role="table-shown"]');
  const leftOne = await state();
  console.log(name, 'cell handle after the focus left:', JSON.stringify({ leftMany: leftMany.shown, leftOne: leftOne.shown }));
  if (leftOne.shown) fail('the handle of a one cell range is shown after the focus left the grid');

  // A press on the handle is a click on its cell until the pointer leaves that cell.
  await cell(0, 2).click(PADDING_CORNER);
  await waitForRender(page);
  const first = await state();
  await page.keyboard.press('ArrowDown');
  await waitForRender(page);
  const moved = await state();
  const pressed = await rows.nth(1).evaluate((row) => row.dataset.key);
  if (moved.key !== pressed || moved.inspected !== first.inspected || moved.inspected === pressed) fail(`the keyboard did not move the range off the details panel row: ${JSON.stringify({ first, moved, pressed })}`);
  await handle.click();
  await waitForRender(page);
  const reselected = await state();
  console.log(name, 'cell handle click:', JSON.stringify({ pressed, before: moved.inspected, inspected: reselected.inspected }));
  if (reselected.inspected !== pressed) fail(`a click on the handle selected the details panel row ${reselected.inspected}, not ${pressed}`);
  await handle.click({ button: 'right' });
  const menus = await page.locator('[data-role="row-menu"]').count();
  console.log(name, 'cell handle right click:', JSON.stringify({ menus }));
  if (menus !== 1) fail('a right click on the handle opened no row menu');
  await page.keyboard.press('Escape');

  // A release outside the host ends the drag even when the pointer left the grid straight from the corner cell.
  await page.evaluate(() => { const h = document.querySelector('.tabulator-tableholder'); h.scrollTop = h.scrollHeight; });
  await waitForRender(page);
  const holderBox = await page.locator('.tabulator-tableholder').boundingBox();
  const bottomRow = (await rows.count()) - 1;
  await cell(bottomRow, 1).click(PADDING_CORNER);
  await waitForRender(page);
  const before = await state();
  const corner = await handle.boundingBox();
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + corner.width / 2, holderBox.y + holderBox.height + 40, { steps: 6 });
  await page.mouse.up();
  for (const [r, c] of [[0, 1], [1, 2]]) {
    const box = await cell(r, c).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  }
  const after = await state();
  console.log(name, 'cell handle released outside:', JSON.stringify({ bottomRow, before: before.selected, after: after.selected }));
  if (after.selected !== before.selected) fail(`hovering after a release outside the grid changed the selection from ${before.selected} to ${after.selected} cells`);

  await page.click('[data-role="tab"][data-tab="packages"]');
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  const editor = page.locator('input[data-role="cell-editor"]');
  await rows.first().locator('.tabulator-cell[tabulator-field="c-version"]').click(PADDING_CORNER);
  await waitForRender(page);
  await handle.dblclick();
  await waitForRender(page);
  const opened = await editor.count();
  console.log(name, 'cell handle double click:', JSON.stringify({ editors: opened }));
  if (opened !== 1) fail(`a double click on the handle opened ${opened} cell editors, not 1`);
  await page.keyboard.press('Escape');
  await waitForRender(page);
  await page.click('[data-role="mode-view"]');
  await waitForRender(page);

  const redrawByCollapsingDetails = async () => {
    for (let turn = 0; turn < 2; turn += 1) {
      await page.click('[data-role="details-panel-collapse"]');
      await waitForRender(page);
    }
  };
  await redrawByCollapsingDetails();
  await page.focus('.tabulator-tableholder');
  const redrawn = await state();
  const last = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.tabulator-cell.tabulator-range-selected:not(.tabulator-range-row-header)')];
    const corner = cells.at(-1);
    return { selected: cells.length, key: corner?.closest('.tabulator-row')?.dataset.key ?? null, field: corner?.getAttribute('tabulator-field') ?? null };
  });
  console.log(name, 'cell handle after a redraw:', JSON.stringify({ redrawn, last }));
  if (!atCorner(redrawn) || redrawn.key !== last.key || redrawn.field !== last.field) fail(`the handle is not in the corner cell of the range after a redraw: ${JSON.stringify({ redrawn, last })}`);
}

async function cellHandleTouch(page, name, shotPrefix) {
  const probe = await cellHandleReader(page, name);
  if (!probe) return;
  const { fail, state, handle, cell } = probe;
  await cell(0, 1).click(PADDING_CORNER);
  await waitForRender(page);
  const start = await state();
  console.log(name, 'cell handle after a tap:', JSON.stringify(start));
  if (!start.shown) return fail(`a tap on a cell shows no cell handle: ${JSON.stringify(start)}`);
  const at = await handle.boundingBox();
  const target = await cell(2, 1).boundingBox();
  const touch = await page.context().newCDPSession(page);
  const point = (x, y) => ({ x: Math.round(x), y: Math.round(y) });
  const drag = async (start, end) => {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(...start)] });
    for (let step = 1; step <= 8; step += 1) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(start[0] + ((end[0] - start[0]) * step) / 8, start[1] + ((end[1] - start[1]) * step) / 8)] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await waitForRender(page);
  };
  await drag([at.x + at.width / 2, at.y + at.height / 2], [target.x + target.width / 2, target.y + target.height / 2]);
  const extended = await state();
  console.log(name, 'cell handle touch drag:', JSON.stringify({ start: start.selected, extended: extended.selected }));
  if (start.selected !== 1 || extended.selected !== 3) fail(`a touch drag of the handle changed the range from ${start.selected} to ${extended.selected} cells, not 1 to 3`);
  await page.screenshot({ path: `${shotPrefix}-${name}-handle.png` });

  const holder = () => page.evaluate(() => { const h = document.querySelector('.tabulator-tableholder'); return [h.scrollLeft, h.scrollTop]; });
  const before = await holder();
  const plain = await cell(1, 1).boundingBox();
  await drag([plain.x + plain.width - 8, plain.y + 4], [plain.x + plain.width - 128, plain.y - 26]);
  const after = await holder();
  const kept = await state();
  console.log(name, 'touch drag from a cell:', JSON.stringify({ before, after, selected: kept.selected }));
  if (after[0] === before[0] && after[1] === before[1]) fail('a touch drag from a cell did not scroll the table');
  if (kept.selected !== extended.selected) fail(`a touch drag from a cell changed the range from ${extended.selected} to ${kept.selected} cells`);
}

async function tablePage(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await page.waitForSelector('.tabulator-row').catch(() => fail('no .tabulator-row appeared on the start page'));
  const start = await page.evaluate(() => ({
    page: document.querySelector('.shell')?.getAttribute('data-shown-view'),
    tab: document.querySelector('[data-role="tab"][aria-selected="true"]')?.getAttribute('data-tab'),
    canvases: document.querySelectorAll('canvas').length,
    counts: Object.fromEntries([...document.querySelectorAll('[data-role="tab"]')].map((tab) => [tab.dataset.tab, Number((tab.querySelector('.tab-count')?.textContent ?? '').replace(/\D/g, ''))])),
  }));
  console.log(name, 'start:', JSON.stringify(start));
  if (start.page !== 'table' || start.tab !== 'packages') fail(`the page opened on ${start.page}/${start.tab}, not on the Packages tab`);
  if (start.canvases !== 0) fail('the graph was drawn before its page was shown');
  await toolbar(page, name, ['menu', 'table-view', 'graph-view', 'mode-view', 'mode-edit', 'undo', 'redo', 'export-json', 'export-html']);
  await page.screenshot({ path: `${shotPrefix}-${name}-table.png` });

  const payload = JSON.stringify(await documentInFile());
  const tableIndexOf = await page.evaluate((payload) => {
    const text = document.querySelector('.tabulator')?.textContent ?? '';
    return {
      rows: document.querySelectorAll('.tabulator-row').length,
      images: document.querySelectorAll('img:not(header h1 > img[data-role="app-icon"][src^="data:"])').length,
      markupInData: payload.includes('evil.example'),
      markupAsText: text.includes('<img src="https://evil.example/x">'),
    };
  }, payload);
  console.log(name, 'table:', JSON.stringify(tableIndexOf));
  if (tableIndexOf.rows < 1) fail('the Packages tab has no rows');
  if (tableIndexOf.images !== 0) fail('the page built an img');
  if (tableIndexOf.markupInData && !tableIndexOf.markupAsText) fail('the markup in the data was not shown as text');

  let cutIdentifiers = 0;
  for (const tab of ['files', 'licenses', 'relationships', 'other', 'document', 'vulnerabilities', 'packages']) {
    await page.click(`[data-role="tab"][data-tab="${tab}"]`);
    await waitForRender(page);
    if (tab === 'document') {
      if ((await page.locator('[data-role="document-tab"] dt').count()) < 1) fail('the Document tab shows no panel');
      continue;
    }
    if (start.counts[tab] === 0) continue;
    await page.waitForSelector('.tabulator-row').catch(() => fail(`the ${tab} tab shows no rows`));
    const shown = await page.textContent('[data-role="table-shown"]');
    const numbers = (shown ?? '').replace(/[,.](?=\d{3})/g, '').match(/\d+/g) ?? [];
    if (!numbers.includes(String(start.counts[tab]))) fail(`the ${tab} tab says "${shown}" for ${start.counts[tab]} rows`);
    const tails = await page.evaluate(() => {
      const ids = [...document.querySelectorAll('.tabulator-cell[tabulator-field="c-id"] .cell-text')];
      const marked = [...document.querySelectorAll('.tabulator-cell .tail-first')];
      const cut = marked.filter((node) => node.scrollWidth > node.clientWidth);
      const hidden = cut.filter((node) => {
        const run = node.firstElementChild?.getBoundingClientRect();
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return !run || run.right > box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth) + 1 || node.title === '';
      });
      return { ids: ids.length, unmarked: ids.filter((cell) => cell.textContent !== '' && !marked.includes(cell)).length, cut: cut.length, hidden: hidden.map((node) => node.textContent) };
    });
    console.log(name, `${tab} identifiers:`, JSON.stringify(tails));
    if (tails.ids < 1 || tails.unmarked > 0) fail(`the ${tab} tab shows ${tails.ids} spdxId cells, ${tails.unmarked} of them cut at the end`);
    if (tails.hidden.length > 0) fail(`the ${tab} tab cuts the end of ${tails.hidden.length} identifiers: ${tails.hidden[0]}`);
    cutIdentifiers += tails.cut;
  }
  if (cutIdentifiers < 1) fail('no identifier was too long for its cell, so the smoke did not see one cut at its start');
  if (start.counts.vulnerabilities > 0) {
    await vulnerabilityTab(page, name, shotPrefix);
    await packageFindings(page, name, shotPrefix);
  }

  if (name === 'desktop') {
    await rangeCopy(page, name, shotPrefix);
    await cellHandleMouse(page, name, shotPrefix);
    await rangeMenuCopy(page, name);
    await dragOverLinks(page, name);
    await menuAfterScroll(page, name);
    await copyOfCutCopyright(page, name);
  }
  if (name === 'iphone') await cellHandleTouch(page, name, shotPrefix);
  await cellCommitKeepsScroll(page, name);
  await columnFilter(page, name, shotPrefix);
  await cellEdit(page, name, shotPrefix);

  const first = page.locator('.tabulator-row').first();
  await first.locator('.tabulator-cell').nth(2).click();
  await waitForRender(page);
  const picked = await first.locator('[data-role="package-graph"]').textContent();
  const detail = await page.evaluate(() => {
    const field = document.querySelector('#details-panel textarea[data-key="name"]');
    const grid = document.querySelector('.table-page')?.getBoundingClientRect();
    const side = document.querySelector('#side')?.getBoundingClientRect();
    return { name: field?.value ?? null, selected: document.querySelectorAll('.tabulator-row[aria-selected="true"]').length, below: !!grid && !!side && side.top >= grid.bottom - 1, sideHeight: side?.height ?? 0 };
  });
  console.log(name, 'selection:', JSON.stringify({ picked, ...detail }));
  if (detail.name !== picked) fail(`selecting the package ${picked} showed ${detail.name} in the details panel`);
  if (detail.selected !== 1) fail(`${detail.selected} rows are marked as selected`);
  if (!detail.below || detail.sideHeight < 80) fail('the details panel is not along the bottom of the table view');
  await page.screenshot({ path: `${shotPrefix}-${name}-table-selected.png` });
  await detailsLayout(page, name, shotPrefix, 'table');

  if (start.counts.packages > 1) {
    await first.focus();
    await page.keyboard.press('ArrowDown');
    await waitForRender(page);
    // By the row and not by the name alone: a recipe and its package have the same name.
    const second = page.locator('.tabulator-row').nth(1);
    const moved = await page.evaluate(() => document.querySelector('#details-panel textarea[data-key="name"]')?.value ?? null);
    if ((await second.getAttribute('aria-selected')) !== 'true' || moved !== await second.locator('[data-role="package-graph"]').textContent()) fail('the arrow key did not move the selection to the next row');
  }

  const overflow = page.locator('[data-role="cell-overflow"]').first();
  if ((await overflow.count()) > 0) {
    await overflow.scrollIntoViewIfNeeded();
    await overflow.click();
    await waitForRender(page);
    if ((await page.locator('[data-role="cell-popup"] li').count()) < 1) fail('an overflow cell opened no popup');
    await page.keyboard.press('Escape');
    await waitForRender(page);
    if ((await page.locator('[data-role="cell-popup"]').count()) !== 0) fail('Escape did not close the cell popup');
  }

  await first.locator('[data-role="row-menu-open"]').click();
  await waitForRender(page);
  const items = await page.locator('[data-role="row-menu"] [role="menuitem"]').count();
  if (items !== 4) fail(`the row menu of a package offers ${items} items`);
  await page.keyboard.press('Escape');
  await first.locator('.tabulator-cell').nth(2).click({ button: 'right' });
  await waitForRender(page);
  if ((await page.locator('[data-role="row-menu"]').count()) !== 1) fail('a right click opened no row menu');
  await page.click('[data-role="menu-scope"]');
  await waitForRender(page);
  if (!(await page.locator('.table-status [data-role="scope-chip"]').isVisible())) fail('scoping the tables showed no scope chip');
  await page.click('.table-status [data-role="scope-clear"]');

  await page.locator('.tabulator-row').first().locator('[data-role="package-graph"]').click();
  await page.waitForSelector('canvas').catch(() => fail('no canvas appeared after the package graph opened'));
  await waitForRender(page);
  const packageGraph = await page.evaluate(() => ({
    page: document.querySelector('.shell')?.getAttribute('data-shown-view'),
    chip: document.querySelector('#graph-view [data-role="scope-chip"]')?.textContent ?? null,
    counts: document.querySelector('[data-role="counts"]')?.textContent ?? '',
  }));
  packageGraph.total = (await documentInFile())['@graph'].length;
  console.log(name, 'package graph:', JSON.stringify(packageGraph));
  if (packageGraph.page !== 'graph') fail('the package name did not open the graph view');
  if (!packageGraph.chip || !packageGraph.chip.includes(picked ?? '\u0000')) fail(`the graph is not scoped to ${picked}: ${packageGraph.chip}`);
  const nodes = Number(/\d+/.exec(packageGraph.counts)?.[0] ?? -1);
  if (nodes < 1) fail('the scoped graph draws no node');
  if (packageGraph.total > 100 && nodes >= packageGraph.total) fail('the scoped graph draws the whole document');
  await page.screenshot({ path: `${shotPrefix}-${name}-scoped.png` });
  await toolbar(page, name, ['graph-simplified', 'graph-full', 'zoom-in', 'zoom-out', 'zoom-fit']);
  if (!(await page.locator('#side').isVisible())) {
    await page.click('[data-role="menu"]');
    await page.check('[data-role="details-panel-toggle"]');
    await detailsLayout(page, name, shotPrefix, 'graph');
    await page.uncheck('[data-role="details-panel-toggle"]');
    await page.click('[data-role="menu"]');
  } else {
    await detailsLayout(page, name, shotPrefix, 'graph');
  }
  await page.click('#graph-view [data-role="scope-clear"]');
  await waitForRender(page);
  if ((await page.locator('[data-role="scope-chip"]').count()) !== 0) fail('the chip did not clear the scope');

  for (const tab of ['files', 'licenses']) {
    if (start.counts[tab] === 0) continue;
    await page.click('[data-role="table-view"]');
    await page.click(`[data-role="tab"][data-tab="${tab}"]`);
    await waitForRender(page);
    const link = page.locator('.tabulator-row').first().locator('[data-role="package-graph"]');
    await link.waitFor().catch(() => fail(`the first cell of the ${tab} tab is not a link to the graph`));
    if ((await link.count()) === 0) continue;
    const named = await link.textContent();
    await link.click();
    await waitForRender(page);
    const landed = await page.evaluate(() => ({
      page: document.querySelector('.shell')?.getAttribute('data-shown-view'),
      chip: document.querySelector('#graph-view [data-role="scope-chip"]')?.textContent ?? null,
      counts: document.querySelector('[data-role="counts"]')?.textContent ?? '',
    }));
    console.log(name, `${tab} package graph:`, JSON.stringify({ named, ...landed }));
    if (landed.page !== 'graph') fail(`a name on the ${tab} tab did not open the graph view`);
    if (!landed.chip || !landed.chip.includes(named ?? '\u0000')) fail(`the graph is not scoped to ${named}: ${landed.chip}`);
    const drawn = Number(/\d+/.exec(landed.counts)?.[0] ?? -1);
    if (drawn < 1) fail(`the graph scoped from the ${tab} tab draws no node`);
    if (packageGraph.total > 100 && drawn >= packageGraph.total) fail(`the graph scoped from the ${tab} tab draws the whole document`);
    await page.screenshot({ path: `${shotPrefix}-${name}-scoped-${tab}.png` });
    await page.click('#graph-view [data-role="scope-clear"]');
  }
  await page.click('[data-role="graph-view"]');
}

const WINDOW_LOWER_THAN_POPUP = 420;

function hitWhenMovedOverLegend(handle) {
  const legend = document.querySelector('.legend-host').getBoundingClientRect();
  const area = handle.offsetParent.getBoundingClientRect();
  const { left, top } = handle.style;
  handle.style.left = `${legend.left - area.left + 4}px`;
  handle.style.top = `${legend.top - area.top + 4}px`;
  const box = handle.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  handle.style.left = left;
  handle.style.top = top;
  return hit === handle;
}

async function graphPopup(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await page.click('[data-role="graph-view"]');
  await page.click('[data-role="graph-simplified"]');
  await page.click('[data-role="zoom-fit"]');
  await waitForRender(page);
  const points = await page.evaluate(() => {
    const graph = document.querySelector('#graph');
    const origin = graph.getBoundingClientRect();
    return (graph.labelBoxes?.() ?? [])
      .map((box) => {
        const middle = origin.top + (box.top + box.bottom) / 2;
        if (box.side === 'right') return { x: origin.left + box.left - 10, y: middle };
        if (box.side === 'left') return { x: origin.left + box.right + 10, y: middle };
        return { x: origin.left + (box.left + box.right) / 2, y: origin.top + box.top - 10 };
      })
      .filter((point) => graph.contains(document.elementFromPoint(point.x, point.y)));
  });
  const popup = page.locator('[data-role="graph-popup"]');
  let clipped = null;
  for (const point of points.slice(0, 20)) {
    await page.mouse.click(point.x, point.y);
    await waitForRender(page);
    if ((await popup.count()) === 0) continue;
    clipped = await popup.evaluate((element) => {
      const values = [...element.querySelectorAll('dd')];
      const at = values.findIndex((value) => value.scrollWidth > value.clientWidth);
      return at < 0 ? null : at;
    });
    if (clipped !== null) break;
  }
  if ((await popup.count()) === 0) {
    fail('no click on a node opened its popup');
    return;
  }
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width, height: WINDOW_LOWER_THAN_POPUP });
  await waitForRender(page);
  const facts = await page.evaluate(() => {
    const popup = document.querySelector('[data-role="graph-popup"]');
    const box = popup.getBoundingClientRect();
    const area = document.querySelector('.graph-area').getBoundingClientRect();
    const legend = document.querySelector('.legend-host').getBoundingClientRect();
    const onTop = (x, y) => popup.contains(document.elementFromPoint(x, y));
    const shared = {
      left: Math.max(box.left, legend.left),
      right: Math.min(box.right, legend.right),
      top: Math.max(box.top, legend.top),
      bottom: Math.min(box.bottom, legend.bottom),
    };
    const overLegend = shared.left < shared.right && shared.top < shared.bottom;
    return {
      inside: box.top >= area.top && box.bottom <= area.bottom && box.left >= area.left && box.right <= area.right,
      scrolls: popup.scrollHeight > popup.clientHeight,
      onTop: onTop(box.left + box.width / 2, box.top + box.height / 2) && onTop(box.left + 4, box.top + 4) && onTop(box.right - 4, box.bottom - 4),
      overLegend,
      aboveLegend: !overLegend || onTop((shared.left + shared.right) / 2, (shared.top + shared.bottom) / 2),
      titleInk: getComputedStyle(popup.querySelector('[data-role="popup-title"]')).color === getComputedStyle(popup).color,
    };
  });
  console.log(name, 'popup:', JSON.stringify({ clipped, ...facts }));
  await page.screenshot({ path: `${shotPrefix}-${name}-popup.png` });
  await page.setViewportSize(size);
  await waitForRender(page);
  if (!facts.inside) fail('the popup runs outside the graph area');
  if (!facts.scrolls) fail('the popup does not scroll in a graph area lower than its content');
  if (!facts.onTop) fail('the graph covers the popup');
  if (!facts.aboveLegend) fail('the legend covers the popup');
  if (!facts.titleInk) fail('the title of the popup is not in the ink color of the popup');
  if (!facts.onTop || !facts.aboveLegend) return;
  if (clipped === null) fail('no popup had a value longer than its line');
  else {
    const value = popup.locator('dd').nth(clipped);
    const lineOf = () => value.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      ellipsis: getComputedStyle(element).textOverflow === 'ellipsis',
    }));
    const resting = await lineOf();
    await value.focus();
    await waitForRender(page);
    const focused = await lineOf();
    console.log(name, 'popup value:', JSON.stringify({ resting, focused }));
    if (!resting.ellipsis) fail('a long value of the popup is cut without an ellipsis');
    if (focused.height <= resting.height) fail('a long value of the popup did not open to its full text on focus');
  }
  await page.click('[data-role="popup-close"]');
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  const handle = page.locator('[data-role="connect-handle"]');
  if (!(await handle.isVisible())) fail('the selected node shows no connect handle in Edit');
  else {
    const reached = await handle.evaluate(hitWhenMovedOverLegend);
    console.log(name, 'connect handle over the legend:', reached);
    if (!reached) fail('the legend covers the connect handle');
  }
  if (name === 'iphone') await fieldSize(page, name, 'in the details panel in Edit');
  await page.click('[data-role="mode-view"]');
}

async function fieldSize(page, name, where) {
  const facts = await page.evaluate(() => {
    const onDemandFields = [['input', 'cell-editor'], ['select', 'node-choice']].map(([tag, className]) => Object.assign(document.body.appendChild(document.createElement(tag)), { className }));
    const visible = [...document.querySelectorAll('input, textarea, select')].filter((field) => field.getClientRects().length > 0 && getComputedStyle(field).visibility !== 'hidden');
    const small = visible.filter((field) => parseFloat(getComputedStyle(field).fontSize) < 16);
    const facts = { coarse: matchMedia('(pointer: coarse)').matches, visible: visible.length, small: small.map((field) => `${field.tagName.toLowerCase()}[${field.dataset.role ?? field.dataset.key ?? (field.className || field.type)}] ${getComputedStyle(field).fontSize}`) };
    for (const field of onDemandFields) field.remove();
    return facts;
  });
  console.log(name, `field size, ${where}:`, JSON.stringify({ ...facts, small: facts.small.length }));
  if (!facts.coarse) problems.push(`[${name}] the pointer is not coarse`);
  if (facts.visible === 0) problems.push(`[${name}] no field is visible ${where}`);
  for (const field of facts.small.slice(0, 5)) problems.push(`[${name}] ${where}, ${field} is under 16px, so iOS zooms on focus`);
}

// Both lists, on each view that the page has. The page must be made of
// fixtures/incomplete-sample.spdx.json, which fails both checks.
async function goToIssue(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  const openList = async () => {
    await page.click('[data-role="menu"]');
    await page.click('[data-role="menu-validation"]');
    await waitForRender(page);
  };
  const graph = (await documentInFile())['@graph'];
  const nameless = (type) => graph.findIndex((item) => item.type === type && item.name === undefined);
  const targets = [
    { list: 'schema-issues', starts: `/@graph/${nameless('software_Package')} `, index: nameless('software_Package') },
    { list: 'model-issues', starts: `software_File ${graph[nameless('software_File')].spdxId}:`, index: nameless('software_File') },
  ].map((target) => ({ ...target, id: graph[target.index].spdxId }));
  const follow = async ({ list, starts }) => {
    const at = await page.locator(`[data-role="${list}"] button`).evaluateAll((all, text) => all.findIndex((item) => item.textContent.startsWith(text)), starts);
    if (at < 0) throw new Error(`no row of ${list} starts with ${starts}`);
    await page.locator(`[data-role="${list}"] button`).nth(at).click();
    await waitForRender(page);
  };
  const hasTable = (await page.locator('#table-view').count()) > 0;
  const hasGraph = (await page.locator('#graph-view').count()) > 0;
  if (hasTable) {
    for (const target of targets) {
      await openList();
      await follow(target);
      const facts = await page.evaluate((id) => {
        const row = document.querySelector('.tabulator-row[aria-selected="true"]');
        if (!row) return { row: false };
        const box = row.getBoundingClientRect();
        return {
          row: true,
          right: row.querySelector('[tabulator-field="c-id"] .tail-first')?.title === id,
          seen: row.contains(document.elementFromPoint(box.left + 60, box.top + box.height / 2)),
        };
      }, target.id);
      console.log(name, `issue in the table (${target.list}):`, JSON.stringify(facts));
      if (!facts.row || !facts.right) fail(`a row of ${target.list} did not select the row of its element`);
      else if (!facts.seen) fail(`a row of ${target.list} left the row of its element outside the viewport`);
    }
    await page.screenshot({ path: `${shotPrefix}-${name}-issue-table.png` });
  }
  if (hasGraph) {
    if (hasTable) await page.click('[data-role="graph-view"]');
    await page.waitForSelector('canvas');
    await waitForRender(page);
    for (const target of targets) {
      const place = () => page.evaluate((index) => {
        const graph = document.querySelector('#graph');
        const at = graph.nodeAt(index);
        if (!at) return null;
        const area = graph.getBoundingClientRect();
        const x = area.left + at.x;
        const y = area.top + at.y;
        return { offX: Math.round(at.x - area.width / 2), offY: Math.round(at.y - area.height / 2), seen: graph.contains(document.elementFromPoint(x, y)) };
      }, target.index);
      // The legend covers the left of the graph area and takes the wheel there.
      const box = await page.locator('#graph').boundingBox();
      const { offY } = await place();
      await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * (offY > 0 ? 0.2 : 0.8));
      for (let step = 0; step < 10; step += 1) await wheel(page, -240);
      const before = await place();
      await openList();
      await follow(target);
      const after = await place();
      console.log(name, `issue in the graph (${target.list}):`, JSON.stringify({ before, after }));
      if (before?.seen) fail('not tested: the zoom left the node in the viewport, so the graph did not have to move');
      if (!after?.seen || Math.abs(after.offX) > 2 || Math.abs(after.offY) > 2) fail(`a row of ${target.list} did not bring its node to the center of the graph`);
    }
    await openList();
    await follow({ list: 'schema-issues', starts: '/@graph/20 ' });
    const status = await page.textContent('[data-role="bulk-status"]');
    console.log(name, 'issue of an object that the graph does not draw:', JSON.stringify(status));
    if (!status) fail('going to an object that the graph does not draw said nothing');
    await page.screenshot({ path: `${shotPrefix}-${name}-issue-graph.png` });
  }
}

async function audit(page, name, where) {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(axeSource);
  const found = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }).then((result) => result.violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, impact, nodes }) => `${impact} ${id}: ${nodes.slice(0, 3).map((node) => node.target.join(' ')).join(' | ')}`)));
  await waitForRender(page);
  console.log(name, `axe, ${where}:`, found.length);
  for (const violation of found) problems.push(`[${name}] axe, ${where}: ${violation}`);
}

// Every task of the page without a pointer. Each stop of the Tab key must show the focus.
async function keyboard(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await page.evaluate(() => {
    window.smoke.pointers = 0;
    for (const type of ['pointerdown', 'mousedown', 'touchstart']) document.addEventListener(type, () => (window.smoke.pointers += 1), true);
  });
  const press = async (key) => {
    await page.keyboard.press(key);
    await waitForRender(page);
  };
  const focus = () => page.evaluate(() => {
    const node = document.activeElement;
    const grid = node?.classList.contains('tabulator-tableholder');
    const drawn = grid ? document.getElementById(node.getAttribute('aria-activedescendant')) : node;
    const box = drawn?.getBoundingClientRect();
    const css = drawn && getComputedStyle(drawn);
    const lost = !node || node === document.body;
    return {
      lost,
      what: lost ? 'nothing' : [node.tagName.toLowerCase(), node.dataset.role, node.dataset.tab ?? node.dataset.menuTab ?? node.dataset.key ?? node.dataset.column ?? node.dataset.filterColumn ?? node.dataset.strip, node.className].filter(Boolean).join(' '),
      ring: !!css && ((css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0) || (grid && css.boxShadow !== 'none')),
      seen: !!box && box.width > 0 && box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight,
    };
  });
  const on = (selector) => page.evaluate((wanted) => document.activeElement?.matches(wanted) === true, selector);
  const expectOn = async (selector, when) => {
    if (!(await on(selector))) fail(`${when}, the focus is on ${(await focus()).what} and not on ${selector}`);
  };
  const focusProblems = new Set();
  const goTo = async (selector, key = 'Tab') => {
    const visited = [];
    for (let step = 0; step < 90; step += 1) {
      if (await on(selector)) return step;
      await press(key);
      const at = await focus();
      visited.push(at.what);
      if (!at.lost && !at.ring) focusProblems.add(`${at.what} shows no focus`);
      if (!at.lost && !at.seen) focusProblems.add(`${at.what} is focused outside the viewport`);
    }
    throw new Error(`${key} does not reach ${selector}: ${visited.slice(-12).join(' > ')}`);
  };
  const menuEntry = async (selector) => {
    await goTo('[data-role="menu"]', 'Shift+Tab');
    await press('Enter');
    await goTo(selector);
    await press('Enter');
  };
  const scrollTop = () => page.evaluate(() => document.querySelector('.tabulator-tableholder').scrollTop);
  const hasTable = (await page.locator('#table-view').count()) > 0;
  const hasGraph = (await page.locator('#graph-view').count()) > 0;
  const steps = [];
  const downloads = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  // Headless Chromium shows no save picker, so a handle of the page's own making stands in for the chosen file.
  const pickFile = (failing) => page.evaluate((failing) => {
    window.smoke.saved = [];
    window.smoke.proposed = [];
    window.smoke.pick = async () => ({
      name: 'picked.html',
      createWritable: async () => {
        const chunks = [];
        return {
          write: async (chunk) => {
            if (failing) throw new DOMException('', 'NotAllowedError');
            chunks.push(chunk);
          },
          // As on a disk, the file holds only what was written before close.
          close: async () => { window.smoke.saved.push(await new Blob(chunks).text()); },
        };
      },
    });
  }, failing);
  const asked = page.locator('dialog[data-role="exported-dialog"][open]');

  await goTo('[data-role="menu"]');
  await press('Enter');
  await audit(page, name, 'menu');
  if (!(await on('#menu-panel button'))) fail('the menu opens without taking the focus');
  for (let step = 0; step < 60 && !(await on('[data-role="menu"]')); step += 1) {
    await press('Tab');
    if (!(await on('[data-role="menu"], #menu-panel *'))) {
      fail(`Tab leaves the open menu for ${(await focus()).what}`);
      break;
    }
  }
  await press('Escape');
  await expectOn('[data-role="menu"]', 'after Escape closes the menu');
  await menuEntry('[data-role="menu-licenses"]');
  if (!(await page.evaluate(() => document.activeElement?.closest('dialog[open]') !== null))) fail('the license dialog does not take the focus');
  await audit(page, name, 'license dialog');
  await press('Escape');
  await expectOn('[data-role="menu"]', 'after the license dialog closes');

  if (hasTable) {
    const grid = '.tabulator-tableholder';
    const row = '.tabulator-row';
    const activeField = () => page.evaluate(() => document.getElementById(document.querySelector('.tabulator-tableholder').getAttribute('aria-activedescendant'))?.getAttribute('tabulator-field'));
    const count = () => page.locator('.tabulator-row').count();

    await menuEntry('[data-role="menu-tab"][data-menu-tab="files"]');
    await goTo('[data-role="tab"][data-tab="files"]');
    while (!(await on('[data-tab="packages"]'))) await press('ArrowLeft');
    await press('Enter');
    const tab = await page.getAttribute('[data-role="tab"][aria-selected="true"]', 'data-tab');
    if (tab !== 'packages') fail(`the arrow keys and Enter opened the tab ${tab} and not packages`);
    await expectOn('[data-tab="packages"]', 'after the tab changes');
    await audit(page, name, 'packages');

    await goTo('[data-role="columns-open"]');
    await press('Enter');
    await audit(page, name, 'column picker');
    await press('Space');
    await press('Space');
    await press('Shift+Tab');
    await expectOn('[data-role="column-picker"] [data-role="columns-close"]', 'after Shift+Tab on the first control of the column picker');
    await press('Tab');
    await expectOn('[data-role="column-list"] li:first-child [data-role="column-toggle"]', 'after Tab on the last control of the column picker');
    await press('Escape');
    await expectOn('[data-role="columns-open"]', 'after the column picker closes');

    steps.push(['Tab stops to the headings', await goTo('.column-title')]);
    await press('Enter');
    const sorted = await page.getAttribute('[tabulator-field="c-name"].tabulator-col', 'aria-sort');
    if (sorted !== 'ascending') fail(`Enter on a heading gives the sort ${sorted}`);
    await press('ArrowRight');
    await expectOn('[data-filter-column="name"]', 'after the arrow key moves along the headings');
    await press('Enter');
    await audit(page, name, 'column filter');
    await press('Escape');
    await expectOn('[data-filter-column="name"]', 'after Escape closes the column filter');
    const all = await count();
    const part = await page.evaluate(() => document.querySelector('.tabulator-row [data-role="package-graph"], .tabulator-row .cell-text')?.textContent ?? '');
    await press('Enter');
    await page.keyboard.type(part);
    await goTo('[data-role="filter-apply"]');
    await press('Enter');
    await expectOn('[data-filter-column="name"]', 'after the column filter is applied');
    const kept = await count();
    steps.push(['rows before and after the filter', [all, kept]]);
    if (kept < 1 || (all > 1 && kept >= all)) fail(`the column filter left ${kept} of ${all} rows`);
    await goTo('[data-role="filters-clear"]', 'Shift+Tab');
    await press('Enter');
    if ((await focus()).lost) fail('clearing the filters loses the focus');

    await goTo('.tabulator-header button');
    while (!(await on('.column-title[data-column="spdxId"], .column-title[data-column="id"]'))) await press('ArrowRight');
    await press('Shift+F10');
    await audit(page, name, 'column menu');
    for (let at = 0; at < 12 && !(await on('[data-role="column-menu-hide"]')); at++) await press('ArrowDown');
    await press('Enter');
    await expectOn('[data-role="column-strip"]', 'after a column is hidden');
    await press('Enter');
    await expectOn('.column-title[data-column="id"]', 'after a column is shown again');

    await goTo(grid);
    await press('ArrowDown');
    await press('ArrowUp');
    await press('Enter');
    await press('Tab');
    if (!(await on(`${row}[aria-selected="true"]`))) fail(`Tab goes from the cells to ${(await focus()).what} and not to the selected row`);
    await press('Shift+F10');
    await audit(page, name, 'row menu');
    await press('ArrowDown');
    await press('Escape');
    await expectOn(`${row}[aria-selected="true"]`, 'after the row menu closes');
    await page.screenshot({ path: `${shotPrefix}-${name}-keyboard-row.png` });
    steps.push(['Tab stops from the row to the details', await goTo('#side *')]);

    await goTo(grid, 'Shift+Tab');
    while ((await activeField()) !== 'c-version') await press('ArrowRight');
    if ((await page.locator('[data-role="mode-edit"]').count()) > 0) {
      await press('F2');
      if (!(await page.isVisible('[data-role="view-notice"]'))) fail('F2 in View mode does not offer Edit mode');
      await press('Escape');
      await expectOn(grid, 'after Escape closes the notice');
      await press('F2');
      await expectOn('[data-role="notice-edit"]', 'after F2 in View');
      await press('Enter');
      await expectOn(grid, 'after the notice switches to Edit');
      await press('F2');
      await expectOn('[data-role="cell-editor"]', 'after F2');
      await audit(page, name, 'cell editor');
      await page.keyboard.press('Control+a');
      await page.keyboard.type('9.8.7');
      const scrolled = await scrollTop();
      await press('Enter');
      await expectOn(grid, 'after the cell editor closes');
      const edited = await page.evaluate(() => ({
        field: document.getElementById('grid-active-cell')?.getAttribute('tabulator-field'),
        text: document.getElementById('grid-active-cell')?.textContent,
      }));
      if (edited.field !== 'c-version' || edited.text !== '9.8.7') fail(`the edited cell is not the active cell: ${JSON.stringify(edited)}`);
      if ((await scrollTop()) !== scrolled) fail('the edit of a cell scrolls the table');

      const typeInCell = async (value) => {
        await press('F2');
        await page.keyboard.press('Control+a');
        await page.keyboard.type(value);
      };
      const marked = () => page.isVisible('[data-role="not-exported"]');
      const proposedName = basename(target).replace(/\.html$/, '.edited.html');
      const exportedTo = async (file, html, how, typed) => {
        const proposed = await page.evaluate(() => window.smoke.proposed);
        if (proposed.length !== 1 || proposed[0] !== proposedName) fail(`for ${how} the page proposed ${JSON.stringify(proposed)} to the save picker, not ${proposedName} once`);
        if ((await page.locator('[data-role="cell-editor"]').count()) > 0) fail(`the cell editor is still open after ${how}`);
        const cell = await page.evaluate(() => document.getElementById('grid-active-cell')?.textContent);
        if (cell !== typed) fail(`after ${how} the edited cell reads "${cell}", not the "${typed}" that was typed`);
        if (!html.toLowerCase().startsWith('<!doctype html>')) fail(`${how} is not a page: it starts with ${JSON.stringify(html.slice(0, 40))}`);
        else if (!(await documentInFile(html))['@graph'].some((element) => Object.values(element).includes(typed))) fail(`${how} does not hold the "${typed}" that was typed in the cell`);
        const said = await asked.locator('[data-role="exported-text"]').innerText();
        if (!said.includes(file)) fail(`the dialog after ${how} says "${said}" and does not name ${file}`);
        steps.push([how, { file, characters: html.length }]);
        if (await marked()) fail(`the document is marked as not exported after ${how}`);
        await goTo('[data-role="exported-decline"]');
        await press('Enter');
        await expectOn(grid, `after the dialog of ${how} closes`);
      };
      if (!(await marked())) fail('an edited cell does not mark the document as not exported');
      await press('F2'); await page.keyboard.type('zzz'); await press('Control+s');
      await expectOn(grid, 'after Ctrl+S in the cell editor and a cancelled save picker');
      if (!(await marked())) fail('a cancelled save picker cleared the not-exported mark');
      await pickFile(false);
      await typeInCell('smoke-typed-then-saved');
      await page.keyboard.press('Control+s');
      await asked.waitFor();
      const unprompted = await page.evaluate(() => window.smoke.unprompted);
      if (unprompted > 0) fail(`Ctrl+S asked for the save picker ${unprompted} times when no key press or click still counted, and Chromium refuses that`);
      if (downloads.length > 0) fail(`Ctrl+S downloaded ${downloads.join(', ')} when the picked file took the write`);
      const saved = await page.evaluate(() => window.smoke.saved);
      if (saved.length !== 1) fail(`Ctrl+S wrote and closed the picked file ${saved.length} times, not once`);
      await exportedTo('picked.html', saved[0] ?? '', 'the export by Ctrl+S in the cell editor through the save picker', 'smoke-typed-then-saved');

      await typeInCell('smoke-typed-then-downloaded');
      await press('Enter');
      if (!(await marked())) fail('an edit after an export does not mark the document as not exported');
      await pickFile(true);
      const [fallback] = await Promise.all([
        page.waitForEvent('download').catch(() => { throw new Error('the picked file refused the write, and the page downloaded nothing'); }),
        page.keyboard.press('Control+s'),
      ]);
      await asked.waitFor();
      if (fallback.suggestedFilename() !== proposedName) fail(`the download after the picked file refused the write is named ${fallback.suggestedFilename()}, not ${proposedName}`);
      await exportedTo(proposedName, readFileSync(await fallback.path(), 'utf8'), 'the download after the picked file refused the write', 'smoke-typed-then-downloaded');
    }

    const finding = page.locator('[data-role="package-finding"]');
    if ((await finding.count()) > 0) {
      const key = await finding.first().evaluate((node) => node.closest('.tabulator-row').dataset.key);
      const before = () => page.evaluate(() => document.getElementById('grid-active-cell')?.closest('.tabulator-row')?.dataset.key);
      for (let step = 0; step < 60 && (await before()) !== key; step += 1) await press('ArrowDown');
      await press('Enter');
      await goTo('[data-role="package-finding"]');
      const wanted = await page.evaluate(() => document.activeElement.querySelector('.finding-name').textContent);
      await press('Enter');
      await expectOn(`${row}[aria-selected="true"]`, 'after a vulnerability of a package is followed');
      const landed = await page.evaluate(() => document.activeElement.querySelector('[tabulator-field="c-vulnerability"]')?.textContent);
      steps.push(['vulnerability followed', landed]);
      if (landed !== wanted) fail(`the keyboard followed ${wanted} to the row of ${landed}`);
      await audit(page, name, 'vulnerabilities');
    }

    await goTo('#details-panel [data-key="name"], #details-panel [data-key="spdxId"]');
    await audit(page, name, 'details in Edit');
    while (!(await on('#details-panel textarea[data-key="name"]'))) {
      if ((await focus()).lost) throw new Error('the details have no name field');
      await press('Tab');
      if (!(await on('#side *'))) break;
    }
    if (await on('#details-panel textarea[data-key="name"]:not([readonly])')) {
      await page.keyboard.press('End');
      await page.keyboard.type('-kb');
      await press('Tab');
      const next = await focus();
      if (next.lost || !(await on('#details-panel *')) || (await on('[data-key="name"]:is(textarea)'))) fail(`Tab out of a changed field goes to ${next.what}`);
      const saved = await page.inputValue('#details-panel textarea[data-key="name"]');
      if (!saved.endsWith('-kb')) fail('Tab out of a changed field does not keep the change');

      const field = '#details-panel textarea[data-key="name"]';
      await press('Shift+Tab');
      await expectOn(field, 'after Shift+Tab back to the changed field');
      await page.keyboard.press('End');
      await page.keyboard.type('-typed-then-saved');
      await pickFile(false);
      await page.keyboard.press('Control+s');
      await asked.waitFor();
      const typed = await page.inputValue(field);
      if (typed !== `${saved}-typed-then-saved`) fail(`Ctrl+S in a field leaves "${typed}" in it, not "${saved}-typed-then-saved"`);
      const pages = await page.evaluate(() => window.smoke.saved);
      if (pages.length !== 1) fail(`Ctrl+S in a field wrote and closed the picked file ${pages.length} times, not once`);
      else if (!(await documentInFile(pages[0]))['@graph'].some((element) => element.name === `${saved}-typed-then-saved`)) fail(`the page that Ctrl+S in a field writes does not hold "${saved}-typed-then-saved", which was typed in the field and not yet committed`);
      steps.push(['the export by Ctrl+S in a field of the details', { name: typed, characters: pages[0]?.length }]);
      await goTo('[data-role="exported-decline"]');
      await press('Enter');
      await expectOn(field, 'after the dialog of Ctrl+S in a field closes');
    }
  }

  await menuEntry('[data-role="menu-validation"]');
  await expectOn('#validation h2', 'after the menu opens the validation lists');
  await audit(page, name, 'validation');
  if ((await page.locator('#validation li button').count()) > 0) {
    await goTo('#validation li button');
    await press('Enter');
    const after = await focus();
    const chosen = await page.evaluate(() => document.querySelector('[data-role="details-panel-label"]').textContent);
    steps.push(['after a validation row', `${after.what}, selected: ${chosen}`]);
    if (after.lost) fail('following a validation row loses the focus');
    if (hasTable && !(await page.evaluate(() => {
      const row = document.querySelector('.tabulator-row[aria-selected="true"]');
      const box = row?.getBoundingClientRect();
      return !!row && row.contains(document.elementFromPoint(box.left + 60, box.top + box.height / 2));
    }))) fail('following a validation row does not show the row of its element');
  }

  if (hasGraph) {
    if (hasTable) {
      await goTo('[data-role="graph-view"]', 'Shift+Tab');
      await press('Enter');
    }
    await page.waitForSelector('canvas');
    await waitForRender(page);
    await goTo('[data-role="search"]', hasTable ? 'Tab' : 'Shift+Tab');
    const status = () => page.textContent('[data-role="bulk-status"]');
    await press('Enter');
    const first = await status();
    await press('Enter');
    const second = await status();
    await press('Shift+Enter');
    steps.push(['nodes by Enter in the search', [first, second, await status()]]);
    if (!first || first === second || (await status()) !== first) fail('Enter in the search field does not go from node to node and back');
    await expectOn('[data-role="search"]', 'after the search goes to a node');
    await audit(page, name, 'graph');
    if (await page.locator('[data-role="mode-edit"]').count()) {
      await goTo('[data-role="mode-edit"]', 'Tab');
      await press('Enter');
      await goTo('[data-role="open-relationship"]');
      await press('Enter');
      await audit(page, name, 'relationship dialog');
      await press('Escape');
      await expectOn('[data-role="open-relationship"]', 'after the relationship dialog closes');
    }
    await page.screenshot({ path: `${shotPrefix}-${name}-keyboard-graph.png` });
  }

  await goTo('[data-role="export-json"]', 'Shift+Tab');
  const [exported] = await Promise.all([page.waitForEvent('download'), press('Enter')]);
  steps.push(['exported', exported.suggestedFilename()]);
  if ((await focus()).lost) fail('the export loses the focus');
  const pointers = await page.evaluate(() => window.smoke.pointers);
  if (pointers !== 0) fail(`the run without a pointer had ${pointers} pointer events`);
  for (const [what, value] of steps) console.log(name, `keyboard, ${what}:`, JSON.stringify(value));
  for (const message of focusProblems) fail(message);
}

async function diff(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] ${message}`);
  await audit(page, name, 'diff');
  const exportControls = await page.locator('[data-role="export-as"], [data-role="export-json"], [data-role="export-html"], [data-role="modes"]').count();
  if (exportControls > 0) fail(`the page of a diff has ${exportControls} controls that edit or export`);
  const tabs = await page.locator('[data-role="tab"]').evaluateAll((buttons) => buttons.map((button) => button.dataset.tab).filter((tab) => tab !== 'document'));
  for (const change of ['added', 'removed', 'changed']) {
    let found = null;
    for (const tab of tabs) {
      await page.click(`[data-role="tab"][data-tab="${tab}"]`);
      await waitForRender(page);
      const toggle = page.locator(`[data-role="show-${change}"]`);
      const count = Number((await toggle.textContent()).replace(/\D/g, ''));
      if (count === 0) continue;
      await toggle.focus();
      await page.keyboard.press('Enter');
      await waitForRender(page);
      const held = await page.evaluate((role) => document.activeElement?.dataset.role === role, `show-${change}`);
      if (!held) fail(`${change} in ${tab}: the switch loses the focus`);
      const rows = await page.locator('.tabulator-row').evaluateAll((drawn) => drawn.map((row) => {
        const mark = row.querySelector('[tabulator-field="c-change"] .change-mark');
        const box = mark?.getBoundingClientRect();
        return { change: row.dataset.change, text: mark?.textContent ?? '', seen: !!box && box.width > 0, link: row.dataset.change === 'removed' && row.querySelector('button.chip:not([data-index]), [data-role="package-graph"]') !== null };
      }));
      const stray = rows.filter((row) => row.change !== change || !row.seen || row.link);
      if (rows.length === 0 || rows.length > count || stray.length > 0) fail(`${change} in ${tab}: ${rows.length} rows for a count of ${count}, and wrong ones: ${JSON.stringify(stray.slice(0, 2))}`);
      if (found === null) {
        found = { tab, count, text: rows[0]?.text };
        await page.screenshot({ path: `${shotPrefix}-${name}-diff-${change}.png` });
        if (change === 'changed') {
          await page.locator('.tabulator-row .cell-change button').first().click();
          await waitForRender(page);
          found.details = await page.locator('[data-role="cell-popup"] li').count();
          if (found.details < 1) fail('the popup of a changed row lists no change');
          const lines = await page.evaluate(() => [...document.querySelectorAll('.diff-line')].map((line) => ({ sign: line.dataset.sign, text: line.textContent, background: getComputedStyle(line).backgroundColor })));
          const tints = Object.fromEntries(lines.map(({ sign, background }) => [sign, background]));
          const unsigned = lines.filter(({ sign, text, background }) => !text.startsWith(`${sign} `) || background !== tints[sign] || background === 'rgba(0, 0, 0, 0)');
          if (lines.length === 0 || unsigned.length > 0 || tints['+'] === tints['-']) fail(`the changes are not signed lines tinted by their sign: ${JSON.stringify({ tints, unsigned: unsigned.slice(0, 2) })}`);
          await audit(page, name, 'changes of a row');
          await page.keyboard.press('Escape');
        }
      }
      await toggle.focus();
      await page.keyboard.press('Enter');
      await waitForRender(page);
    }
    console.log(name, `diff, ${change}:`, JSON.stringify(found));
    if (found === null) fail(`no tab has an element that was ${change}`);
  }
}

// The view reads the document only, so it works on any page with both views.
async function packageTree(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] packageTree: ${message}`);
  await reloadPage(page);
  await page.click('[data-role="packages-view"]');
  await waitForRender(page);
  const rows = page.locator('[data-role="card-row"]');
  const facts = () => page.evaluate(() => {
    const chosen = document.querySelector('[data-role="card-row"][aria-selected="true"]'), box = chosen?.getBoundingClientRect(), cards = document.querySelector('[data-role="cards"]').getBoundingClientRect();
    return {
      view: document.querySelector('.shell').dataset.shownView,
      rows: document.querySelectorAll('[data-role="card-row"]').length,
      stops: document.querySelectorAll('[data-role="card-row"][tabindex="0"]').length,
      chosen: chosen?.querySelector('strong').textContent ?? null,
      isSeen: !!box && box.top >= cards.top - 1 && box.top < cards.bottom,
      details: document.querySelector('[data-role="card-details"] h2')?.firstChild.textContent ?? null,
      focus: document.activeElement?.dataset.path ?? null,
      sideways: document.documentElement.scrollWidth - innerWidth,
    };
  });
  const start = await facts();
  if (start.rows === 0 || start.stops !== 1 || start.sideways > 0) fail(`the tree does not start with cards, one stop of the Tab key, and no sideways scroll: ${JSON.stringify(start)}`);
  await audit(page, name, 'package tree');

  const press = async (key) => {
    await page.keyboard.press(key);
    await waitForRender(page);
    return facts();
  };
  await page.locator('[data-role="card-row"][tabindex="0"]').focus();
  const last = await press('End'), first = await press('Home');
  if (start.rows > 1 && (last.focus === first.focus || first.focus !== await rows.first().getAttribute('data-path'))) fail(`Home and End do not go to the ends: ${JSON.stringify({ last: last.focus, first: first.focus })}`);
  const closed = page.locator('[data-role="card-row"][aria-expanded="false"]').first();
  if ((await closed.count()) > 0) {
    const path = await closed.getAttribute('data-path');
    await closed.focus();
    const before = await facts(), opened = await press('ArrowRight'), below = await press('ArrowRight'), above = await press('ArrowLeft'), shut = await press('ArrowLeft');
    if (opened.rows <= before.rows || opened.focus !== path || below.focus === path || above.focus !== path || shut.rows !== before.rows) fail(`the arrow keys do not open and close a card: ${JSON.stringify({ before, opened, below, above, shut })}`);
  }

  const choice = page.locator('[data-role="impact-choice"]');
  if (await choice.isVisible()) {
    const marks = () => page.evaluate(() => Array.from(document.querySelectorAll('.card[data-impact]'), (card) => ({ impact: card.dataset.impact, words: card.querySelector('.impact')?.textContent ?? '' })));
    await choice.selectOption({ index: 1 });
    await waitForRender(page);
    const inRange = await marks();
    const top = await page.evaluate(() => {
      const tree = document.querySelector('[data-role="cards"]'), row = document.querySelector('.card[data-impact]:not([data-impact="reached"])')?.closest('[data-role="card-row"]');
      return { gap: row && Math.round(row.getBoundingClientRect().top - tree.getBoundingClientRect().top), left: Math.round(tree.scrollHeight - tree.clientHeight - tree.scrollTop), scrolled: tree.scrollTop };
    });
    if (top.gap === undefined || top.gap < -1 || (top.gap > 2 && top.left > 1 && top.scrolled > 0)) fail(`the first card of the chosen vulnerability is not at the top: ${JSON.stringify(top)}`);
    if (inRange.length === 0 || inRange.some(({ words }) => words === '')) fail(`the chosen vulnerability colors no card, or one without words: ${JSON.stringify(inRange)}`);
    await audit(page, name, 'range of a vulnerability');
    await page.screenshot({ path: `${shotPrefix}-${name}-range.png` });
    await choice.selectOption({ index: 0 });
    await waitForRender(page);
    if ((await marks()).some(({ impact }) => impact === 'reached')) fail('a range is left without a chosen vulnerability');
  }

  const wanted = await rows.first().locator('strong').textContent();
  await rows.first().locator('.card').click();
  await waitForRender(page);
  const chosen = await facts();
  if (chosen.chosen !== wanted || chosen.details !== wanted) fail(`a click on ${wanted} does not show its details: ${JSON.stringify(chosen)}`);
  await audit(page, name, 'details of a card');
  await page.screenshot({ path: `${shotPrefix}-${name}-packages.png` });
  const files = page.locator('[data-role="card-files-toggle"]').first();
  if (await files.count() > 0) {
    await files.focus();
    await page.keyboard.press('Enter');
    const opened = await files.evaluate((toggle) => ({ hasFocus: document.activeElement === toggle, files: toggle.parentElement.querySelectorAll('[data-role="card-file"]').length }));
    if (!opened.hasFocus || opened.files === 0) fail(`Enter does not open the files of a package, or loses the focus: ${JSON.stringify(opened)}`);
    await audit(page, name, 'files of a package');
  }
  await page.locator('[data-role="card-member-row"]').first().focus();
  await page.keyboard.press('Enter');
  await waitForRender(page);
  // The grid draws its rows again when its observer sees that it is shown, which is before this later one does.
  await page.evaluate(() => new Promise((done) => {
    new IntersectionObserver((entries, own) => {
      own.disconnect();
      done();
    }).observe(document.querySelector('.tabulator'));
  }));
  const table = await page.evaluate(() => ({ view: document.querySelector('.shell').dataset.shownView, details: document.querySelector('#details-panel [data-key="name"]')?.value, isOnRow: document.activeElement.matches('.tabulator-row[aria-selected="true"]') }));
  if (table.view !== 'table' || !table.details || !table.isOnRow) fail(`Enter on a member does not lead to its row with the focus: ${JSON.stringify(table)}`);
  await page.goBack();
  await waitForRender(page);
  const back = await facts();
  if (back.view !== 'packages' || back.chosen !== wanted || !back.isSeen) fail(`Back does not return to the card: ${JSON.stringify(back)}`);

  const search = page.locator('[data-role="search"]');
  await search.fill(wanted);
  await waitForRender(page);
  const levels = await rows.evaluateAll((found) => found.map((row) => row.ariaLevel));
  if (levels.length === 0 || levels.some((level) => level !== '1')) fail(`the search does not give a flat list: ${levels}`);
  await rows.first().locator('.card').click();
  await waitForRender(page);
  const found = await facts();
  if (found.chosen === null || !found.isSeen || (await search.inputValue()) !== '') fail(`a found card is not shown in the tree: ${JSON.stringify(found)}`);
  console.log(name, 'packageTree:', JSON.stringify({ start, wanted, table, found }));
}

async function judgment(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] judgment: ${message}`);
  await reloadPage(page);
  await page.click('[data-role="packages-view"]');
  await waitForRender(page);
  const choice = page.locator('[data-role="impact-choice"]');
  if (!(await choice.isVisible())) return;
  await page.click('[data-role="mode-edit"]');
  await choice.selectOption({ index: 1 });
  await waitForRender(page);
  await page.locator('[data-role="card-row"]:has(.card[data-impact]:not([data-impact="reached"]))').first().locator('.card').click();
  await waitForRender(page);
  const narrow = await page.locator('[data-role="card-vulnerability"] .card-member-name').evaluateAll((names) => Math.min(...names.map((one) => one.getBoundingClientRect().width)));
  if (narrow < 100) fail(`the name of a vulnerability is ${narrow}px wide`);
  const judge = page.locator('[data-role="card-judge"]').first();
  await judge.click();
  await waitForRender(page);
  await audit(page, name, 'judgment dialog');
  const fields = {};
  for (const status of ['under_investigation', 'fixed', 'affected', 'not_affected']) {
    await page.selectOption('[data-role="judgment-status"]', status);
    fields[status] = await page.locator('[data-role="judgment-dialog"] textarea:visible').evaluateAll((shown) => shown.map((area) => area.dataset.role.replace('judgment-', '')).join());
  }
  if (JSON.stringify(Object.values(fields)) !== JSON.stringify(['notes', 'notes', 'action,notes', 'impact,notes'])) fail(`the dialog does not show the fields of each status alone: ${JSON.stringify(fields)}`);
  await page.fill('[data-role="judgment-impact"]', 'Not reachable');
  await page.click('[data-role="judgment-save"]');
  await waitForRender(page);
  const saved = await page.evaluate(() => ({ isOpen: document.querySelector('[data-role="judgment-dialog"]').open, focus: document.activeElement.dataset.role ?? document.activeElement.tagName }));
  if (saved.isOpen || saved.focus !== 'card-judge') fail(`Save does not return the focus to the button of the judgment: ${JSON.stringify(saved)}`);
  await page.screenshot({ path: `${shotPrefix}-${name}-judged.png` });
  console.log(name, 'judgment:', JSON.stringify({ fields, saved }));
}

async function backForward(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] backForward: ${message}`);
  const look = () => page.evaluate(() => ({
    tab: document.querySelector('[data-role="tab"][aria-selected="true"]')?.getAttribute('data-tab') ?? null,
    page: document.querySelector('.shell')?.getAttribute('data-shown-view') ?? null,
    inspected: document.querySelector('#details-panel textarea[data-key="name"]')?.value ?? null,
  }));
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
  const expect = async (label, want) => {
    await waitForRender(page);
    const got = await look();
    const shown = Object.fromEntries(Object.keys(want).map((key) => [key, got[key]]));
    if (!same(shown, want)) fail(`${label}: the screen is ${JSON.stringify(shown)}, not ${JSON.stringify(want)}`);
    return got;
  };
  const hashNow = () => page.evaluate(() => location.hash);
  const landed = (hash) => page.waitForFunction((want) => location.hash === want, hash, { timeout: DEADLINE });
  await reloadPage(page);
  const start = await look();
  if (start.tab !== 'packages' || start.page !== 'table' || start.inspected !== null) fail(`the page did not open on the start screen: ${JSON.stringify(start)}`);
  await page.click('[data-role="tab"][data-tab="files"]');
  await waitForRender(page);
  const files = await look();
  await page.locator('.tabulator-row').nth(1).click();
  await waitForRender(page);
  const chosen = await look();
  if (chosen.tab !== 'files' || chosen.inspected === null || chosen.inspected === '') fail(`a click on a row of Files selected nothing: ${JSON.stringify(chosen)}`);
  await page.click('[data-role="graph-view"]');
  await waitForRender(page);
  const graph = await look();
  if (graph.page !== 'graph' || graph.tab !== 'files' || graph.inspected !== chosen.inspected) fail(`the Graph switch gave ${JSON.stringify(graph)}`);
  const hash = await page.evaluate(() => location.hash);
  console.log(name, 'backForward, hash after the three actions:', hash);
  if (!hash.includes('tab=files') || !hash.includes('el=') || !hash.includes('page=graph')) fail(`the hash ${hash} does not hold the tab, the element, and the page`);
  await page.screenshot({ path: `${shotPrefix}-${name}-backforward-graph.png` });

  await page.goBack();
  await expect('Back from the graph', chosen);
  await page.goBack();
  await expect('Back from the selected row', files);
  await page.goBack();
  await expect('Back from the Files tab', start);
  await page.goForward();
  await expect('Forward to the Files tab', files);
  await page.goForward();
  await expect('Forward to the selected row', chosen);
  await page.goForward();
  await expect('Forward to the graph', graph);

  await page.reload();
  await expect('the reload with the hash, which keeps the tab of the hash in the tab strip', graph);
  const reloaded = await page.evaluate(() => location.hash);
  if (reloaded !== hash) fail(`the reload changed the hash from ${hash} to ${reloaded}`);
  await page.click('[data-role="table-view"]');
  await expect('the Table switch after the reload, which shows the tab that the hash held', chosen);
  await page.goBack();
  await expect('Back from the table after the reload', { page: graph.page, inspected: graph.inspected });
  await page.goBack();
  await expect('Back after the reload', chosen);
  const loaded = await page.evaluate(() => ({ url: location.href, entries: history.length }));
  console.log(name, 'backForward:', JSON.stringify({ start, files, chosen: chosen.inspected, graph: graph.page, ...loaded }));
  if (!loaded.url.startsWith('file:')) fail(`the page is not on file://: ${loaded.url}`);

  const returnShown = () => page.locator('#graph-view [data-role="graph-return"]').isVisible();
  await reloadPage(page);
  await page.locator('.tabulator-row').nth(0).click({ button: 'right' });
  await waitForRender(page);
  const table = await hashNow();
  await page.click('[data-role="menu-package-graph"]');
  await expect('Package graph', { page: 'graph' });
  if (!(await returnShown())) fail('Package graph shows no Back to the table');
  const packageGraph = await hashNow();
  await page.reload();
  await expect('the reload of a package graph', { page: 'graph' });
  if (!(await returnShown())) fail('the reload of a package graph loses Back to the table');
  await page.goBack();
  await landed(table);
  await expect('Back from a package graph', { page: 'table' });
  await page.goForward();
  await landed(packageGraph);
  await expect('Forward to a package graph', { page: 'graph' });
  if (!(await returnShown())) fail('Back and Forward lose Back to the table of a package graph');
  else {
    await page.click('#graph-view [data-role="graph-return"]');
    await expect('Back to the table of a package graph', { tab: 'packages', page: 'table' });
  }
  await reloadPage(page);
  await page.locator('.tabulator-row').nth(0).click({ button: 'right' });
  await page.click('[data-role="menu-scope"]');
  await waitForRender(page);
  const scoped = await hashNow();
  if (!scoped.includes('scope=')) fail(`the scope menu gave the hash ${scoped}`);
  await page.locator('.tabulator-row').nth(0).click({ button: 'right' });
  await page.click('[data-role="menu-package-graph"]');
  await expect('Package graph from a scoped table', { page: 'graph' });
  const scopedGraph = await hashNow();
  await page.goBack();
  await landed(scoped);
  await page.goForward();
  await landed(scopedGraph);
  await page.goBack();
  await landed(scoped).catch(async () => fail(`Back, Forward, and Back to a scoped table gave the hash ${await hashNow()}, not ${scoped}`));
  await expect('Back, Forward, and Back to a scoped table', { page: 'table' });
  await page.click('[data-role="graph-view"]');
  await expect('the graph of a scope from the scope menu', { page: 'graph' });
  if (await returnShown()) fail('a scope from the scope menu shows Back to the table');

  if ((await page.locator('[data-role="mode-edit"]').count()) === 0) return;
  const errors = problems.length;
  await reloadPage(page);
  await page.click('[data-role="mode-edit"]');
  let first = null;
  let second = null;
  const tried = [];
  // The middle of a row can be a chip, whose click selects another element.
  for (const tab of ['packages', 'files']) {
    await page.click(`[data-role="tab"][data-tab="${tab}"]`);
    await waitForRender(page);
    if ((await page.locator('.tabulator-row').count()) < 2) continue;
    await page.locator('.tabulator-row').nth(0).locator('.tabulator-cell[tabulator-field="c-id"]').click();
    const one = await expect(`the first row of ${tab}`, { page: 'table' });
    await page.locator('.tabulator-row').nth(1).locator('.tabulator-cell[tabulator-field="c-id"]').click();
    const two = await expect(`the second row of ${tab}`, { page: 'table' });
    tried.push([tab, one.inspected, two.inspected]);
    if (one.inspected !== null && two.inspected !== null && one.inspected !== two.inspected) {
      first = one;
      second = two;
      break;
    }
  }
  if (first === null || second === null) return fail(`no tab has two rows that show two elements: ${JSON.stringify(tried)}`);
  const draft = `${second.inspected} draft`;
  await page.locator('#details-panel textarea[data-key="name"]').fill(draft);
  await page.goBack();
  await expect('Back with a draft in the field, on the first element, which is unchanged', { page: 'table', inspected: first.inspected });
  await page.goForward();
  await expect('Forward to the element of the draft, which holds it', { page: 'table', inspected: draft });
  const undo = page.locator('[data-role="undo"]');
  if (await undo.isEnabled()) {
    await undo.click();
    await expect('Undo of the draft', { page: 'table', inspected: second.inspected });
  } else fail('Undo cannot take back the draft');
  if (problems.length !== errors) fail('the page threw an error or logged one while it went back with a draft in a field');

  await reloadPage(page);
  await page.click('[data-role="mode-edit"]');
  await page.click('[data-role="tab"][data-tab="files"]');
  const filesTab = await expect('the Files tab in Edit', { tab: 'files', page: 'table', inspected: null });
  const filesHash = await hashNow();
  await page.locator('.tabulator-row').nth(0).click();
  await waitForRender(page);
  await page.click('#details-panel [data-role="delete-object"]');
  await waitForRender(page);
  if ((await page.locator('dialog[data-role="cascade-dialog"][open]').count()) > 0) await page.click('[data-role="cascade-all"]');
  // Whether the page asks depends on what names the file in this fixture.
  await answer(page, 'yes');
  await expect('the delete of a file', filesTab);
  await page.goBack();
  await landed('').catch(async () => fail(`one Back after the delete gave the hash ${await hashNow()}`));
  await expect('one Back after the delete', { tab: 'packages', page: 'table' });
  await page.goForward();
  await landed(filesHash);
  await expect('Forward after the delete', filesTab);
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  if (await page.locator('[data-role="not-exported"]').isVisible()) fail('Undo of the delete left the document marked as not exported');
}

async function goToRelated(page, name) {
  const fail = (message) => problems.push(`[${name}] goToParent: ${message}`);
  await reloadPage(page);
  await page.click('[data-role="tab"][data-tab="files"]');
  await waitForRender(page);
  await page.locator('.tabulator-row').first().click({ button: 'right' });
  await page.click('[data-role="menu-show-graph"]');
  await page.waitForSelector('canvas');
  await waitForRender(page);
  const title = () => page.locator('[data-role="popup-title"]').textContent();
  const child = await title();
  const up = page.locator('[data-role="popup-go-to"]');
  if ((await up.count()) === 0) return fail(`the file ${child} has no button to a related element`);
  const facts = await up.evaluate((button) => ({ label: button.getAttribute('aria-label'), title: button.title, text: button.textContent, first: button.nextElementSibling?.querySelector('option')?.textContent }));
  if (facts.label !== 'Go to the chosen related element' || !facts.title.startsWith('Go to the chosen related element:') || facts.text !== '' || !facts.first?.startsWith('↖︎')) fail(`the icon of that button is ${JSON.stringify(facts)}`);
  await up.click();
  await waitForRender(page);
  const parent = await title();
  if (parent === child) fail(`going to a referencing element stayed on ${child}`);
  await page.goBack();
  await waitForRender(page);
  if ((await title()) !== child) fail(`Back after going to a referencing element shows ${await title()}, not ${child}`);
  console.log(name, 'go to a referencing element:', JSON.stringify({ child, parent, icon: facts }));
}

async function graphDrag(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] graphDrag: ${message}`);
  await reloadPage(page);
  await page.click('[data-role="graph-view"]');
  await page.waitForSelector('canvas');
  await waitForRender(page);
  await page.addScriptTag({ content: 'window.dragScrolls = 0; window.addEventListener("scroll", () => (window.dragScrolls += 1), true);' });
  const scrolled = () => page.evaluate(() => {
    let sum = window.scrollY + window.dragScrolls;
    for (let node = document.querySelector('#graph'); node; node = node.parentElement) sum += node.scrollTop;
    return sum;
  });
  const places = async () => new Map((await page.evaluate(() => document.querySelector('#graph').nodePlaces())).map((node) => [node.index, node]));
  const screenOf = (index) => page.evaluate((at) => {
    const found = document.querySelector('#graph').nodeAt(at);
    const area = document.querySelector('#graph').getBoundingClientRect();
    return found ? { x: area.left + found.x, y: area.top + found.y } : null;
  }, index);
  const selection = () => page.evaluate(() => /[#&]el=([^&]*)/.exec(location.hash)?.[1] ?? null);
  const pick = async (not) => (await nodesByRoom(page)).find((node) => !not.includes(node.index)) ?? null;
  const mouseDrag = async (from, by) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 6 });
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 6 });
    await page.mouse.up();
    await waitForRender(page);
  };
  const touch = await page.context().newCDPSession(page);
  const touchDrag = async (from, by) => {
    const at = (x, y) => [{ x, y, id: 1 }];
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from.x, from.y) });
    for (let step = 1; step <= 10; step += 1) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from.x + (by.x * step) / 10, from.y + (by.y * step) / 10) });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await waitForRender(page);
  };
  const near = (a, b, within) => Math.abs(a.x - b.x) <= within && Math.abs(a.y - b.y) <= within;
  const same = (a, b) => a !== undefined && b !== undefined && a.x === b.x && a.y === b.y;
  const unmoved = (before, after, except) => [...before].every(([index, was]) => index === except || !after.has(index) || same(was, after.get(index)));
  const towardCenter = async (at) => {
    const area = await page.locator('#graph').boundingBox();
    return { x: at.x < area.x + area.width / 2 ? 70 : -70, y: at.y < area.y + area.height / 2 ? 45 : -45 };
  };

  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  const scrollBefore = await scrolled();
  const roomToScroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  const chosen = [];
  for (const way of ['mouse', 'touch']) {
    const node = await pick(chosen);
    if (!node) return fail(`no node of the graph is free to drag with the ${way}`);
    chosen.push(node.index);
    const by = await towardCenter(node);
    const before = await places();
    const other = [...before.keys()].find((index) => index !== node.index && index >= 0);
    const otherAt = await screenOf(other);
    const selected = await selection();
    if (way === 'touch' && (await page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)).touchAction, node)) !== 'none') fail('the graph area under a finger lets the page take the gesture');
    await (way === 'mouse' ? mouseDrag : touchDrag)(node, by);
    const after = await places();
    const now = await screenOf(node.index);
    const moved = { x: now.x - node.x, y: now.y - node.y };
    console.log(name, `graph drag with the ${way}:`, JSON.stringify({ by, moved, scrolled: await scrolled(), roomToScroll }));
    if (!near(moved, by, 3)) fail(`the ${way} drag of ${JSON.stringify(by)} moved the node by ${JSON.stringify(moved)} on the screen`);
    if (same(before.get(node.index), after.get(node.index))) fail(`the ${way} drag left the node at its place in the plane of the nodes`);
    if (!unmoved(before, after, node.index)) fail(`the ${way} drag moved a node other than the one that was grabbed`);
    if (!near(await screenOf(other), otherAt, 1)) fail(`the ${way} drag panned the camera`);
    if ((await selection()) !== selected) fail(`the ${way} drag changed the selection from ${selected} to ${await selection()}`);
    if ((await scrolled()) !== scrollBefore) fail(`the ${way} drag scrolled the page`);
  }
  if (roomToScroll <= 0) console.log(name, 'graph drag: not tested: the page has no room to scroll');

  const flick = await pick(chosen);
  if (!flick) return fail('no node of the graph is free to flick');
  chosen.push(flick.index);
  const flickBy = await towardCenter(flick);
  const flickSelected = await selection();
  await page.mouse.move(flick.x, flick.y);
  await page.mouse.down();
  await page.mouse.move(flick.x + flickBy.x, flick.y + flickBy.y);
  await page.mouse.up();
  await waitForRender(page);
  const flicked = await screenOf(flick.index);
  if (!near({ x: flicked.x - flick.x, y: flicked.y - flick.y }, flickBy, 3)) fail(`a drag in one move moved the node by ${JSON.stringify({ x: flicked.x - flick.x, y: flicked.y - flick.y })}, not ${JSON.stringify(flickBy)}`);
  if ((await selection()) !== flickSelected) fail('the click that ends a drag in one move selected the node');

  await page.check('[data-role="box-select"]');
  await waitForRender(page);
  const beside = await page.evaluate((skip) => {
    const graph = document.querySelector('#graph');
    const area = graph.getBoundingClientRect();
    const nodes = graph.nodePlaces().filter((node) => node.index >= 0).flatMap((node) => {
      const at = graph.nodeAt(node.index);
      return at ? [{ ...at, x: area.left + at.x, y: area.top + at.y, index: node.index }] : [];
    });
    const clear = (x, y) => nodes.every((node) => Math.hypot(node.x - x, node.y - y) > node.radius + 6 + 2);
    const empty = (a, b) => nodes.every((node) => node.x < Math.min(a.x, b.x) || node.x > Math.max(a.x, b.x) || node.y < Math.min(a.y, b.y) || node.y > Math.max(a.y, b.y));
    const inside = (at) => at.x > area.left + 4 && at.x < area.right - 4 && at.y > area.top + 4 && at.y < area.bottom - 4
      && document.elementFromPoint(at.x, at.y)?.closest('.box-layer');
    for (const target of nodes.filter((node) => !skip.includes(node.index) && node.radius < 11)) {
      const reach = target.radius + 6 + 5;
      for (let turn = 0; turn < 12; turn += 1) {
        const angle = (turn * Math.PI) / 6;
        const from = { x: target.x + reach * Math.cos(angle), y: target.y + reach * Math.sin(angle) };
        const to = { x: from.x + 60 * Math.cos(angle), y: from.y + 60 * Math.sin(angle) };
        if (inside(from) && inside(to) && clear(from.x, from.y) && empty(from, to)) return { from, to, reach, radius: target.radius };
      }
    }
    return null;
  }, chosen);
  if (!beside) fail('no place beside a small node is free of every node to press at in box select, so the reach of the press is not checked');
  else {
    const was = await places();
    await page.mouse.move(beside.from.x, beside.from.y);
    await page.mouse.down();
    await page.mouse.move((beside.from.x + beside.to.x) / 2, (beside.from.y + beside.to.y) / 2, { steps: 4 });
    await page.mouse.move(beside.to.x, beside.to.y, { steps: 4 });
    const band = await page.locator('.box-band').evaluate((element) => !element.hidden);
    await page.mouse.up();
    await waitForRender(page);
    console.log(name, 'press beside a node in box select:', JSON.stringify({ ...beside, band }));
    if (!band) fail(`a press ${beside.reach.toFixed(1)} px from a node of radius ${beside.radius.toFixed(1)}, outside what is drawn of it, drew no box in box select`);
    if (!unmoved(was, await places())) fail('a press beside a node, outside what is drawn of it, moved a node in box select');
  }
  const boxNode = await pick(chosen);
  if (!boxNode) return fail('no node of the graph is free to drag in box select');
  chosen.push(boxNode.index);
  const boxBy = await towardCenter(boxNode);
  await mouseDrag(boxNode, boxBy);
  const boxMoved = await screenOf(boxNode.index);
  console.log(name, 'graph drag in box select:', JSON.stringify({ boxBy, moved: { x: boxMoved.x - boxNode.x, y: boxMoved.y - boxNode.y } }));
  if (!near({ x: boxMoved.x - boxNode.x, y: boxMoved.y - boxNode.y }, boxBy, 3)) fail('a drag from a node in box select did not move the node');
  if (!(await page.isDisabled('[data-role="bulk"]'))) fail('a drag from a node in box select picked nodes with a box');
  await page.uncheck('[data-role="box-select"]');
  await waitForRender(page);

  const far = await pick(chosen);
  if (!far) return fail('no node of the graph is free to drop beyond the edge');
  chosen.push(far.index);
  const area = await page.locator('#graph').boundingBox();
  const room = page.viewportSize();
  const out = room.width - (area.x + area.width) > 100 ? { x: area.x + area.width + 80, y: area.y + area.height / 2 } : { x: area.x + area.width / 2, y: area.y + area.height + 80 };
  if (out.x > room.width || out.y > room.height) fail('the graph area has no room beside it to drop a node beyond its edge');
  await mouseDrag(far, { x: out.x - far.x, y: out.y - far.y });
  const onScreen = async () => new Map(await Promise.all([...(await places()).keys()].filter((index) => index >= 0).map(async (index) => [index, await screenOf(index)])));
  const edge = await onScreen();
  const renderer = await pick(chosen);
  if (!renderer) return fail('no node of the graph is free to click for a render');
  await page.mouse.click(renderer.x, renderer.y);
  await waitForRender(page);
  const afterRender = await onScreen();
  const moved = [...edge].filter(([index, at]) => index !== far.index && afterRender.get(index) && !near(afterRender.get(index), at, 1));
  if ((await page.locator('#graph').boundingBox()).width !== area.width) fail('not tested: the graph area changed its size at a click, so the frame moved');
  else if (moved.length > 0) fail(`a render after a node was dropped beyond the edge moved ${moved.length} other nodes on the screen, such as ${moved[0][0]} from ${JSON.stringify(edge.get(moved[0][0]))} to ${JSON.stringify(afterRender.get(moved[0][0]))}`);
  await page.click('[data-role="zoom-fit"]');
  await waitForRender(page);
  const fitted = await screenOf(far.index);
  const areaNow = await page.locator('#graph').boundingBox();
  if (!fitted || fitted.x < areaNow.x || fitted.x > areaNow.x + areaNow.width || fitted.y < areaNow.y || fitted.y > areaNow.y + areaNow.height) fail(`Fit left the node dropped beyond the edge at ${JSON.stringify(fitted)}, outside the graph area`);
  const again = await pick(chosen);
  if (again) await page.mouse.click(again.x, again.y);
  await waitForRender(page);
  const refit = await screenOf(far.index);
  if (!refit || refit.x < areaNow.x || refit.x > areaNow.x + areaNow.width || refit.y < areaNow.y || refit.y > areaNow.y + areaNow.height) fail(`a render after Fit put the node dropped beyond the edge at ${JSON.stringify(refit)}, outside the graph area again`);
  const clickNode = await pick(chosen);
  if (!clickNode) return fail('no node of the graph is free to click');
  const dropped = await places();
  await page.mouse.click(clickNode.x, clickNode.y);
  await waitForRender(page);
  const picked = await selection();
  if (picked === null) fail('a click on a node selected nothing in Edit mode');
  if (!unmoved(dropped, await places())) fail('a click moved a node');
  await page.screenshot({ path: `${shotPrefix}-${name}-graph-dragged.png` });

  const grabbed = chosen[0];
  const where = dropped.get(grabbed);
  const keeps = async (label) => {
    const now = await places();
    for (const index of chosen) {
      if (!now.has(index)) return fail(`${label}: the node ${index} is not drawn`);
      if (!same(dropped.get(index), now.get(index))) fail(`${label}: the node ${index} is at ${JSON.stringify(now.get(index))}, not at ${JSON.stringify(dropped.get(index))}`);
    }
    return now;
  };
  const layouts = await page.evaluate(() => [...document.querySelectorAll('select[data-role="layout"] option')].map((option) => option.value));
  for (const layout of [layouts.find((value) => value !== layouts[0]), layouts[0]]) {
    if (layout === undefined) break;
    const before = await places();
    if (!(await page.locator('select[data-role="layout"]').isVisible())) await page.click('[data-role="menu"]');
    await page.selectOption('select[data-role="layout"]', layout);
    await page.click('[data-role="menu"]');
    await waitForRender(page);
    const now = await keeps(`layout ${layout}`);
    if (now && layout !== layouts[0] && unmoved(before, now)) fail(`the layout ${layout} placed no other node anew, so the move of the other nodes is not tested`);
  }
  const size = page.viewportSize();
  const tall = await page.evaluate(() => document.querySelector('#graph').clientHeight > document.querySelector('#graph').clientWidth);
  await page.setViewportSize(tall ? { width: 1280, height: 480 } : { width: 420, height: 1100 });
  await waitForRender(page);
  const turned = await places();
  await keeps('a resize that turns the flow');
  await page.setViewportSize(size);
  await waitForRender(page);
  if (unmoved(dropped, turned, grabbed)) fail('not tested: the resize turned no flow');
  let hidden = 0;
  for (const type of (await page.locator('[data-role="legend-type"]').evaluateAll((items) => items.map((item) => item.getAttribute('data-node-type')))).slice(0, 8)) {
    await page.click(`[data-role="legend-type"][data-node-type="${type}"]`);
    await waitForRender(page);
    const filtered = await places();
    if (!chosen.every((index) => filtered.has(index))) hidden += 1;
    for (const index of chosen) if (filtered.has(index) && !same(dropped.get(index), filtered.get(index))) fail(`the filter ${type} moved the node ${index}`);
    await page.click(`[data-role="legend-type"][data-node-type="${type}"]`);
    await waitForRender(page);
    await keeps(`after the filter ${type} was cleared`);
  }
  console.log(name, 'graph drag, filters that left a dragged node out:', hidden);
  if (hidden === 0) fail('no filter left a dragged node out, so the return of a node that was not drawn is not checked');

  await page.mouse.click(...Object.values(await screenOf(grabbed)));
  await waitForRender(page);
  if ((await page.locator('[data-role="show-neighbors"]').count()) === 0) fail('a click on the dragged node does not show its neighbors');
  else {
    await page.click('[data-role="show-neighbors"]');
    await waitForRender(page);
    const opened = await places();
    if (opened.has(grabbed) && !same(where, opened.get(grabbed))) fail(`the neighbor graph moved the dragged node to ${JSON.stringify(opened.get(grabbed))}`);
    await page.click('[data-role="graph-back"]');
    await waitForRender(page);
    await keeps('after the neighbor graph and the way back');
  }

  await page.click('[data-role="mode-view"]');
  await waitForRender(page);
  const viewNode = await pick([]);
  if (!viewNode) return fail('no node of the graph is free to drag in View mode');
  const viewBefore = await places();
  const viewSelected = await selection();
  const viewScroll = await scrolled();
  await mouseDrag(viewNode, await towardCenter(viewNode));
  const viewAfter = await places();
  const panned = await screenOf(viewNode.index);
  if (!unmoved(viewBefore, viewAfter) || viewBefore.size !== viewAfter.size) fail('a drag on a node in View mode moved a node in the plane of the nodes');
  if (near(panned, viewNode, 1)) fail('a drag on a node in View mode did not pan the camera as it did');
  if ((await selection()) !== viewSelected) fail('a drag on a node in View mode changed the selection');
  if ((await scrolled()) !== viewScroll) fail('a drag in View mode scrolled the page');
  console.log(name, 'graph drag in View mode:', JSON.stringify({ at: viewNode, panned }));
}

const ROWS_RAN = ['row menu', 'add and delete', 'place', 'add from a heading', 'cascade', 'view mode'];
const ROWS_ON_EMPTY_TABS_RAN = ['emptied Packages', 'empty Licenses', 'empty Other', 'empty Vulnerabilities', 'add button behind a search that hides every row', 'several rows of one relationship', 'the Delete key on several rows', 'empty Relationships', 'one row of a relationship', 'focus after a cancelled Add row'];

function rowTools(page, fail) {
  const counts = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-role="tab"]')].map((tab) => [tab.dataset.tab, Number((tab.querySelector('.tab-count')?.textContent ?? '').replace(/\D/g, ''))])));
  const open = async (tab) => {
    await page.click(`[data-role="tab"][data-tab="${tab}"]`);
    await waitForRender(page);
  };
  const menuOf = async (row) => {
    await row.click({ button: 'right' });
    await page.waitForSelector('[data-role="row-menu"]');
  };
  const rowItems = () => page.locator('[data-role="row-menu"] button').evaluateAll((buttons) => buttons.map((button) => ({ role: button.dataset.role, icon: button.querySelector('svg.icon') !== null, label: button.textContent })));
  const newRow = () => page.locator('.tabulator-row', { hasText: 'New software_Package' });
  const inspected = () => page.evaluate(() => document.querySelector('#details-panel textarea[data-key="name"]')?.value ?? null);
  const editVersion = async (version) => {
    const cell = newRow().locator('.tabulator-cell[tabulator-field="c-version"]');
    await cell.dblclick();
    await waitForRender(page);
    const editor = page.locator('input[data-role="cell-editor"]');
    if ((await editor.count()) !== 1) return fail('a double click on the version of the new row opened no editor');
    await editor.fill(version);
    await page.keyboard.press('Enter');
    await waitForRender(page);
    const stored = await page.evaluate(() => document.querySelector('#details-panel [data-key="software_packageVersion"]')?.value);
    if (stored !== version) fail(`the version typed in the new row is "${stored}" in the details panel, not "${version}"`);
  };
  const focusedRow = () => page.evaluate(() => document.activeElement?.classList.contains('tabulator-row') === true);
  return { counts, open, menuOf, rowItems, newRow, inspected, editVersion, focusedRow };
}

async function tableRows(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] tableRows: ${message}`);
  if ((await page.locator('[data-role="mode-edit"]').count()) === 0) return;
  const errors = problems.length;
  const ran = [];
  const { counts, open, menuOf, rowItems, newRow, inspected, editVersion } = rowTools(page, fail);

  await reloadPage(page);
  await page.click('[data-role="mode-edit"]');
  await waitForRender(page);
  await open('packages');
  const start = await counts();
  const first = page.locator('.tabulator-row').first();
  await menuOf(first);
  const items = await rowItems();
  console.log(name, 'tableRows, the row menu:', JSON.stringify(items));
  const add = items.find((item) => item.role === 'menu-add-row');
  const remove = items.find((item) => item.role === 'menu-delete-row');
  if (!add?.icon || add.label !== 'Add row') fail(`the Add row item is ${JSON.stringify(add)}`);
  if (!remove?.icon || remove.label !== 'Delete row') fail(`the Delete row item is ${JSON.stringify(remove)}`);
  await page.screenshot({ path: `${shotPrefix}-${name}-row-menu-edit.png` });
  ran.push('row menu');
  await page.click('[data-role="menu-add-row"]');
  await waitForRender(page);
  const added = await counts();
  if (added.packages !== start.packages + 1) fail(`Add row left ${added.packages} packages, not ${start.packages + 1}`);
  if ((await newRow().count()) !== 1 || (await inspected()) !== 'New software_Package') fail('the new package is not shown as a row and selected');
  if (!(await newRow().evaluate((row) => row === document.activeElement))) fail('the focus is not on the row that Add row made');
  await editVersion('9.9');
  await page.screenshot({ path: `${shotPrefix}-${name}-row-added.png` });
  await menuOf(newRow());
  await page.click('[data-role="menu-delete-row"]');
  await waitForRender(page);
  const pending = await answer(page, 'cancel');
  if (pending !== null) fail(`deleting a package that nothing names asked "${pending}"`);
  if ((await counts()).packages !== start.packages) fail('Delete row of the new package left it in the table');
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  if ((await counts()).packages !== start.packages + 1 || (await inspected()) !== 'New software_Package') fail('Undo did not bring the deleted row back');
  await page.click('[data-role="undo"]');
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  if (JSON.stringify(await counts()) !== JSON.stringify(start)) fail(`Undo left ${JSON.stringify(await counts())}, not ${JSON.stringify(start)}`);
  ran.push('add and delete');

  await open('files');
  const place = () => page.locator('.tabulator-tableholder').evaluate((box) => ({ top: box.scrollTop, end: box.scrollHeight - box.clientHeight }));
  await page.locator('.tabulator-tableholder').evaluate((box) => { box.scrollTop = box.scrollHeight; });
  await waitForRender(page);
  await menuOf(page.locator('.tabulator-row').last());
  await page.click('[data-role="menu-delete-row"]');
  await waitForRender(page);
  const confirm = page.locator('dialog[open] :is([data-role="cascade-all"], button.primary)');
  if (await confirm.count()) await confirm.first().click();
  await waitForRender(page);
  const shorter = await place();
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  const back = await place();
  console.log(name, 'tableRows, the place after Undo of a deleted last row:', JSON.stringify({ shorter, back }));
  if (shorter.top === 0) fail('not tested: the Files tab does not scroll');
  else if (shorter.top < shorter.end - 1) fail(`deleting the last row left the table at ${shorter.top}, above its end at ${shorter.end}`);
  else if (back.top !== shorter.top) fail(`Undo of a deleted last row moved the table from ${shorter.top} to ${back.top}`);
  const isCellSeen = await page.evaluate(() => {
    const cell = document.getElementById('grid-active-cell')?.getBoundingClientRect(), box = document.querySelector('.tabulator-tableholder').getBoundingClientRect();
    return cell !== undefined && cell.bottom > box.top && cell.top < box.bottom;
  });
  if (!isCellSeen) fail('Undo of a deleted last row left the active cell out of view');
  await page.focus('.tabulator-tableholder');
  await page.keyboard.press('Shift+F10');
  await waitForRender(page);
  if ((await page.locator('[data-role="menu-delete-row"]').count()) !== 1) fail('Shift+F10 on the grid opened no row menu');
  await page.locator('.tabulator-tableholder').evaluate((box) => { box.scrollTop = 0; });
  await waitForRender(page);
  await page.keyboard.press('Escape');
  await waitForRender(page);
  if (!(await page.locator('.tabulator-tableholder').evaluate((box) => box === document.activeElement))) fail('a closed row menu did not give the focus back to the grid');
  if ((await place()).top !== 0) fail('the focus that came back from a closed menu moved the table');
  await page.keyboard.press('Tab');
  await waitForRender(page);
  await page.keyboard.press('Shift+Tab');
  await waitForRender(page);
  if ((await place()).top === 0) fail('the Tab key into the grid left the active cell out of view');
  if (JSON.stringify(await counts()) !== JSON.stringify(start)) fail('Undo left the last file deleted');
  ran.push('place');

  await open('packages');
  const heading = page.locator('.tabulator-col[tabulator-field="c-name"]');
  await heading.click({ button: 'right' });
  await page.screenshot({ path: `${shotPrefix}-${name}-heading-menu-edit.png` });
  await page.click('[data-role="column-menu-add-row"]');
  await waitForRender(page);
  if ((await counts()).packages !== start.packages + 1 || (await inspected()) !== 'New software_Package') fail('Add row of the menu of a heading made no selected package');
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  if (JSON.stringify(await counts()) !== JSON.stringify(start)) fail('Undo left the row that the menu of a heading added');
  ran.push('add from a heading');

  await open('other');
  const others = (await counts()).other;
  const target = page.locator('.tabulator-row').first();
  const label = (await target.innerText()).replace(/\s+/g, ' ').slice(0, 40);
  await menuOf(target);
  await page.click('[data-role="menu-delete-row"]');
  await waitForRender(page);
  const cascade = page.locator('dialog[data-role="cascade-dialog"][open]');
  if ((await cascade.count()) !== 1) fail(`Delete row of "${label}" opened no cascade dialog`);
  else {
    await page.screenshot({ path: `${shotPrefix}-${name}-row-cascade.png` });
    await page.click('[data-role="cascade-cancel"]');
    await waitForRender(page);
    if ((await counts()).other !== others) fail('the Cancel of the cascade dialog still deleted the row');
    await menuOf(target);
    await page.click('[data-role="menu-delete-row"]');
    await page.click('[data-role="cascade-all"]');
    await waitForRender(page);
    const total = await counts();
    if (total.other >= others && total.packages >= start.packages && total.relationships >= start.relationships) fail('Delete them too deleted nothing');
    await page.click('[data-role="undo"]');
    await waitForRender(page);
    if (JSON.stringify(await counts()) !== JSON.stringify(start)) fail(`one Undo of the cascade delete left ${JSON.stringify(await counts())}, not ${JSON.stringify(start)}`);
    ran.push('cascade');
  }

  await page.click('[data-role="mode-view"]');
  await waitForRender(page);
  await open('packages');
  await menuOf(page.locator('.tabulator-row').first());
  const view = (await rowItems()).map((item) => item.role);
  if (view.includes('menu-add-row') || view.includes('menu-delete-row')) fail(`the row menu of View mode offers ${JSON.stringify(view)}`);
  await page.keyboard.press('Escape');
  ran.push('view mode');
  if (JSON.stringify(ran) !== JSON.stringify(ROWS_RAN)) fail(`ran ${JSON.stringify(ran)}, not ${JSON.stringify(ROWS_RAN)}`);
  console.log(name, 'tableRows ran:', JSON.stringify(ran));
  if (problems.length !== errors) await page.screenshot({ path: `${shotPrefix}-${name}-table-rows-failed.png` });
}

async function rowsOnEmptyTabs(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] rowsOnEmptyTabs: ${message}`);
  if ((await page.locator('[data-role="mode-edit"]').count()) === 0) return;
  const errors = problems.length;
  const ran = [];
  const { counts, open, menuOf, rowItems, newRow, editVersion, focusedRow } = rowTools(page, fail);
  const pkg = (id) => ({ type: 'software_Package', spdxId: `urn:rows:${id}`, name: id });
  const start = async (stem, elements) => {
    const source = `${shotPrefix}-${stem}.json`;
    const html = `${shotPrefix}-${stem}.html`;
    const graph = [{ type: 'SpdxDocument', spdxId: 'urn:rows:doc', name: stem }, ...elements];
    writeFileSync(source, JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
    execFileSync(process.execPath, [COMMAND, source, '--lang', 'en', '-o', html], { stdio: 'inherit' });
    await page.goto(pathToFileURL(html).href);
    await waitForRender(page);
    await page.click('[data-role="mode-edit"]');
    await waitForRender(page);
  };
  const button = page.locator('[data-role="table-add"]');
  const rows = page.locator('.tabulator-row');
  const dialogs = page.locator('dialog[open]');

  await start('rows-one', [pkg('only')]);
  const one = await counts();
  for (const tab of ['licenses', 'other', 'relationships']) if (one[tab] !== 0) fail(`the page of one package has ${one[tab]} in ${tab}`);
  await open('packages');
  await menuOf(rows.first());
  await page.click('[data-role="menu-delete-row"]');
  await waitForRender(page);
  const onlyAsked = await answer(page, 'cancel');
  if (onlyAsked !== null) fail(`deleting the only package, which nothing names, asked "${onlyAsked}"`);
  if ((await counts()).packages !== 0) fail('the only package could not be deleted to empty the tab');
  else if ((await button.count()) !== 1) fail('the empty Packages tab offers no add button');
  else {
    await page.screenshot({ path: `${shotPrefix}-${name}-empty-tab.png` });
    await button.click();
    await waitForRender(page);
    if ((await counts()).packages !== 1 || (await newRow().count()) !== 1) fail('the add button of the empty tab made no row');
    if ((await button.count()) !== 1) fail('the add button left with the first row');
    await editVersion('1.2.3');
    ran.push('emptied Packages');
  }

  await open('licenses');
  await button.click();
  await waitForRender(page);
  if ((await dialogs.count()) !== 1 || (await dialogs.locator('input').first().inputValue()) !== 'simplelicensing_LicenseExpression') fail('the add button of the empty Licenses tab did not open the dialog on its license type');
  await page.screenshot({ path: `${shotPrefix}-${name}-empty-dialog.png` });
  await page.keyboard.press('Escape');
  await waitForRender(page);
  if ((await dialogs.count()) !== 0 || (await button.count()) !== 1) fail('Escape left the dialog open or took the add button of the empty Licenses tab away');
  else if (!(await button.evaluate((add) => add === document.activeElement))) fail('Escape did not give the focus back to the add button');
  await button.click();
  await dialogs.locator('input').nth(1).fill('Apache-2.0');
  await page.click('[data-role="create-element"]');
  await waitForRender(page);
  if ((await counts()).licenses !== 1 || (await rows.count()) !== 1 || (await page.locator('.tabulator-row[aria-selected="true"]').count()) !== 1) fail('the dialog of the empty Licenses tab did not make one selected row');
  if (!(await focusedRow())) fail('the focus is not on the license that the dialog made');
  ran.push('empty Licenses');

  await open('other');
  await button.click();
  await waitForRender(page);
  if ((await dialogs.count()) !== 1 || (await dialogs.locator('input').first().inputValue()) !== '') fail('the add button of the empty Other tab did not open the dialog on no type');
  await page.keyboard.press('Escape');
  await waitForRender(page);
  if ((await counts()).other !== 0) fail('Escape in the dialog of the empty Other tab made an element');
  ran.push('empty Other');

  await open('vulnerabilities');
  await button.click();
  await waitForRender(page);
  if ((await dialogs.count()) !== 1 || (await dialogs.locator('input').first().inputValue()) !== 'security_Vulnerability') fail('the add button of the empty Vulnerabilities tab did not open the dialog on security_Vulnerability');
  else {
    await dialogs.locator('input').nth(1).fill('CVE-2026-0001');
    await page.click('[data-role="create-element"]');
    await waitForRender(page);
    if ((await counts()).vulnerabilities !== 1 || (await page.locator('.tabulator-row[aria-selected="true"]', { hasText: 'CVE-2026-0001' }).count()) !== 1) fail('the dialog of the empty Vulnerabilities tab did not make one selected row');
    await page.click('[data-role="undo"]');
    await waitForRender(page);
    if ((await counts()).vulnerabilities !== 0) fail(`Undo left ${(await counts()).vulnerabilities} rows in Vulnerabilities, not 0`);
  }
  ran.push('empty Vulnerabilities');

  await start('rows-fan', [pkg('a'), pkg('b'), pkg('c'), { type: 'Relationship', spdxId: 'urn:rows:r', from: 'urn:rows:a', relationshipType: 'contains', to: ['urn:rows:b', 'urn:rows:c'] }]);
  await page.fill('[data-role="table-search"]', 'zzzz');
  await waitForRender(page);
  if ((await rows.count()) !== 0 || (await button.count()) !== 1) fail('a search that hides every package took the add button away');
  await page.fill('[data-role="table-search"]', '');
  await waitForRender(page);
  ran.push('add button behind a search that hides every row');
  await open('relationships');
  if ((await counts()).relationships !== 2) fail(`one relationship to two elements is ${(await counts()).relationships} rows, not 2`);
  await menuOf(rows.first());
  const several = (await rowItems()).find((item) => item.role === 'menu-delete-row');
  if (several?.label !== 'Delete all 2 rows') fail(`the Delete item of a relationship in 2 rows reads "${several?.label}"`);
  await page.click('[data-role="menu-delete-row"]');
  await waitForRender(page);
  const rowsAsked = await answer(page, 'cancel');
  if (rowsAsked !== 'These 2 rows are one element. Deleting it deletes all 2 rows.') fail(`Delete row of 2 rows asked ${JSON.stringify(rowsAsked)}`);
  if ((await counts()).relationships !== 2) fail('refusing the question still deleted rows');
  await menuOf(rows.first());
  await page.click('[data-role="menu-delete-row"]');
  await waitForRender(page);
  if ((await answer(page, 'yes')) === null) fail('Delete row of 2 rows asked nothing the second time');
  if ((await counts()).relationships !== 0) fail('accepting the question left rows of the relationship');
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  if ((await counts()).relationships !== 2) fail('one Undo did not bring back both rows');
  ran.push('several rows of one relationship');

  const asking = page.locator('dialog[data-role="confirm-dialog"][open]');
  await rows.first().focus();
  await page.keyboard.press('Enter');
  await waitForRender(page);
  await page.keyboard.press('Delete');
  await waitForRender(page);
  if ((await asking.count()) === 0 || (await asking.locator('h2').innerText()) !== 'Delete all 2 rows') fail('the Delete key on a relationship in 2 rows did not ask "Delete all 2 rows"');
  else if (!(await asking.locator('[data-role="confirm-cancel"]').evaluate((cancel) => cancel === document.activeElement))) fail('the question of the Delete key does not start on Cancel');
  await page.keyboard.press('Enter');
  await waitForRender(page);
  if ((await asking.count()) !== 0 || (await counts()).relationships !== 2) fail('Enter on Cancel of the Delete key left the question open or deleted rows');
  if (!(await focusedRow())) fail('the focus did not return to the row after the question of the Delete key was cancelled');
  await page.keyboard.press('Delete');
  await waitForRender(page);
  if ((await answer(page, 'yes')) === null) fail('the Delete key on a relationship in 2 rows asked nothing the second time');
  if ((await counts()).relationships !== 0) fail('accepting the question of the Delete key left rows of the relationship');
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  if ((await counts()).relationships !== 2) fail('one Undo after the Delete key did not bring back both rows');
  ran.push('the Delete key on several rows');

  await menuOf(rows.first());
  await page.click('[data-role="menu-delete-row"]');
  await waitForRender(page);
  if ((await answer(page, 'yes')) === null) fail('Delete row of 2 rows, to empty the Relationships tab, asked nothing');
  await button.click();
  await waitForRender(page);
  if ((await page.locator('dialog[data-role="relationship-dialog"][open]').count()) !== 1) fail('the add button of the empty Relationships tab did not open the relationship dialog');
  else {
    await page.selectOption('select[data-role="relationship-from"]', 'urn:rows:a');
    await page.selectOption('select[data-role="relationship-to"]', 'urn:rows:b');
    await page.click('[data-role="create-relationship"]');
    await waitForRender(page);
    if ((await counts()).relationships !== 1 || (await page.locator('.tabulator-row[aria-selected="true"]').count()) !== 1 || (await button.count()) !== 1) fail('the dialog of the empty Relationships tab did not make one selected row, or the add button left');
    ran.push('empty Relationships');
  }

  await menuOf(rows.first());
  const single = (await rowItems()).find((item) => item.role === 'menu-delete-row');
  if (single?.label !== 'Delete row') fail(`the Delete item of a relationship in one row reads "${single?.label}"`);
  await page.click('[data-role="menu-delete-row"]');
  await waitForRender(page);
  if ((await answer(page, 'cancel')) !== null || (await counts()).relationships !== 0) fail('Delete row of a relationship in one row asked, or left the row');
  await page.click('[data-role="undo"]');
  await waitForRender(page);
  if ((await counts()).relationships !== 1) fail('Undo did not bring back the row');
  ran.push('one row of a relationship');

  const row = rows.first();
  await row.focus();
  await page.keyboard.press('Shift+F10');
  await page.locator('[data-role="menu-add-row"]').focus();
  await page.keyboard.press('Enter');
  await waitForRender(page);
  if ((await dialogs.count()) !== 1) fail('Add row from the keyboard opened no dialog');
  await page.keyboard.press('Escape');
  await waitForRender(page);
  if (!(await row.evaluate((element) => element === document.activeElement))) fail('the focus did not return to the row after the dialog of Add row was cancelled');
  ran.push('focus after a cancelled Add row');
  if (JSON.stringify(ran) !== JSON.stringify(ROWS_ON_EMPTY_TABS_RAN)) fail(`ran ${JSON.stringify(ran)}, not ${JSON.stringify(ROWS_ON_EMPTY_TABS_RAN)}`);
  console.log(name, 'rowsOnEmptyTabs ran:', JSON.stringify(ran));
  if (problems.length !== errors) await page.screenshot({ path: `${shotPrefix}-${name}-rows-on-empty-tabs-failed.png` });
}

function largestBlankStripOfRoundTrip(page, step) {
  return page.evaluate(async (step) => {
    const holder = document.querySelector('.tabulator-tableholder');
    const frame = () => new Promise(requestAnimationFrame);
    const gap = () => {
      const rows = holder.querySelectorAll('.tabulator-row');
      const last = rows[rows.length - 1];
      return last ? Math.max(rows[0].offsetTop - holder.scrollTop, holder.scrollTop + holder.clientHeight - last.offsetTop - last.offsetHeight) : holder.clientHeight;
    };
    holder.scrollLeft = 200;
    const left = holder.scrollLeft;
    let worst = gap();
    let moves = 0;
    for (const by of [step, -step]) {
      for (let was = -1; holder.scrollTop !== was && moves < 1000; moves += 1) {
        was = holder.scrollTop;
        holder.scrollTop += by;
        await frame();
        await frame();
        worst = Math.max(worst, gap());
      }
    }
    return { moves, worst, top: holder.scrollTop, left, leftAfter: holder.scrollLeft };
  }, step);
}

async function largeDetails(page, fail) {
  const shown = () => page.evaluate(() => ({
    type: document.querySelector('[data-role="details-type"]')?.textContent ?? '',
    name: document.querySelector('#details-panel textarea[data-key="name"]')?.value ?? '',
    relations: [...document.querySelectorAll('[data-role="details-relationships"] li')].map((line) => line.textContent),
    marked: [...document.querySelectorAll('.tabulator-row[aria-selected="true"]')].map((row) => row.dataset.key),
  }));
  const showing = (name) => page.waitForFunction((wanted) => document.querySelector('#details-panel textarea[data-key="name"]')?.value === wanted, name, { timeout: 10_000 }).then(() => true, () => false);
  const nameOf = (row) => page.locator('.tabulator-row').nth(row).locator('.tabulator-cell[tabulator-field="c-name"]').textContent();
  const keyOf = (row) => page.locator('.tabulator-row').nth(row).getAttribute('data-key');
  const [clicked, first, last] = [await nameOf(0), await nameOf(1), await nameOf(2)];
  await page.locator('.tabulator-row').nth(0).locator('.tabulator-cell[tabulator-field="c-name"]').click(PADDING_CORNER);
  if (!(await showing(clicked))) fail(`a click on the row of ${clicked} does not show its details`);
  const file = await shown();
  if (file.type !== 'software_File' || !file.relations.includes('← contains 1') || file.marked.join() !== await keyOf(0)) fail(`a click on the row of ${clicked} shows ${JSON.stringify(file)}`);
  await page.click('[data-role="details-go-to"]');
  await page.waitForFunction(() => document.querySelector('[data-role="details-type"]')?.textContent === 'software_Package', null, { timeout: 10_000 }).catch(() => {});
  // The row is marked after the details are drawn.
  await waitForRender(page);
  const relative = await shown();
  if (relative.type !== 'software_Package' || relative.marked.length !== 1) fail(`the referencing element of ${clicked} shows ${JSON.stringify(relative)}`);
  if (await page.evaluate(() => document.activeElement === document.body)) fail('the focus is lost after going to a related element');
  await page.goBack();
  await waitForRender(page);
  await page.evaluate(() => {
    for (const at of [1, 2]) document.querySelectorAll('.tabulator-row')[at].querySelector('[tabulator-field="c-name"]').click();
  });
  if (!(await showing(last))) fail(`two quick clicks do not end on the details of ${last}`);
  await waitForRender(page);
  const quick = await shown();
  if (quick.name !== last || quick.marked.join() !== await keyOf(2)) fail(`two quick clicks, on ${first} and on ${last}, show ${JSON.stringify(quick)}`);
  return { file, relative, quick };
}

async function turnDuringLayout(page, name) {
  await reloadPage(page);
  await page.click('[data-role="graph-view"]');
  await waitForRender(page);
  const size = page.viewportSize();
  await page.click('[data-role="graph-full"]');
  await waitForRender(page);
  // The click must not wait for the layout, which it starts.
  await page.evaluate(() => { setTimeout(() => document.querySelector('[data-role="graph-simplified"]').click()); });
  await page.setViewportSize({ width: 700, height: 1100 });
  await waitForRender(page);
  const { stages, labels } = await page.evaluate(() => ({ stages: document.querySelectorAll('.graph-stage').length, labels: document.querySelector('#graph').labelBoxes?.().length ?? 0 }));
  if (stages !== 1 || labels === 0) problems.push(`[${name}] a turn of the screen during the layout leaves ${stages} graphs with ${labels} labels`);
  await page.setViewportSize(size);
}

async function largeGraph(page, fail) {
  await page.click('[data-role="graph-view"]');
  await waitForRender(page);
  const facts = () => page.evaluate(() => ({ counts: document.querySelector('[data-role="counts"]').textContent, isSimplified: document.querySelector('[data-role="graph-simplified"]').getAttribute('aria-pressed') }));
  const before = await facts();
  await page.click('[data-role="graph-full"]');
  await page.click('[data-role="graph-cancel"]', { timeout: 10_000 });
  await waitForRender(page);
  const after = await facts();
  if (JSON.stringify(after) !== JSON.stringify(before)) fail(`Cancel does not go back to the graph before: ${JSON.stringify({ before, after })}`);
  await page.click('[data-role="graph-full"]');
  await page.locator('[data-role="graph-cancel"]').waitFor({ timeout: 10_000 });
  await page.click('[data-role="table-view"]');
  if ((await page.locator('.tabulator-row').count()) === 0 || (await page.locator('[data-role="graph-cancel"]').isVisible())) fail('the table does not open while the graph is drawn');
  await waitForRender(page);
}

// A search, a sort and a filter of the Files tab of the large document.
async function largeQuestions(page, fail) {
  const names = () => page.locator('.tabulator-row .tabulator-cell[tabulator-field="c-name"]').allTextContents();
  const count = async () => Number((await page.textContent('[data-role="table-shown"]')).replace(/,(?=\d{3})/g, '').match(/\d+/)[0]);
  const all = await count(), before = await names(), needle = before[0];
  await page.fill('[data-role="table-search"]', needle);
  await page.keyboard.press('Enter');
  await waitForRender(page);
  const found = await names();
  if (found.length < 1 || found.some((text) => !text.includes(needle)) || (await count()) >= all) fail(`the search for "${needle}" shows ${JSON.stringify(found.slice(0, 3))}`);
  await page.keyboard.press('Escape');
  await waitForRender(page);
  if ((await count()) !== all) fail('the cleared search did not bring every row back');
  const title = page.locator('.tabulator-col[tabulator-field="c-name"] .column-title');
  await title.click();
  await waitForRender(page);
  const ascending = await names();
  await title.click();
  await waitForRender(page);
  const descending = await names(), order = new Intl.Collator('en', { sensitivity: 'base', numeric: true }).compare;
  if (ascending.length < 2 || ascending.some((text, at) => at > 0 && order(ascending[at - 1], text) > 0) || order(ascending[0], descending[0]) >= 0) fail(`a sort by name shows ${JSON.stringify([ascending.slice(0, 3), descending.slice(0, 3)])}`);
  await page.click('[data-role="column-filter"][data-filter-column="name"]');
  await page.locator('[data-role="filter-contains"]').fill(needle);
  await page.click('[data-role="filter-apply"]');
  await waitForRender(page);
  const filtered = await names();
  if (filtered.length < 1 || filtered.some((text) => !text.includes(needle)) || (await count()) >= all) fail(`the filter "${needle}" shows ${JSON.stringify(filtered.slice(0, 3))}`);
}

async function largeView(page, name, shotPrefix) {
  const fail = (message) => problems.push(`[${name}] largeView: ${message}`);
  const source = `${shotPrefix}-large.json`;
  const html = `${shotPrefix}-large.html`;
  execFileSync(process.execPath, [fileURLToPath(new URL('./gen-large-fixture.mjs', import.meta.url)), source], { stdio: 'inherit' });
  execFileSync(process.execPath, [COMMAND, source, '--lang', 'en', '-o', html], { stdio: 'inherit' });
  await page.goto(pathToFileURL(html).href);
  await waitForRender(page);
  const firstRow = () => page.evaluate(() => document.querySelector('.tabulator-row')?.dataset.key ?? null);
  const rowsOfPage = (number, not) => page.waitForFunction(([wanted, old]) => {
    const key = document.querySelector('.tabulator-row')?.dataset.key;
    return document.querySelector('[data-role="page-number"]')?.value === wanted && key !== undefined && key !== old;
  }, [number, not], { timeout: 10_000 }).then(() => true, () => false);
  await page.addStyleTag({ content: '.tabulator-row[data-key$="3"] .tabulator-cell { padding-bottom: 90px; }' });
  await page.click('[data-role="tab"][data-tab="files"]');
  if (!(await rowsOfPage('1', null))) return fail('the Files tab shows no row of page 1');
  const trip = await largestBlankStripOfRoundTrip(page, 700);
  await page.evaluate(() => { document.querySelector('.tabulator-tableholder').scrollLeft = 0; });
  if (trip.top !== 0 || trip.moves < 50) fail(`the round trip through the rows did not run: ${JSON.stringify(trip)}`);
  if (trip.left === 0 || trip.leftAfter !== trip.left) fail(`the round trip moved the table sideways: ${JSON.stringify(trip)}`);
  if (trip.worst > 1) fail(`rows of unequal height left ${trip.worst}px of the table blank on the way down and back up`);
  const first = await firstRow();
  await page.click('[data-role="page-next"]');
  if (!(await rowsOfPage('2', first))) fail('the next page button did not show other rows as page 2');

  const cell = page.locator('.tabulator-row').first().locator('.tabulator-cell[tabulator-field="c-id"]');
  const wanted = await cell.textContent();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  try {
    await primeClipboard(page, 'smoke-large');
    await cell.click({ button: 'right' });
    await waitForRender(page);
    await copyByMenu(page, fail, 'menu-copy-cell', 'Cell copied.');
    const copied = await clipboardParts(page);
    if (!wanted || copied['text/plain'] !== wanted) fail(`the menu copy of one cell wrote ${JSON.stringify(copied)}, not the text "${wanted}"`);
  } finally {
    await page.context().clearPermissions();
  }

  const details = await largeDetails(page, fail);
  await largeQuestions(page, fail);
  await largeGraph(page, fail);
  console.log(name, 'largeView:', JSON.stringify({ trip, first, second: await firstRow(), wanted, details }));
}

const problems = [];
// On exit, so that a step that throws still reports what the steps before it found.
process.on('exit', () => {
  if (problems.length === 0) return;
  console.error('SMOKE FAIL');
  for (const p of problems) console.error(' -', p);
  process.exitCode = 1;
});
const browser = await chromium.launch();
for (const view of [
  { name: 'desktop', width: 1280, height: Number(process.env.SMOKE_HEIGHT ?? 800) },
  { name: 'iphone', width: 390, height: 844, isMobile: true },
].filter(({ name }) => (process.env.SMOKE_VIEW ?? name) === name)) {
  const page = await browser.newPage({ viewport: { width: view.width, height: view.height }, isMobile: view.isMobile === true, hasTouch: view.isMobile === true });
  page.setDefaultTimeout(DEADLINE);
  await page.addInitScript(trackPending);
  if (mode === 'keyboard') await page.addInitScript(fakeSavePicker);
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`[${view.name}] console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`[${view.name}] pageerror: ${err.message}`));
  // The page opens one browser dialog, the leave warning of an edited page; unaccepted, it stops the next goto.
  page.on('dialog', (dialog) => {
    if (dialog.type() !== 'beforeunload') problems.push(`[${view.name}] the page opened a browser ${dialog.type()} dialog: ${dialog.message()}`);
    void dialog.accept();
  });
  await reloadPage(page);
  const laidOut = await page.evaluate(() => window.innerWidth);
  if (laidOut !== view.width) problems.push(`[${view.name}] the page is laid out ${laidOut}px wide in a ${view.width}px viewport`);
  const validation = await page.evaluate(() => ({
    schema: document.querySelectorAll('#validation [data-role="schema-issues"]').length,
    model: document.querySelectorAll('#validation [data-role="model-issues"]').length,
    schemaIssues: document.querySelectorAll('#validation button[data-role="issue"]').length,
    modelIssues: document.querySelectorAll('#validation button[data-role="model-issue"]').length,
  }));
  console.log(view.name, 'validation:', JSON.stringify(validation));
  if (validation.schema !== 1 || validation.model !== 1) problems.push(`[${view.name}] the validation panel does not have one schema list and one model conformance list`);
  if (mode === 'keyboard') {
    await audit(page, view.name, 'first page');
    if (view.name === 'desktop') await keyboard(page, view.name, shotPrefix);
    await page.close();
    continue;
  }
  if (mode === 'diff') {
    await diff(page, view.name, shotPrefix);
    await page.close();
    continue;
  }
  if (mode === 'jump') {
    await goToIssue(page, view.name, shotPrefix);
    await page.close();
    continue;
  }
  if (mode === 'vex') {
    if (!(await packageFindings(page, view.name, shotPrefix))) problems.push(`[${view.name}] the Packages table has no VEX column`);
    await page.click('[data-role="tab"][data-tab="vulnerabilities"]');
    await waitForRender(page);
    // The table draws only the rows that show, and the rows of the document come first.
    await page.fill('[data-role="table-search"]', 'CVE-2026-1001');
    await waitForRender(page);
    if ((await page.locator('.tabulator-cell[tabulator-field="c-vulnerability"]', { hasText: 'CVE-2026-1001' }).count()) === 0) problems.push(`[${view.name}] the Vulnerabilities tab has no row of the OpenVEX file`);
    await page.fill('[data-role="table-search"]', '');
    await page.click('[data-role="tab"][data-tab="licenses"]');
    await waitForRender(page);
    await page.locator('.tabulator-row', { hasText: 'Apache-2.0' }).first().click();
    await waitForRender(page);
    if ((await page.locator('#details-panel [data-role="listed-text"]').count()) === 0) problems.push(`[${view.name}] the details of a license on the SPDX License List do not show its text`);
    await page.close();
    continue;
  }
  if (view.name === 'iphone') await fieldSize(page, view.name, 'on the first page');
  await tablePage(page, view.name, shotPrefix);
  await waitForRender(page);
  const hosts = await page.evaluate(() => {
    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return { legend: pick('.legend-host'), popup: pick('.popup-host') };
  });
  console.log(view.name, 'legend:', JSON.stringify(hosts.legend), 'popup:', JSON.stringify(hosts.popup));
  await page.screenshot({ path: `${shotPrefix}-${view.name}.png` });
  await labels(page, view.name, shotPrefix);
  await palette(page, view.name);
  await graphPopup(page, view.name, shotPrefix);
  if (view.name === 'iphone' && (await page.locator('[data-role="mode-edit"]').count()) > 0) await phonePaste(page, view.name);
  if (view.name === 'desktop' && (await page.locator('[data-role="mode-edit"]').count()) > 0) {
    await reloadPage(page);
    await focusReturn(page, view.name);
  }
  if (mode === '' && view.name === 'desktop') {
    await language(page, view.name);
    await graphGestures(page, view.name);
  }
  if (mode === 'interact' && view.name === 'desktop') {
    await reloadPage(page);
    await interactions(page, view.name);
    await page.screenshot({ path: `${shotPrefix}-${view.name}-edited.png` });
  }
  if ((await page.locator('[data-role="mode-edit"]').count()) > 0) await graphDrag(page, view.name, shotPrefix);
  if (mode === '') await packageTree(page, view.name, shotPrefix);
  if (mode === '' && (await page.locator('[data-role="mode-edit"]').count()) > 0) await judgment(page, view.name, shotPrefix);
  if (mode === '' && view.name === 'desktop') await turnDuringLayout(page, view.name);
  if (view.name === 'desktop') await goToRelated(page, view.name);
  if (view.name === 'desktop') await labelPriority(page, view.name);
  if (view.name === 'desktop') await backForward(page, view.name, shotPrefix);
  if (view.name === 'desktop') await tableRows(page, view.name, shotPrefix);
  if (view.name === 'desktop') await rowsOnEmptyTabs(page, view.name, shotPrefix);
  if (view.name === 'desktop' && mode === '') await largeView(page, view.name, shotPrefix);
  await page.close();
}
await browser.close();
if (problems.length === 0) console.log('SMOKE OK');
