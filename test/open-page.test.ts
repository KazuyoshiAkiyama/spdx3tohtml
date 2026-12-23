import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { openDocument } from '../src/app/open.ts';
import { mountLarge } from '../src/app/large.ts';
import { panelView } from '../src/app/table-page.ts';
import { ROOT_ID } from '../src/html/documents.ts';
import { savedPage } from '../src/html/page.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { documentPanel, tabCounts } from '../src/model/tables.ts';
import { TAB_IDS } from '../src/model/tabs.ts';
import { partPool, PartsError, takePartsFromDocument, type PartPool } from '../src/parts/index.ts';
import { fixture, repoPath } from './fixture.ts';
import { FunctionWorker } from './support/function-worker.ts';
import { freshPage } from './support/graph-page.ts';

const RICH = parseDocument(fixture('rich-sample.spdx.json'));
const workerSource = readFileSync(repoPath('dist', 'part-worker.js'), 'utf8');
let pool: PartPool;
let html = '';

before(async () => {
  Object.assign(globalThis, { Worker: FunctionWorker });
  pool = partPool(workerSource, 2);
  html = (await savedPage({ title: 't', css: '', js: '', notices: '' }, RICH)).join('');
});
after(() => {
  Reflect.deleteProperty(globalThis, 'Worker');
});

const partsOf = (page: string) => takePartsFromDocument(parseHTML(page).document, 'main', ROOT_ID.main);

describe('a page that opens its parts in workers', () => {
  it('reads the elements that the page holds, and counts the rows of each tab as the table does', async () => {
    const opened = await openDocument(partsOf(html), pool, true, () => {});
    assert.ok(opened.legacy);
    assert.deepEqual(graphOf(opened.legacy), graphOf(RICH));
    const counts = tabCounts(RICH, null);
    const { root } = freshPage();
    await mountLarge(root, await openDocument(partsOf(html), pool, false, () => {}), 'en');
    const shown = Object.fromEntries([...root.querySelectorAll('[role="tab"]')].map((tab) => [tab.getAttribute('data-tab'), tab.querySelector('.tab-count')?.textContent ?? null]));
    assert.deepEqual(shown, Object.fromEntries(TAB_IDS.map((id) => [id, id === 'vulnerabilities' ? null : String(counts[id])])));
    const panel = root.querySelector('[data-role="document-panel"]')?.textContent;
    assert.equal(panel, panelView(root.ownerDocument, 'en', documentPanel(RICH), null, () => {}).textContent);
    root.querySelector<HTMLButtonElement>('[data-tab="files"]')?.click();
    assert.match(root.textContent ?? '', /not available yet for a document of this size/);
  });

  it('refuses a damaged part that a worker reads', async () => {
    const damaged = html.replace(/(class="jsonld-part"[^>]*>)H4sI/, '$1H4sX');
    assert.notEqual(damaged, html);
    await assert.rejects(openDocument(partsOf(damaged), pool, false, () => {}), (error) => error instanceof PartsError && /not valid gzip\+base64|damaged/.test(error.message));
  });
});
