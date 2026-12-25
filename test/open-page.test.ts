import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { DEFAULT_LAYOUT } from '../src/config/columns.ts';
import { openDocument, readLegacy } from '../src/app/open.ts';
import { mountLarge } from '../src/app/large.ts';
import { panelView } from '../src/app/table-page.ts';
import { ROOT_ID } from '../src/html/documents.ts';
import { exportedPage, spdxWriter } from '../src/html/page.ts';
import { graphOf, parseDocument, withGraph, type SpdxDocument } from '../src/model/document.ts';
import { WHOLE_DOCUMENT_COLUMNS, needsWholeDocument } from '../src/model/tab-rules.ts';
import { documentPanel, rowsOf, tabCounts, tabRows } from '../src/model/tables.ts';
import { documentIndex } from '../src/model/index.ts';
import { linksOf } from '../src/model/links.ts';
import type { JsonObject } from '../src/model/json.ts';
import { cellSelector, fire, open, ROW, shownCellTexts } from './support/table-page.ts';
import { TAB_IDS } from '../src/model/tabs.ts';
import { gzipBase64Pack, PartsError, takePartsFromDocument, type PartStore } from '../src/parts/index.ts';
import { fixture } from './fixture.ts';
import { InProcessBlobWorker } from './support/in-process-blob-worker.ts';
import { finder, freshRoot, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';

const RICH = parseDocument(fixture('rich-sample.spdx.json'));
const CACHE = 85_000_000;
let html = '';

before(async () => {
  Object.assign(globalThis, { Worker: InProcessBlobWorker });
  html = (await exportedPage(pageParts({ notices: '' }), RICH)).join('');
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

const ownColumns = (tab: (typeof SHOWN_TABS)[number]): string[] => DEFAULT_LAYOUT[tab].columns.map((column) => column.id).filter((id) => !needsWholeDocument(tab, id));

async function tableIn(root: HTMLElement, tab: string, columns: readonly string[]): Promise<string[][]> {
  if (root.querySelector(`[data-tab="${tab}"]`)?.getAttribute('aria-selected') !== 'true') root.querySelector<HTMLButtonElement>(`[data-tab="${tab}"]`)?.click();
  for (let wait = 0; root.querySelector('[data-role="table-reading"]') !== null; wait += 1) {
    assert.ok(wait < 200, 'the rows of the page are read');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return shownCellTexts(root, columns);
}

function heldPartsOnlyStore(store: PartStore) {
  const held = new Map<number, number>();
  let asked = 0;
  const holding: PartStore = {
    parsed: (part) => (held.has(part) ? store.parsed(part) : undefined),
    async hold(parts) {
      asked += 1;
      const taken = [...parts];
      const inner = await store.hold(taken);
      for (const part of taken) held.set(part, (held.get(part) ?? 0) + 1);
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          for (const part of taken) {
            const left = (held.get(part) ?? 0) - 1;
            if (left > 0) held.set(part, left);
            else held.delete(part);
          }
          inner.release();
        },
      };
    },
  };
  return { store: holding, asked: () => asked, held: () => [...held.keys()].sort((left, right) => left - right) };
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

const MANY_ENDS = withGraph(RICH, [{ type: 'software_Package', spdxId: 'urn:a', name: 'a' }, ...['b', 'c', 'd'].map((name) => ({ type: 'software_File', spdxId: `urn:${name}`, name })), ...Array.from({ length: 1000 }, (_, at): JsonObject => ({ type: 'Relationship', spdxId: `urn:r${at}`, from: 'urn:a', relationshipType: 'contains', to: at === 999 ? ['urn:b', 'urn:c', 'urn:d'] : ['urn:b'] }))]);

const panelText = (doc: SpdxDocument): string | null => panelView(freshRoot().ownerDocument, 'en', documentPanel(doc), null, () => {}).textContent;

describe('a page that opens its parts in workers', () => {
  it('reads the elements that the page holds, and counts the rows of each tab as the table does', async () => {
    assert.deepEqual(graphOf(await readLegacy(partsOf(html), () => {})), graphOf(RICH));
    const counts = tabCounts(RICH, null);
    const root = freshRoot();
    await mountLarge(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    const shown = Object.fromEntries([...root.querySelectorAll('[role="tab"]')].map((tab) => [tab.getAttribute('data-tab'), tab.querySelector('.tab-count')?.textContent]));
    assert.deepEqual(shown, Object.fromEntries(TAB_IDS.map((id) => [id, id === 'vulnerabilities' ? '' : String(counts[id])])));
    assert.equal(root.querySelector('[data-role="document-panel"]')?.textContent, panelText(RICH));
  });

  it('shows the cells of each table as the whole model does, without the columns of whole-document relationships, and says what is not available', async () => {
    const source = fixture('rich-sample.spdx.json');
    const root = freshRoot();
    await mountLarge(root, await openDocument(partsOf(await pageOf(RICH, 20_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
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
    for (const tab of SHOWN_TABS) {
      const rows = tabRows(RICH, tab, null);
      assert.ok(rows.length > 0, tab);
      const whole = new Set(rows.flatMap((row) => Object.keys(row.cells())));
      const own = new Set(rows.flatMap((row) => rowsOf(index, tab, row.index ?? -1, []).flatMap((held) => Object.keys(held.cells()))));
      assert.deepEqual([...whole].filter((id) => !own.has(id)).sort(), [...WHOLE_DOCUMENT_COLUMNS[tab]].sort(), tab);
    }
  });

  it('cuts the pages of a relationship with many ends between its rows', async () => {
    const root = freshRoot();
    await mountLarge(root, await openDocument(partsOf(await pageOf(MANY_ENDS, 200_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    const firstPage = await tableIn(root, 'relationships', ['to']);
    root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
    const secondPage = await tableIn(root, 'relationships', ['to']);
    const legacy = open(JSON.stringify(MANY_ENDS.root));
    legacy.tab('relationships');
    const whole = legacy.table('to');
    legacy.click('button[data-role="page-next"]');
    assert.deepEqual([firstPage, secondPage], [whole, legacy.table('to')]);
    assert.deepEqual([firstPage.length, secondPage.slice(0, 2)], [1000, [['c'], ['d']]]);
  });

  it('has the links of the whole document once its parts are read', async () => {
    const { facts } = await openDocument(partsOf(await pageOf(RICH, 20_000)), CACHE, () => {});
    const { unknown, unknownAt, ...whole } = linksOf(documentIndex(RICH));
    assert.ok(new Set(facts.partOf).size > 1);
    assert.deepEqual(facts.links, whole);
  });

  it('stops its workers when the step after the last part fails', async () => {
    const workers: InProcessBlobWorker[] = [];
    class FailingLast extends InProcessBlobWorker {
      constructor(url: string) {
        super(url);
        workers.push(this);
      }
      override postMessage(data: { op: string }, transfer: Transferable[] = []): void {
        if (data.op === 'finish') this.onerror?.({ message: 'out of memory', preventDefault() {} });
        else super.postMessage(data, transfer);
      }
    }
    Object.assign(globalThis, { Worker: FailingLast });
    try {
      await assert.rejects(openDocument(partsOf(html), CACHE, () => {}), /out of memory/);
    } finally {
      Object.assign(globalThis, { Worker: InProcessBlobWorker });
    }
    assert.ok(workers.length > 0 && workers.every((worker) => worker.terminated));
  });

  it('keeps the parts of the shown page alone, after a quick turn there and back and after a turn to another tab', async () => {
    const opened = await openDocument(partsOf(await pageOf(MANY_ENDS, 20_000)), CACHE, () => {});
    const holding = heldPartsOnlyStore(opened.store);
    const root = freshRoot();
    await mountLarge(root, { ...opened, store: holding.store }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    const firstPage = await tableIn(root, 'relationships', ['id']);
    const firstParts = holding.held();
    assert.ok(firstParts.length > 0);
    root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
    root.querySelector<HTMLButtonElement>('button[data-role="page-previous"]')?.click();
    await settled();
    assert.deepEqual([await tableIn(root, 'relationships', ['id']), holding.held()], [firstPage, firstParts]);
    assert.equal(root.querySelector('[data-role="table-reading"]'), null);
    root.querySelector<HTMLButtonElement>('[data-tab="document"]')?.click();
    await settled();
    assert.deepEqual(holding.held(), []);
  });

  it('reads a page that fails once, and says so until another page is shown', async () => {
    const opened = await openDocument(partsOf(html), CACHE, () => {});
    let asked = 0;
    const failing: PartStore = {
      parsed: () => undefined,
      hold: () => {
        asked += 1;
        return new Promise((_, reject) => setTimeout(() => reject(new Error('lost')), 0));
      },
    };
    const root = freshRoot();
    const logged = console.error;
    console.error = () => {};
    try {
      await mountLarge(root, { ...opened, store: failing }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
      const before = asked;
      root.querySelector<HTMLButtonElement>('[data-tab="packages"]')?.click();
      await settled();
      assert.equal(asked - before, 1);
      assert.match(root.querySelector('[data-role="table-failed"]')?.textContent ?? '', /The rows of this page cannot be read/);
      assert.equal(root.querySelector('[data-role="table-reading"]'), null);
    } finally {
      console.error = logged;
    }
  });

  it('takes the notice that a page cannot be read away at the turn to another page', async () => {
    const opened = await openDocument(partsOf(await pageOf(MANY_ENDS, 200_000)), CACHE, () => {});
    let failures = 1;
    const failingOnce: PartStore = { ...opened.store, hold: (parts) => (failures-- > 0 ? Promise.reject(new Error('lost')) : opened.store.hold(parts)) };
    const root = freshRoot();
    const logged = console.error;
    console.error = () => {};
    try {
      await mountLarge(root, { ...opened, store: failingOnce }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
      await tableIn(root, 'relationships', []);
      assert.notEqual(root.querySelector('[data-role="table-failed"]'), null);
      root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
      assert.deepEqual([root.querySelector('[data-role="table-failed"]'), root.querySelector('[data-role="table-reading"]') !== null], [null, true]);
    } finally {
      console.error = logged;
    }
  });

  it('moves the focus onto the edge row of the page that an arrow key turns to, once its rows are read', async () => {
    const root = freshRoot();
    await mountLarge(root, await openDocument(partsOf(await pageOf(MANY_ENDS, 20_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    await tableIn(root, 'relationships', []);
    const keys = (): string[] => [...root.querySelectorAll<HTMLElement>(ROW)].map((row) => row.dataset['key'] ?? '');
    const lastOfFirst = keys().at(-1);
    root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
    await tableIn(root, 'relationships', []);
    const { focus } = globalThis.HTMLElement.prototype;
    let focused: string | undefined;
    globalThis.HTMLElement.prototype.focus = function spy(this: HTMLElement): void {
      focused = this.dataset['key'];
    };
    try {
      fire(root.querySelector(ROW) as Element, 'keydown', 'ArrowUp');
      await tableIn(root, 'relationships', []);
    } finally {
      globalThis.HTMLElement.prototype.focus = focus;
    }
    assert.deepEqual([keys().at(-1), focused], [lastOfFirst, lastOfFirst]);
  });

  // linkedom has no activeElement and its focus() only fires a focus event, so the spy stands in for both.
  async function turnBackFromSecondPage(failTurn: boolean): Promise<{ root: HTMLElement; focused: () => Element; restore: () => void }> {
    const opened = await openDocument(partsOf(await pageOf(MANY_ENDS, 20_000)), CACHE, () => {});
    let failures = 0;
    const holding = heldPartsOnlyStore(opened.store).store;
    const store: PartStore = { ...holding, hold: (parts) => (failures-- > 0 ? Promise.reject(new Error('lost')) : holding.hold(parts)) };
    const root = freshRoot();
    const owner = root.ownerDocument;
    await mountLarge(root, { ...opened, store }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    await tableIn(root, 'relationships', []);
    root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
    await tableIn(root, 'relationships', []);
    const { focus } = globalThis.HTMLElement.prototype;
    let focused: HTMLElement | null = null;
    globalThis.HTMLElement.prototype.focus = function spy(this: HTMLElement): void {
      focused = this;
    };
    Object.defineProperty(owner, 'activeElement', { configurable: true, get: () => (focused?.isConnected === true ? focused : owner.body) });
    const restore = (): void => {
      globalThis.HTMLElement.prototype.focus = focus;
      Reflect.deleteProperty(owner, 'activeElement');
    };
    failures = failTurn ? 1 : 0;
    fire(root.querySelector(ROW) as Element, 'keydown', 'ArrowUp');
    return { root, focused: () => owner.activeElement as Element, restore };
  }

  it('forgets the edge row of an arrow turn whose page fails to read, so the next turn by a button leaves the focus alone', async () => {
    const logged = console.error;
    console.error = () => {};
    const { root, focused, restore } = await turnBackFromSecondPage(true);
    try {
      await tableIn(root, 'relationships', []);
      assert.notEqual(root.querySelector('[data-role="table-failed"]'), null);
      root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
      await tableIn(root, 'relationships', []);
      assert.equal(focused().closest('.tabulator-tableholder'), null);
    } finally {
      restore();
      console.error = logged;
    }
  });

  it('leaves the focus where the user moved it while the page of an arrow turn reads', async () => {
    const { root, focused, restore } = await turnBackFromSecondPage(false);
    try {
      const search = root.querySelector<HTMLInputElement>('[data-role="table-search"]');
      search?.focus();
      await tableIn(root, 'relationships', []);
      assert.equal(focused(), search);
    } finally {
      restore();
    }
  });

  it('keeps the column picker open that the user opened while a page reads', async () => {
    const root = freshRoot();
    await mountLarge(root, await openDocument(partsOf(await pageOf(MANY_ENDS, 20_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    await tableIn(root, 'relationships', []);
    root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
    root.querySelector<HTMLButtonElement>('button[data-role="columns-open"]')?.click();
    assert.notEqual(root.querySelector('[data-role="table-reading"]'), null);
    await tableIn(root, 'relationships', []);
    assert.notEqual(root.querySelector('[data-role="column-picker"]'), null);
  });

  it('gives its tabs the keys and the one tab stop of the table page', async () => {
    const root = freshRoot();
    await mountLarge(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    const tabs = [...root.querySelectorAll<HTMLElement>('[data-role="tabs"] [role="tab"]')];
    assert.deepEqual(tabs.map((tab) => tab.getAttribute('tabindex')), TAB_IDS.map((id) => (id === 'document' ? '0' : '-1')));
  });

  it('says that a view is not available yet when the user picks a row, sorts, filters, searches, or opens a cell', async () => {
    const root = freshRoot();
    await mountLarge(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    const find = finder(root);
    const acts: Record<string, () => void> = {
      'a click on a row': () => fire(find(ROW), 'click'),
      'a click on a heading': () => fire(find('.tabulator-header button[data-column="name"]'), 'click'),
      'a filter': () => {
        fire(find('[data-role="column-filter"][data-filter-column="name"]'), 'click');
        find<HTMLInputElement>('[data-role="filter-contains"]').value = 'a';
        fire(find('[data-role="filter-popup"]'), 'submit');
      },
      'a search': () => {
        find<HTMLInputElement>('[data-role="table-search"]').value = 'a';
        fire(find('[data-role="table-search"]'), 'input');
      },
      'a double click on a cell': () => fire(find(`.tabulator-tableholder ${cellSelector('id')}`), 'dblclick'),
    };
    for (const [name, act] of Object.entries(acts)) {
      await tableIn(root, 'document', []);
      await tableIn(root, 'packages', []);
      assert.doesNotMatch(find('.large-notice').textContent ?? '', /This view/, name);
      act();
      assert.match(find('.large-notice').textContent ?? '', /^This view is not available yet for a document of this size\.$/, name);
    }
  });

  it('copies a cell from the row menu, which offers no paste, no new row and no delete, and says whether the browser allowed the copy', async () => {
    const root = freshRoot();
    const owner = root.ownerDocument;
    await mountLarge(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    await tableIn(root, 'files', []);
    const cell = finder(root)(`.tabulator-tableholder ${cellSelector('name')}`);
    fire(cell, 'contextmenu');
    assert.deepEqual([...root.querySelectorAll<HTMLElement>('[data-role="row-menu"] button')].map((item) => item.dataset['role']), ['menu-details', 'menu-copy-cell']);
    // The DOM of the tests has no clipboard and no selection: the page copies from a hidden field, as on iOS.
    const field = Object.getPrototypeOf(owner.createElement('textarea'));
    const copied: string[] = [];
    Object.assign(field, { select() {}, setSelectionRange() {} });
    try {
      for (const [allowed, said] of [[true, 'Cell copied.'], [false, 'The browser did not allow the copy.']] as const) {
        Object.assign(owner, { execCommand: () => copied.push(owner.querySelector<HTMLTextAreaElement>('textarea[aria-hidden="true"]')?.value ?? '') > 0 && allowed });
        fire(cell, 'contextmenu');
        finder(root)('[data-role="menu-copy-cell"]').click();
        await settled();
        assert.equal(root.querySelector('[data-role="clip-status"]')?.textContent, said);
      }
    } finally {
      for (const name of ['select', 'setSelectionRange']) Reflect.deleteProperty(field, name);
      Reflect.deleteProperty(owner, 'execCommand');
    }
    assert.notEqual(cell.textContent, '');
    assert.deepEqual(copied, [cell.textContent, cell.textContent]);
  });

  it('shows the Document panel whose references lie in more parts than a view reads in its rounds', async () => {
    const graph = graphOf(RICH).map((obj) => structuredClone(obj));
    const document = graph.find((obj) => obj['type'] === 'SpdxDocument');
    assert.ok(document);
    const packages = Array.from({ length: 40 }, (_, at) => ({ type: 'software_Package', spdxId: `https://example.org/root-${at}`, creationInfo: '_:creationinfo-release', name: `root ${at}` }));
    document['rootElement'] = packages.map((obj) => obj.spdxId);
    const doc = withGraph(RICH, [...graph, ...packages]);
    const root = freshRoot();
    await mountLarge(root, await openDocument(partsOf(await pageOf(doc, 1)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    assert.equal(root.querySelector('[data-role="document-panel"]')?.textContent, panelText(doc));
  });

  it('keeps the tab counts and says so when the Document panel cannot be read', async () => {
    const opened = await openDocument(partsOf(html), CACHE, () => {});
    const root = freshRoot();
    const errors: unknown[] = [];
    const logged = console.error;
    console.error = (error: unknown) => void errors.push(error);
    try {
      await mountLarge(root, { ...opened, store: { parsed: () => undefined, hold: () => Promise.reject(new Error('lost')) } }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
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
