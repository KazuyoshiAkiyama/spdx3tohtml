import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { DEFAULT_LAYOUT } from '../src/config/columns.ts';
import { openDocument, readWholeDocument } from '../src/app/open.ts';
import { documentExtras, renderDetails } from '../src/app/details-panel.ts';
import { mountStoredDocument } from '../src/app/stored-document-page.ts';
import { NO_NODE_ACTIONS, relatedFor } from '../src/app/node-actions.ts';
import { panelView } from '../src/app/table-page.ts';
import { ROOT_ID } from '../src/html/documents.ts';
import { exportedPage, spdxWriter } from '../src/html/page.ts';
import { graphOf, parseDocument, withGraph, type SpdxDocument } from '../src/model/document.ts';
import { WHOLE_DOCUMENT_COLUMNS, needsWholeDocument } from '../src/model/tab-rules.ts';
import { documentTabSections, rowsOf, tabCounts, tabRows } from '../src/model/tables.ts';
import { documentIndex } from '../src/model/index.ts';
import { inspect } from '../src/model/inspect.ts';
import type { JsonObject } from '../src/model/json.ts';
import type { LicenseTexts } from '../src/model/license-texts.ts';
import { cellSelector, docOf, fire, open, rel, ROW, SAMPLE, shownCellTexts } from './support/table-page.ts';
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

function pinnedPartsOnlyStore(store: PartStore) {
  const held = new Map<number, number>();
  let asked = 0;
  const holding: PartStore = {
    parsed: (part) => (held.has(part) ? store.parsed(part) : undefined),
    async pin(parts) {
      asked += 1;
      const taken = [...parts];
      const inner = await store.pin(taken);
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

// The values too, because a field keeps its text outside its markup.
const documentSections = (panel: HTMLElement): string => `${panel.innerHTML}\n${[...panel.querySelectorAll<HTMLTextAreaElement>('textarea, input')].map((field) => field.value).join('\n')}`;

// The panel of the whole model without what a document over the heap limit leaves out: the copy of the element, the reference warning, the value candidates and the graph.
function wholePanel(doc: SpdxDocument, index: number, licenseTexts: LicenseTexts): string {
  const panel = globalThis.document.createElement('div');
  const act = (): void => {};
  const { copyOf, ...extras } = documentExtras(doc, [], 'en');
  renderDetails(panel, inspect(documentIndex(doc), index, licenseTexts), NO_NODE_ACTIONS, relatedFor(doc, index), { ...extras, warning: () => '', candidates: () => undefined }, 'en', 'viewOnly', { set: act, removeKey: act, removeObject: act, attempt: act, copy: () => Promise.resolve(true), select: act, related: act });
  return documentSections(panel);
}

const sampleWith = (more: Record<string, unknown>[]): SpdxDocument => parseDocument(docOf([...(JSON.parse(SAMPLE) as { '@graph': unknown[] })['@graph'], ...more]));

const typeShown = (root: HTMLElement): string => root.querySelector('[data-role="details-type"]')?.textContent ?? '';
const nameShown = (root: HTMLElement): string => root.querySelector<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]')?.value ?? '';

async function shownWhen(done: () => boolean): Promise<void> {
  for (let wait = 0; !done(); wait += 1) {
    assert.ok(wait < 400, 'the details are read');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function openStored(doc: SpdxDocument, options: { partCharacters?: number; store?: (store: PartStore) => PartStore; links?: null; licenseTexts?: LicenseTexts } = {}): Promise<HTMLElement> {
  const opened = await openDocument(partsOf(await pageOf(doc, options.partCharacters ?? 20_000)), CACHE, () => {});
  const root = freshRoot();
  const columns = options.links === null ? { ...opened.columns, links: null } : opened.columns;
  await mountStoredDocument(root, { ...opened, columns, store: options.store?.(opened.store) ?? opened.store }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid, ...(options.licenseTexts ? { licenseTexts: options.licenseTexts } : {}) });
  return root;
}

// linkedom has no activeElement, no scrolling and no layout, and its focus() only fires a focus event.
function watchFocus(owner: Document): { focused: () => Element; restore: () => void } {
  const page = globalThis.HTMLElement.prototype;
  const { focus, scrollIntoView, getClientRects } = page;
  let focused: HTMLElement | null = null;
  Object.assign(page, {
    focus(this: HTMLElement) { focused = this; },
    scrollIntoView() {},
    getClientRects: () => [{}],
  });
  Object.defineProperty(owner, 'activeElement', { configurable: true, get: () => (focused?.isConnected === true ? focused : owner.body) });
  return {
    focused: () => owner.activeElement as Element,
    restore() {
      Object.assign(page, { focus, scrollIntoView, getClientRects });
      Reflect.deleteProperty(owner, 'activeElement');
    },
  };
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

const MANY_ENDS = withGraph(RICH, [{ type: 'software_Package', spdxId: 'urn:a', name: 'a' }, ...['b', 'c', 'd'].map((name) => ({ type: 'software_File', spdxId: `urn:${name}`, name })), ...Array.from({ length: 1000 }, (_, at): JsonObject => ({ type: 'Relationship', spdxId: `urn:r${at}`, from: 'urn:a', relationshipType: 'contains', to: at === 999 ? ['urn:b', 'urn:c', 'urn:d'] : ['urn:b'] }))]);

const panelText = (doc: SpdxDocument): string | null => panelView(freshRoot().ownerDocument, 'en', documentTabSections(doc), 0, () => {}).textContent;

describe('a page that opens its parts in workers', () => {
  it('reads the elements that the page holds, and counts the rows of each tab as the table does', async () => {
    assert.deepEqual(graphOf(await readWholeDocument(partsOf(html), () => {})), graphOf(RICH));
    const counts = tabCounts(RICH, null);
    const root = freshRoot();
    await mountStoredDocument(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    const shown = Object.fromEntries([...root.querySelectorAll('[role="tab"]')].map((tab) => [tab.getAttribute('data-tab'), tab.querySelector('.tab-count')?.textContent]));
    assert.deepEqual(shown, Object.fromEntries(TAB_IDS.map((id) => [id, id === 'vulnerabilities' ? '' : String(counts[id])])));
    assert.equal(root.querySelector('[data-role="document-tab"]')?.textContent, panelText(RICH));
  });

  it('shows the cells of each table as the whole model does, without the columns of whole-document relationships, and says what is not available', async () => {
    const source = fixture('rich-sample.spdx.json');
    const root = freshRoot();
    await mountStoredDocument(root, await openDocument(partsOf(await pageOf(RICH, 20_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    const large: Record<string, string[][]> = {};
    for (const tab of SHOWN_TABS) large[tab] = await tableIn(root, tab, ownColumns(tab));
    await tableIn(root, 'packages', []);
    const notice = root.querySelector('.large-notice')?.textContent ?? '';
    assert.match(notice, /Sort, filter, search and the graph are not available for a document of this size/);
    assert.match(notice, /Not available for a document of this size: .+, which need the relationships of the whole document/);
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
    await mountStoredDocument(root, await openDocument(partsOf(await pageOf(MANY_ENDS, 200_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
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
    const { columns } = await openDocument(partsOf(await pageOf(RICH, 20_000)), CACHE, () => {});
    const { unknown, unknownAt, ...whole } = documentIndex(RICH).links;
    assert.ok(new Set(columns.partOf).size > 1);
    assert.deepEqual(columns.links, whole);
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
    const holding = pinnedPartsOnlyStore(opened.store);
    const root = freshRoot();
    await mountStoredDocument(root, { ...opened, store: holding.store }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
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
      pin: () => {
        asked += 1;
        return new Promise((_, reject) => setTimeout(() => reject(new Error('lost')), 0));
      },
    };
    const root = freshRoot();
    const logged = console.error;
    console.error = () => {};
    try {
      await mountStoredDocument(root, { ...opened, store: failing }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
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
    const failingOnce: PartStore = { ...opened.store, pin: (parts) => (failures-- > 0 ? Promise.reject(new Error('lost')) : opened.store.pin(parts)) };
    const root = freshRoot();
    const logged = console.error;
    console.error = () => {};
    try {
      await mountStoredDocument(root, { ...opened, store: failingOnce }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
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
    await mountStoredDocument(root, await openDocument(partsOf(await pageOf(MANY_ENDS, 20_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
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

  async function turnBackFromSecondPage(failTurn: boolean): Promise<{ root: HTMLElement; focused: () => Element; restore: () => void }> {
    const opened = await openDocument(partsOf(await pageOf(MANY_ENDS, 20_000)), CACHE, () => {});
    let failures = 0;
    const holding = pinnedPartsOnlyStore(opened.store).store;
    const store: PartStore = { ...holding, pin: (parts) => (failures-- > 0 ? Promise.reject(new Error('lost')) : holding.pin(parts)) };
    const root = freshRoot();
    await mountStoredDocument(root, { ...opened, store }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    await tableIn(root, 'relationships', []);
    root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
    await tableIn(root, 'relationships', []);
    const { focused, restore } = watchFocus(root.ownerDocument);
    failures = failTurn ? 1 : 0;
    fire(root.querySelector(ROW) as Element, 'keydown', 'ArrowUp');
    return { root, focused, restore };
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
    await mountStoredDocument(root, await openDocument(partsOf(await pageOf(MANY_ENDS, 20_000)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    await tableIn(root, 'relationships', []);
    root.querySelector<HTMLButtonElement>('button[data-role="page-next"]')?.click();
    root.querySelector<HTMLButtonElement>('button[data-role="columns-open"]')?.click();
    assert.notEqual(root.querySelector('[data-role="table-reading"]'), null);
    await tableIn(root, 'relationships', []);
    assert.notEqual(root.querySelector('[data-role="column-picker"]'), null);
  });

  it('gives its tabs the keys and the one tab stop of the table view', async () => {
    const root = freshRoot();
    await mountStoredDocument(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    const tabs = [...root.querySelectorAll<HTMLElement>('[data-role="tabs"] [role="tab"]')];
    assert.deepEqual(tabs.map((tab) => tab.getAttribute('tabindex')), TAB_IDS.map((id) => (id === 'document' ? '0' : '-1')));
  });

  it('shows the details of each element as the whole model does, marks its row, and keeps no part of them', async () => {
    const licenseTexts = { version: '3.28.0', texts: { MIT: 'the MIT text', 'Apache-2.0': 'the Apache text' } };
    let holds = 0;
    const root = await openStored(RICH, { licenseTexts, store: (store) => ({ ...store, async pin(parts) {
      const pin = await store.pin(parts);
      holds += 1;
      return { release() { pin.release(); holds -= 1; } };
    } }) });
    const detailsPanel = finder(root)('#details-panel');
    const seen: string[] = [];
    for (const tab of SHOWN_TABS) {
      await tableIn(root, tab, []);
      const pinsOfPage = holds;
      for (const { key, index } of new Map(tabRows(RICH, tab, null).map((row) => [row.index, row])).values()) {
        assert.ok(index !== null);
        detailsPanel.replaceChildren();
        const row = finder(root)(`${ROW}[data-key="${key}"]`);
        fire(row, 'click');
        await shownWhen(() => detailsPanel.children.length > 0);
        assert.equal(documentSections(detailsPanel), wholePanel(RICH, index, licenseTexts), `${tab} ${key}`);
        assert.equal(row.getAttribute('aria-selected'), 'true', key);
        seen.push(detailsPanel.innerHTML);
      }
      assert.equal(holds, pinsOfPage, tab);
    }
    await tableIn(root, 'document', []);
    detailsPanel.replaceChildren();
    fire(finder(root)('[data-role="document-details"]'), 'click');
    await shownWhen(() => detailsPanel.children.length > 0);
    assert.equal(documentSections(detailsPanel), wholePanel(RICH, graphOf(RICH).findIndex((obj) => obj['type'] === 'SpdxDocument'), licenseTexts), 'document');
    for (const role of ['listed-text', 'details-licenses', 'details-relationships', 'details-go-to']) assert.ok(seen.some((panel) => panel.includes(`data-role="${role}"`)), role);
  });

  it('shows the element of the last click once the read of an earlier one ends, and says that it reads', async () => {
    let gate: Promise<void> | null = null;
    const root = await openStored(sampleWith([rel('urn:r5', 'urn:tool', 'contains', ['urn:stray'])]), { partCharacters: 1, store: (store) => ({ parsed: store.parsed, async pin(parts) {
      await gate;
      return store.pin(parts);
    } }) });
    await tableIn(root, 'packages', []);
    const [firmware, library, tool] = [...root.querySelectorAll<HTMLElement>(ROW)].map((row) => row.dataset['key']);
    const click = (key: string | undefined): void => void fire(finder(root)(`${ROW}[data-key="${key}"]`), 'click');
    let pass = (): void => {};
    gate = new Promise((resolve) => { pass = resolve; });
    click(firmware);
    click(library);
    await settled();
    assert.equal(typeShown(root), '');
    pass();
    await shownWhen(() => typeShown(root) !== '');
    assert.equal(nameShown(root), 'library');
    await settled();
    assert.equal(nameShown(root), 'library');
    assert.deepEqual([...root.querySelectorAll<HTMLElement>(`${ROW}[aria-selected="true"]`)].map((row) => row.dataset['key']), [library]);

    gate = new Promise((resolve) => { pass = resolve; });
    click(tool);
    await new Promise((resolve) => setTimeout(resolve, 350));
    assert.equal(root.querySelector('[data-role="details-note"]')?.textContent, 'Reading the details of this element…');
    pass();
    await shownWhen(() => nameShown(root) === 'tool');
  });

  it('reads the first and the last of ten quick clicks, one after the other', async () => {
    const packages = Array.from({ length: 10 }, (_, at) => `urn:p${at}`);
    const elements = [...packages.map((id) => ({ type: 'software_Package', spdxId: id, name: id })), { type: 'software_File', spdxId: 'urn:f', name: 'f' }, ...packages.flatMap((id, at) => Array.from({ length: 5 }, (_, use) => rel(`urn:r${at}-${use}`, id, 'contains', ['urn:f'])))];
    let read = 0;
    let held = 0;
    let most = 0;
    let gate: Promise<void> | null = null;
    let pass = (): void => {};
    const root = await openStored(parseDocument(docOf(elements)), { partCharacters: 1, store: (store) => ({ parsed: store.parsed, async pin(parts) {
      const taken = [...parts];
      read += taken.length;
      held += taken.length;
      most = Math.max(most, held);
      await gate;
      const pin = await store.pin(taken);
      return { release() { pin.release(); held -= taken.length; } };
    } }) });
    await tableIn(root, 'packages', []);
    const ofPage = held;
    read = 0;
    most = 0;
    gate = new Promise((resolve) => { pass = resolve; });
    for (const row of root.querySelectorAll(ROW)) {
      fire(row, 'click');
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    pass();
    await shownWhen(() => nameShown(root) === 'urn:p9');
    await settled();
    // A read takes the 5 relationships of a package and then the file.
    assert.deepEqual({ read, most: most - ofPage, left: held - ofPage }, { read: 5 + 6, most: 6, left: 0 });
  });

  it('shows a related element that the user picks in the details', async () => {
    const root = await openStored(parseDocument(SAMPLE), { partCharacters: 1 });
    await tableIn(root, 'licenses', []);
    fire(finder(root)(ROW), 'click');
    await shownWhen(() => typeShown(root) !== '');
    assert.equal(nameShown(root), 'MIT');
    fire(finder(root)('[data-role="details-go-to"]'), 'click');
    await shownWhen(() => nameShown(root) !== 'MIT');
    assert.equal(nameShown(root), 'library');
  });

  it('says that the relations are not available when the page has no links, and shows the rest', async () => {
    const root = await openStored(parseDocument(SAMPLE), { links: null });
    await tableIn(root, 'packages', []);
    fire(finder(root)(ROW), 'click');
    await shownWhen(() => typeShown(root) !== '');
    assert.equal(nameShown(root), 'firmware');
    assert.match(finder(root)('[data-role="relationships-unavailable"]').textContent ?? '', /^The relationships of this element are not available/);
    assert.equal(root.querySelector('[data-role="details-relationships"], [data-role="details-go-to"]'), null);
  });

  it('does not read the relations of an element that need more parts than the page reads for one element', async () => {
    const named = (id: string, name = id) => ({ type: 'software_Package', spdxId: id, name });
    const uses = Array.from({ length: 300 }, (_, at) => rel(`urn:use${at}`, 'urn:x', 'contains', ['urn:y']));
    const users = Array.from({ length: 300 }, (_, at) => `urn:user${at}`);
    const cases: Record<string, { elements: Record<string, unknown>[]; row?: number }> = {
      'relationships, own element and far end in 64 parts': { elements: [named('urn:x'), named('urn:y'), ...uses.slice(0, 62)] },
      'many relationships': { elements: [named('urn:x'), named('urn:y'), ...uses] },
      'many relationships, at the later of two elements with one id': { elements: [named('urn:x'), named('urn:y'), named('urn:x', 'later'), ...uses], row: 2 },
      'many annotations': { elements: [named('urn:x'), ...users.map((id) => ({ type: 'Annotation', spdxId: id, annotationType: 'other', statement: 's', subject: 'urn:x' }))] },
      'few relationships with many far ends': { elements: [named('urn:x'), ...users.map((id) => ({ type: 'software_File', spdxId: id, name: id })), rel('urn:r', 'urn:x', 'contains', users)] },
    };
    const seen: Record<string, { read: number; unavailable: boolean }> = {};
    for (const [name, { elements, row = 0 }] of Object.entries(cases)) {
      const wanted = new Set<number>();
      const root = await openStored(parseDocument(docOf(elements)), { partCharacters: 1, store: (store) => ({ ...store, pin(asked) {
        const taken = [...asked];
        for (const part of taken) wanted.add(part);
        return store.pin(taken);
      } }) });
      await tableIn(root, 'packages', []);
      wanted.clear();
      fire([...root.querySelectorAll(ROW)][row] as Element, 'click');
      await shownWhen(() => typeShown(root) !== '');
      seen[name] = { read: wanted.size, unavailable: root.querySelector('[data-role="relationships-unavailable"]') !== null };
    }
    assert.deepEqual(seen, {
      'relationships, own element and far end in 64 parts': { read: 62, unavailable: false },
      'many relationships': { read: 0, unavailable: true },
      'many relationships, at the later of two elements with one id': { read: 0, unavailable: true },
      'many annotations': { read: 0, unavailable: true },
      'few relationships with many far ends': { read: 1, unavailable: true },
    });
  });

  it('keeps the focus in the panel after a move to a related element, also when its details cannot be read', async () => {
    let failures = 0;
    const root = await openStored(parseDocument(SAMPLE), { partCharacters: 1, store: (store) => ({ parsed: store.parsed, pin: (parts) => (failures-- > 0 ? Promise.reject(new Error('lost')) : store.pin(parts)) }) });
    await tableIn(root, 'licenses', []);
    const find = finder(root);
    const status = find('[data-role="details-note"]');
    const logged = console.error;
    console.error = () => {};
    const { focused, restore } = watchFocus(root.ownerDocument);
    const goToRelated = (): void => {
      find('[data-role="details-go-to"]').focus();
      fire(find('[data-role="details-go-to"]'), 'click');
    };
    try {
      fire(find(ROW), 'click');
      await shownWhen(() => nameShown(root) === 'MIT');
      assert.equal(status.textContent, '');
      goToRelated();
      await shownWhen(() => nameShown(root) === 'library');
      await settled();
      assert.equal(focused(), find('[data-role="details-go-to"]'));

      failures = 1;
      goToRelated();
      await settled();
      assert.match(status.textContent ?? '', /^The details of this element cannot be read/);
      assert.equal(find('[data-role="details-note"]'), status);
      assert.equal(focused(), find('#details-panel h2'));

      fire(find(ROW), 'click');
      await shownWhen(() => nameShown(root) === 'MIT');
      assert.equal(status.textContent, '');
    } finally {
      restore();
      console.error = logged;
    }
  });

  it('says once that the details cannot be read, and reads them again at the next click', async () => {
    let failures = 0;
    const root = await openStored(parseDocument(SAMPLE), { partCharacters: 1, store: (store) => ({ parsed: store.parsed, pin: (parts) => (failures-- > 0 ? Promise.reject(new Error('lost')) : store.pin(parts)) }) });
    await tableIn(root, 'packages', []);
    const logged = console.error;
    const errors: unknown[] = [];
    console.error = (error: unknown) => void errors.push(error);
    failures = 1;
    try {
      fire(finder(root)(ROW), 'click');
      await settled();
    } finally {
      console.error = logged;
    }
    assert.match(finder(root)('[data-role="details-note"]').textContent ?? '', /^The details of this element cannot be read/);
    assert.equal(errors.length, 1);
    fire(finder(root)(ROW), 'click');
    await shownWhen(() => typeShown(root) !== '');
    assert.equal(nameShown(root), 'firmware');
  });

  it('collapses the details and expands them for a double click on a cell', async () => {
    const root = await openStored(parseDocument(SAMPLE));
    await tableIn(root, 'packages', []);
    const shell = finder(root)('.shell');
    fire(finder(root)('[data-role="details-panel-collapse"]'), 'click');
    assert.equal(shell.dataset['collapsed'], 'on');
    fire(finder(root)(`.tabulator-tableholder ${cellSelector('id')}`), 'dblclick');
    assert.equal(shell.dataset['collapsed'], 'off');
    await shownWhen(() => typeShown(root) !== '');
  });

  it('focuses the field of a double click once the details are read, unless the user moved the focus on', async () => {
    let gate: Promise<void> | null = null;
    const root = await openStored(parseDocument(SAMPLE), { partCharacters: 1, store: (store) => ({ parsed: store.parsed, async pin(parts) {
      await gate;
      return store.pin(parts);
    } }) });
    await tableIn(root, 'packages', []);
    const find = finder(root);
    const { focused, restore } = watchFocus(root.ownerDocument);
    const cellOf = (key: string): HTMLElement => find(`${ROW}[data-key="${key}"] ${cellSelector('id')}`);
    const [first, second] = [...root.querySelectorAll<HTMLElement>(ROW)].map((row) => row.dataset['key'] ?? '');
    try {
      fire(cellOf(first ?? ''), 'dblclick');
      await shownWhen(() => typeShown(root) !== '');
      await settled();
      assert.equal(focused(), find('#details-panel [data-key="spdxId"]'));

      let pass = (): void => {};
      gate = new Promise((resolve) => { pass = resolve; });
      fire(cellOf(second ?? ''), 'dblclick');
      const search = find('[data-role="table-search"]');
      search.focus();
      pass();
      await shownWhen(() => nameShown(root) === 'library');
      await settled();
      assert.equal(focused(), search);
    } finally {
      restore();
    }
  });

  it('says that a view is not available yet when the user sorts, filters, or searches', async () => {
    const root = freshRoot();
    await mountStoredDocument(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    const find = finder(root);
    const acts: Record<string, () => void> = {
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
    };
    for (const [name, act] of Object.entries(acts)) {
      await tableIn(root, 'document', []);
      await tableIn(root, 'packages', []);
      assert.doesNotMatch(find('.large-notice').textContent ?? '', /This view/, name);
      act();
      assert.match(find('.large-notice').textContent ?? '', /^This is not available for a document of this size\.$/, name);
    }
  });

  it('copies a cell from the row menu, which offers no paste, no new row and no delete, and says whether the browser allowed the copy', async () => {
    const root = freshRoot();
    const owner = root.ownerDocument;
    await mountStoredDocument(root, await openDocument(partsOf(html), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    await tableIn(root, 'files', []);
    const cell = finder(root)(`.tabulator-tableholder ${cellSelector('id')}`);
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
    await mountStoredDocument(root, await openDocument(partsOf(await pageOf(doc, 1)), CACHE, () => {}), { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    assert.equal(root.querySelector('[data-role="document-tab"]')?.textContent, panelText(doc));
  });

  it('keeps the tab counts and says so when the Document panel cannot be read', async () => {
    const opened = await openDocument(partsOf(html), CACHE, () => {});
    const root = freshRoot();
    const errors: unknown[] = [];
    const logged = console.error;
    console.error = (error: unknown) => void errors.push(error);
    try {
      await mountStoredDocument(root, { ...opened, store: { parsed: () => undefined, pin: () => Promise.reject(new Error('lost')) } }, { lang: 'en', diff: false, layout: DEFAULT_LAYOUT, grid: mountPlainGrid });
    } finally {
      console.error = logged;
    }
    assert.equal(root.querySelector('#tab-packages .tab-count')?.textContent, String(tabCounts(RICH, null).packages));
    assert.match(root.querySelector('.large-notice')?.textContent ?? '', /^The Document tab cannot show this document/);
    assert.equal(root.querySelector('[data-role="document-tab"]')?.textContent, '');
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
