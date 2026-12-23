import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { openDocument, readLegacy } from '../src/app/open.ts';
import { mountLarge } from '../src/app/large.ts';
import { panelView } from '../src/app/table-page.ts';
import { ROOT_ID } from '../src/html/documents.ts';
import { savedPage, spdxWriter } from '../src/html/page.ts';
import { graphOf, parseDocument, withGraph, type SpdxDocument } from '../src/model/document.ts';
import { documentPanel, tabCounts } from '../src/model/tables.ts';
import { TAB_IDS } from '../src/model/tabs.ts';
import { gzipBase64Pack, partPool, PartsError, takePartsFromDocument, type PartPool } from '../src/parts/index.ts';
import { fixture, repoPath } from './fixture.ts';
import { InProcessBlobWorker } from './support/in-process-blob-worker.ts';
import { freshPage } from './support/graph-page.ts';

const RICH = parseDocument(fixture('rich-sample.spdx.json'));
const workerSource = readFileSync(repoPath('dist', 'part-worker.js'), 'utf8');
const CACHE = 85_000_000;
let pool: PartPool;
let html = '';

before(async () => {
  Object.assign(globalThis, { Worker: InProcessBlobWorker });
  pool = partPool(workerSource, 2);
  html = (await savedPage({ title: 't', css: '', js: '', notices: '' }, RICH)).join('');
});
after(() => {
  pool.close();
  Reflect.deleteProperty(globalThis, 'Worker');
});

const partsOf = (page: string) => takePartsFromDocument(parseHTML(page).document, 'main', ROOT_ID.main);

async function pageOf(doc: SpdxDocument, partCharacters: number): Promise<string> {
  const scripts: string[] = [];
  const writer = spdxWriter('main', gzipBase64Pack, (text) => scripts.push(text), partCharacters);
  for (const element of graphOf(doc)) await writer.add(element);
  await writer.end(doc.root);
  return scripts.join('');
}

const panelText = (doc: SpdxDocument): string | null => panelView(freshPage().root.ownerDocument, 'en', documentPanel(doc), null, () => {}).textContent;

describe('a page that opens its parts in workers', () => {
  it('reads the elements that the page holds, and counts the rows of each tab as the table does', async () => {
    assert.deepEqual(graphOf(await readLegacy(partsOf(html), () => {})), graphOf(RICH));
    const counts = tabCounts(RICH, null);
    const { root } = freshPage();
    await mountLarge(root, await openDocument(partsOf(html), pool, CACHE, () => {}), { lang: 'en', diff: false });
    const shown = Object.fromEntries([...root.querySelectorAll('[role="tab"]')].map((tab) => [tab.getAttribute('data-tab'), tab.querySelector('.tab-count')?.textContent]));
    assert.deepEqual(shown, Object.fromEntries(TAB_IDS.map((id) => [id, id === 'vulnerabilities' ? '' : String(counts[id])])));
    assert.equal(root.querySelector('[data-role="document-panel"]')?.textContent, panelText(RICH));
    root.querySelector<HTMLButtonElement>('[data-tab="files"]')?.click();
    assert.match(root.textContent ?? '', /not available yet for a document of this size/);
  });

  it('gives its tabs the keys and the one tab stop of the table page', async () => {
    const { root } = freshPage();
    await mountLarge(root, await openDocument(partsOf(html), pool, CACHE, () => {}), { lang: 'en', diff: false });
    const tabs = [...root.querySelectorAll<HTMLElement>('[data-role="tabs"] [role="tab"]')];
    assert.deepEqual(tabs.map((tab) => tab.getAttribute('tabindex')), TAB_IDS.map((id) => (id === 'document' ? '0' : '-1')));
  });

  it('shows the Document panel whose references lie in more parts than a view reads in its rounds', async () => {
    const graph = graphOf(RICH).map((obj) => structuredClone(obj));
    const document = graph.find((obj) => obj['type'] === 'SpdxDocument');
    assert.ok(document);
    const packages = Array.from({ length: 40 }, (_, at) => ({ type: 'software_Package', spdxId: `https://example.org/root-${at}`, creationInfo: '_:creationinfo-release', name: `root ${at}` }));
    document['rootElement'] = packages.map((obj) => obj.spdxId);
    const doc = withGraph(RICH, [...graph, ...packages]);
    const { root } = freshPage();
    await mountLarge(root, await openDocument(partsOf(await pageOf(doc, 1)), pool, CACHE, () => {}), { lang: 'en', diff: false });
    assert.equal(root.querySelector('[data-role="document-panel"]')?.textContent, panelText(doc));
  });

  it('keeps the tab counts and says so when the Document panel cannot be read', async () => {
    const opened = await openDocument(partsOf(html), pool, CACHE, () => {});
    const { root } = freshPage();
    const errors: unknown[] = [];
    const logged = console.error;
    console.error = (error: unknown) => void errors.push(error);
    try {
      await mountLarge(root, { ...opened, store: { parsed: () => undefined, hold: () => Promise.reject(new Error('lost')) } }, { lang: 'en', diff: false });
    } finally {
      console.error = logged;
    }
    assert.equal(root.querySelector('#tab-packages .tab-count')?.textContent, String(tabCounts(RICH, null).packages));
    assert.match(root.querySelector('.table-page [role="status"]')?.textContent ?? '', /^The Document tab cannot show this document/);
    assert.equal(root.querySelector('[data-role="document-panel"]'), null);
    assert.deepEqual(errors.map(String), ['Error: lost']);
  });

  it('refuses a damaged part that a worker reads', async () => {
    const damaged = html.replace(/(class="jsonld-part"[^>]*>)H4sI/, '$1H4sX');
    assert.notEqual(damaged, html);
    await assert.rejects(openDocument(partsOf(damaged), pool, CACHE, () => {}), (error) => error instanceof PartsError && /not valid gzip\+base64|damaged/.test(error.message));
  });

  it('refuses a root whose count is not the sum of the counts of its parts', async () => {
    const wrong = html.replace(/(id="spdx-root"[^>]*data-count=")\d+/, '$1999999999');
    assert.notEqual(wrong, html);
    await assert.rejects(openDocument(partsOf(wrong), pool, CACHE, () => {}), /incomplete or damaged/);
  });
});
