import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { DEFAULT_LAYOUT } from '../src/config/columns.ts';
import { openDocument, readLegacy } from '../src/app/open.ts';
import { mountLarge } from '../src/app/large.ts';
import { panelView } from '../src/app/table-page.ts';
import { ROOT_ID } from '../src/html/documents.ts';
import { savedPage, spdxWriter } from '../src/html/page.ts';
import { graphOf, parseDocument, withGraph, type SpdxDocument } from '../src/model/document.ts';
import { documentPanel, ownRows, tabCounts, tabRows, WHOLE_DOCUMENT_COLUMNS } from '../src/model/tables.ts';
import { documentIndex } from '../src/model/index.ts';
import type { JsonObject } from '../src/model/json.ts';
import { open } from './support/table-page.ts';
import { TAB_IDS } from '../src/model/tabs.ts';
import { gzipBase64Pack, PartsError, takePartsFromDocument } from '../src/parts/index.ts';
import { fixture } from './fixture.ts';
import { InProcessBlobWorker } from './support/in-process-blob-worker.ts';
import { freshPage } from './support/graph-page.ts';

const RICH = parseDocument(fixture('rich-sample.spdx.json'));
const CACHE = 85_000_000;
let html = '';

before(async () => {
  Object.assign(globalThis, { Worker: InProcessBlobWorker });
  html = (await savedPage({ title: 't', css: '', js: '', notices: '' }, RICH)).join('');
});
after(() => {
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

const SHOWN_TABS = ['packages', 'files', 'licenses', 'relationships', 'other'] as const;

const ownColumns = (tab: (typeof SHOWN_TABS)[number]): string[] => DEFAULT_LAYOUT[tab].columns.map((column) => column.id).filter((id) => !WHOLE_DOCUMENT_COLUMNS[tab].some((related) => related === id));

// The cells of the shown page, as test/support/table-page.ts reads them, once its rows are read.
async function tableIn(root: HTMLElement, tab: string, columns: readonly string[]): Promise<string[][]> {
  if (root.querySelector(`[data-tab="${tab}"]`)?.getAttribute('aria-selected') !== 'true') root.querySelector<HTMLButtonElement>(`[data-tab="${tab}"]`)?.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (let wait = 0; /Reading the rows/.test(root.querySelector('.large-notice')?.textContent ?? ''); wait += 1) {
    assert.ok(wait < 200, 'the rows of the page are read');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return [...root.querySelectorAll('tbody tr')].map((row) => columns.map((column) => {
    const held = row.querySelector(`td[data-column="${column}"]`);
    const chips = [...(held?.querySelectorAll('.chip') ?? [])].map((chip) => chip.textContent);
    return chips.length > 0 ? chips.join(', ') : held?.querySelector<HTMLElement>('button[data-role="cell-overflow"]')?.title ?? held?.textContent ?? '';
  }));
}

const panelText = (doc: SpdxDocument): string | null => panelView(freshPage().root.ownerDocument, 'en', documentPanel(doc), null, () => {}).textContent;

describe('a page that opens its parts in workers', () => {
  it('reads the elements that the page holds, and counts the rows of each tab as the table does', async () => {
    assert.deepEqual(graphOf(await readLegacy(partsOf(html), () => {})), graphOf(RICH));
    const counts = tabCounts(RICH, null);
    const { root } = freshPage();
    await mountLarge(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT });
    const shown = Object.fromEntries([...root.querySelectorAll('[role="tab"]')].map((tab) => [tab.getAttribute('data-tab'), tab.querySelector('.tab-count')?.textContent]));
    assert.deepEqual(shown, Object.fromEntries(TAB_IDS.map((id) => [id, id === 'vulnerabilities' ? '' : String(counts[id])])));
    assert.equal(root.querySelector('[data-role="document-panel"]')?.textContent, panelText(RICH));
  });

  it('shows the cells of each table as the whole model does, without the columns of whole-document relationships, and says what is not available', async () => {
    const source = fixture('rich-sample.spdx.json');
    const { root } = freshPage();
    await mountLarge(root, await openDocument(partsOf(await pageOf(RICH, 20_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT });
    const large: Record<string, string[][]> = {};
    for (const tab of SHOWN_TABS) large[tab] = await tableIn(root, tab, ownColumns(tab));
    await tableIn(root, 'packages', []);
    const notice = root.querySelector('.large-notice')?.textContent ?? '';
    assert.match(notice, /Sort, filter, search, the details of a row and the graph are not available yet/);
    assert.match(notice, /Not available yet for a document of this size: .+, which need the relationships of the whole document/);
    const legacy = open(source);
    for (const tab of SHOWN_TABS) {
      legacy.tab(tab);
      assert.deepEqual(large[tab], legacy.table(...ownColumns(tab)), tab);
    }
  });

  it('leaves out exactly the columns that need the relationships of the whole document', () => {
    const index = documentIndex(RICH);
    const lookup = { at: (position: number) => index.graph[position], first: (id: string) => index.byId.get(id)?.[0], firstNode: index.firstNode };
    for (const tab of SHOWN_TABS) {
      const rows = tabRows(RICH, tab, null);
      assert.ok(rows.length > 0, tab);
      const whole = new Set(rows.flatMap((row) => Object.keys(row.cells)));
      const own = new Set(rows.flatMap((row) => ownRows(lookup, tab, row.index ?? -1, []).flatMap((held) => Object.keys(held.cells))));
      assert.deepEqual([...whole].filter((id) => !own.has(id)).sort(), [...WHOLE_DOCUMENT_COLUMNS[tab]].sort(), tab);
    }
  });

  it('cuts the pages of a relationship with many ends between its rows', async () => {
    const ends = (at: number): JsonObject => ({ type: 'Relationship', spdxId: `urn:r${at}`, from: 'urn:a', relationshipType: 'contains', to: at === 999 ? ['urn:b', 'urn:c', 'urn:d'] : ['urn:b'] });
    const doc = withGraph(RICH, [{ type: 'software_Package', spdxId: 'urn:a', name: 'a' }, ...['b', 'c', 'd'].map((name) => ({ type: 'software_File', spdxId: `urn:${name}`, name })), ...Array.from({ length: 1000 }, (_, at) => ends(at))]);
    const { root } = freshPage();
    await mountLarge(root, await openDocument(partsOf(await pageOf(doc, 200_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT });
    const firstPage = await tableIn(root, 'relationships', ['to']);
    root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
    const secondPage = await tableIn(root, 'relationships', ['to']);
    const legacy = open(JSON.stringify(doc.root));
    legacy.tab('relationships');
    const whole = legacy.table('to');
    legacy.click('button[data-role="page-next"]');
    assert.deepEqual([firstPage, secondPage], [whole, legacy.table('to')]);
    assert.deepEqual([firstPage.length, secondPage.slice(0, 2)], [1000, [['c'], ['d']]]);
  });

  it('gives its tabs the keys and the one tab stop of the table page', async () => {
    const { root } = freshPage();
    await mountLarge(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT });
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
    await mountLarge(root, await openDocument(partsOf(await pageOf(doc, 1)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT });
    assert.equal(root.querySelector('[data-role="document-panel"]')?.textContent, panelText(doc));
  });

  it('keeps the tab counts and says so when the Document panel cannot be read', async () => {
    const opened = await openDocument(partsOf(html), CACHE, () => {});
    const { root } = freshPage();
    const errors: unknown[] = [];
    const logged = console.error;
    console.error = (error: unknown) => void errors.push(error);
    try {
      await mountLarge(root, { ...opened, store: { parsed: () => undefined, hold: () => Promise.reject(new Error('lost')), close() {} } }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT });
    } finally {
      console.error = logged;
    }
    assert.equal(root.querySelector('#tab-packages .tab-count')?.textContent, String(tabCounts(RICH, null).packages));
    assert.match(root.querySelector('.large-notice')?.textContent ?? '', /^The Document tab cannot show this document/);
    assert.equal(root.querySelector('[data-role="document-panel"]')?.textContent, '');
    assert.deepEqual(errors.map(String), ['Error: lost']);
  });

  it('refuses a damaged part that a worker reads', async () => {
    const damaged = html.replace(/(class="jsonld-part"[^>]*>)H4sI/, '$1H4sX');
    assert.notEqual(damaged, html);
    await assert.rejects(openDocument(partsOf(damaged), CACHE, () => {}), (error) => error instanceof PartsError && /not valid gzip\+base64|damaged/.test(error.message));
  });

  it('refuses a root whose count is not the sum of the counts of its parts', async () => {
    const wrong = html.replace(/(id="spdx-root"[^>]*data-count=")\d+/, '$1999999999');
    assert.notEqual(wrong, html);
    await assert.rejects(openDocument(partsOf(wrong), CACHE, () => {}), /incomplete or damaged/);
  });
});
