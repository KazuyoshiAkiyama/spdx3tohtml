import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { parseOpenVex } from '../src/model/openvex.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from './support/mount.ts';
import type { GraphSelectOrigin } from '../src/app/graph-binding.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { fixture } from './fixture.ts';
import { fakeHistory, type FakeHistory } from './support/fake-history.ts';
import { largeGraph } from './support/large-graph.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, openableDialogs, pageParts, finder } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

function rel(id: string, from: string, relationshipType: string, to: string[]): Record<string, unknown> {
  return { type: 'Relationship', spdxId: id, from, relationshipType, to };
}

const SAMPLE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'sample document', rootElement: ['urn:fw'] },
    { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
    { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware', suppliedBy: 'urn:ann' },
    { type: 'software_Package', spdxId: 'urn:lib', name: 'library' },
    { type: 'software_Package', spdxId: 'urn:tool', name: 'tool' },
    { type: 'software_File', spdxId: 'urn:fw-file', name: 'boot.bin' },
    { type: 'software_File', spdxId: 'urn:lib-file', name: 'lib.c' },
    rel('urn:r1', 'urn:fw', 'contains', ['urn:fw-file']),
    rel('urn:r2', 'urn:lib', 'contains', ['urn:lib-file']),
  ],
});

const FILE_NAME_IS_A_NUMBER = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'sample document', rootElement: ['urn:fw'] },
    { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware' },
    { type: 'software_File', spdxId: 'urn:bad-file', name: 5 },
    { type: 'software_File', spdxId: 'urn:good-file', name: 'good.c' },
  ],
});

function open(source: string = SAMPLE, initial = '', extra: Partial<MountOptions> = {}, reloadOf?: FakeHistory) {
  const past = reloadOf ?? fakeHistory(initial);
  const document = globalThis.document;
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  const root = freshRoot();
  const seen: GraphElements[] = [];
  let shownPicks: number[] = [];
  let pick: (index: number | null, origin: GraphSelectOrigin) => void = () => undefined;
  const mounted = mount({
    root,
    document: parseDocument(source),
    parts: pageParts(),
    searchDelay: 0,
    nav: past.host,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: (_container, elements, _layout, select) => {
      seen.push(elements);
      pick = select;
      return fakeGraph({
        update(next) {
          seen.push(next);
        },
        show(indexes) {
          shownPicks = [...indexes];
        },
      });
    },
    ...extra,
  });
  const find = finder(root);
  const fire = (target: Element, type: string, key?: string): void => {
    const event = new view.Event(type, { bubbles: type !== 'focus', cancelable: true });
    if (key !== undefined) Object.defineProperty(event, 'key', { value: key });
    target.dispatchEvent(event);
  };
  const click = (selector: string): void => fire(find(selector), 'click');
  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(ROW)];
  const rowWhere = (column: string, name: string, other?: [string, string]): HTMLElement => {
    const cellText = (item: HTMLElement, id: string): string | undefined => item.querySelector(cellSelector(id))?.textContent ?? undefined;
    const found = rows().find((item) => cellText(item, column) === name && (other === undefined || cellText(item, other[0])?.endsWith(other[1]) === true));
    assert.ok(found, name);
    return found;
  };
  openableDialogs(root);
  return {
    root, mounted, past, find, fire, click, rowWhere,
    row: (name: string): HTMLElement => rowWhere('name', name),
    tab: (id: string): void => click(`button[data-role="tab"][data-tab="${id}"]`),
    choose: (name: string): void => fire(rowWhere('name', name), 'click'),
    pick: (id: string | null, origin: GraphSelectOrigin): void => pick(id === null ? null : graphOf(mounted.getDocument()).findIndex((obj) => obj['spdxId'] === id), origin),
    drawn: (): string[] => (seen.at(-1)?.nodes ?? []).map((node) => node.data.label).sort(),
    picks: (): string[] => shownPicks.map((index) => String(graphOf(mounted.getDocument())[index]?.['spdxId'])),
    names: (): string[] => rows().map((item) => item.querySelector(cellSelector('name'))?.textContent ?? ''),
    steps: (): (string | null)[] => [...root.querySelectorAll('#graph-view [data-role="breadcrumb-step"]')].map((step) => step.textContent),
    scope: (): string | null => root.querySelector('#graph-view [data-role="scope-chip"]')?.textContent ?? null,
    screen: () => ({
      tab: root.querySelector('button[data-role="tab"][aria-selected="true"]')?.getAttribute('data-tab') ?? null,
      page: root.querySelector('.shell')?.getAttribute('data-shown-view') ?? null,
      inspected: root.querySelector<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]')?.value ?? '',
    }),
    search(value: string): void {
      const input = find<HTMLInputElement>('input[data-role="search"]');
      input.value = value;
      fire(input, 'input');
    },
  };
}

type Page = ReturnType<typeof open>;

// The history and the location of a browser, on the window of the tests. `draw` runs what waits for the drawing.
function browserWindow(t: TestContext, { isSrcdoc = false } = {}) {
  const view = globalThis.document.defaultView;
  assert.ok(view);
  const entries: { hash: string; state: unknown }[] = [{ hash: '', state: null }];
  const work: (() => void)[] = [];
  const loaded: string[] = [];
  let at = 0;
  const shown = () => entries[at] ?? assert.fail('no entry');
  const visit = (to: number): void => {
    at = to;
    for (const type of ['popstate', 'hashchange']) view.dispatchEvent(new view.Event(type));
  };
  const type = (hash: string): void => {
    entries.splice(at + 1, Infinity, { hash, state: null });
    visit(at + 1);
  };
  const write = (isPush: boolean) => (state: unknown, _title: string, url?: string): void => {
    if (isSrcdoc && url !== undefined) throw new DOMException('denied', 'SecurityError');
    const hash = url === undefined ? shown().hash : url === '#' ? '' : url;
    if (isPush) at += 1;
    entries.splice(at, isPush ? Infinity : 1, { hash, state: structuredClone(state) });
  };
  const fakes = {
    history: { get state() { return shown().state; }, pushState: write(true), replaceState: write(false), go: (delta: number) => visit(at + delta) },
    location: { get hash() { return shown().hash; }, set hash(hash: string) { type(hash); }, replace: (url: string) => void loaded.push(url) },
  };
  for (const [name, value] of Object.entries(fakes)) Object.defineProperty(view, name, { value, configurable: true });
  t.after(() => {
    for (const name of Object.keys(fakes)) Reflect.deleteProperty(view, name);
  });
  return {
    loaded, type,
    loseState: (): void => { shown().state = null; },
    hash: (): string => shown().hash,
    go: (delta: number): void => visit(at + delta),
    draw: (): void => work.splice(0).forEach((run) => run()),
    schedule: { soon() {}, afterPaint: (run: () => void) => void work.push(run) },
  };
}

function filterSupplier(page: Page): void {
  page.click('button[data-role="column-filter"][data-filter-column="supplier"]');
  const blank = page.find<HTMLInputElement>('[data-role="filter-popup"] input[data-role="filter-value"][data-value=""]');
  blank.checked = false;
  page.fire(blank, 'change');
  page.fire(page.find('[data-role="filter-popup"]'), 'submit');
}

function openPackageGraph(page: Page, name: string): void {
  page.fire(page.row(name), 'contextmenu');
  page.click('button[data-role="menu-package-graph"]');
}

function goToIssue(page: Page, text: string): void {
  const issue = [...page.root.querySelectorAll<HTMLElement>('#validation button[data-role="issue"]')].find((item) => item.textContent?.includes(text));
  assert.ok(issue, text);
  page.fire(issue, 'click');
}

function title(page: Page): string | null | undefined {
  return page.root.querySelector('[data-role="popup-title"]')?.textContent;
}

function typeFilter(page: Page, value: string): void {
  const type = page.find<HTMLSelectElement>('select[data-role="type-filter"]');
  const option = [...type.options].find((item) => item.value === value);
  assert.ok(option, value);
  option.selected = true;
  page.fire(type, 'change');
}

describe('Back and Forward between the screens', () => {
  it('has the entry of the graph before the first graph is drawn', () => {
    const page = open(SAMPLE, '', { schedule: { soon() {}, afterPaint() {} } });
    page.click('button[data-role="graph-view"]');
    assert.match(page.past.host.hash(), /page=graph/);
  });

  it('has the entry of a chosen row before the table is drawn, so that a quick Back goes back one step', () => {
    const page = open(SAMPLE, '', { schedule: { soon() {}, afterPaint() {} } });
    page.tab('files');
    page.choose('lib.c');
    page.tab('packages');
    page.past.back();
    assert.deepEqual(page.screen(), { tab: 'files', page: 'table', inspected: 'lib.c' });
  });

  describe('with a filter whose address is long', () => {
    const files = Array.from({ length: 10 }, (_, at) => ({ type: 'software_File', spdxId: `urn:${at}`, name: `${'folder/'.repeat(500)}${at}.c` }));
    const source = JSON.stringify({ '@graph': [{ type: 'software_File', spdxId: 'urn:other', name: 'a.c' }, ...files] });
    const total = (page: Page): string | null => page.find('[data-role="table-shown"]').textContent;
    function openFiltered(t: TestContext, options?: { isSrcdoc: boolean }) {
      const browser = browserWindow(t, options);
      const load = (): Page => open(source, '', { nav: undefined, schedule: browser.schedule });
      const page = load();
      page.tab('files');
      const whole = total(page);
      page.click('button[data-role="column-filter"][data-filter-column="name"]');
      const other = page.find<HTMLInputElement>('[data-role="filter-popup"] input[data-role="filter-value"][data-value="a.c"]');
      other.checked = false;
      page.fire(other, 'change');
      page.fire(page.find('[data-role="filter-popup"]'), 'submit');
      const filtered = total(page);
      assert.notEqual(filtered, whole);
      return { browser, load, page, whole, filtered };
    }

    it('goes back one step before the drawing, and forward to the filter and its address', (t) => {
      const { browser, page, whole, filtered } = openFiltered(t);
      browser.go(-1);
      browser.draw();
      assert.deepEqual([page.screen().tab, total(page), browser.hash()], ['files', whole, '#tab=files']);
      browser.go(1);
      assert.equal(total(page), filtered);
      browser.draw();
      assert.match(browser.hash(), /^#tab=files&f=/);
    });

    it('opens an address that the user types after a quick Back', (t) => {
      const { browser, page } = openFiltered(t);
      browser.go(-1);
      browser.type('#tab=licenses');
      browser.draw();
      assert.deepEqual([page.screen().tab, browser.hash()], ['licenses', '#tab=licenses']);
    });

    it('goes forward to the filter after a quick Back and a reload', (t) => {
      const { browser, load, filtered } = openFiltered(t);
      browser.go(-1);
      const page = load();
      browser.go(1);
      assert.equal(total(page), filtered);
    });

    it('opens the rest of the screen when a quick reload loses the state', (t) => {
      const { browser, load } = openFiltered(t);
      browser.loseState();
      assert.equal(load().screen().tab, 'files');
    });

    it('stays in a frame whose address cannot change, as one of srcdoc', (t) => {
      const { browser, page, whole, filtered } = openFiltered(t, { isSrcdoc: true });
      browser.draw();
      assert.deepEqual([browser.loaded, total(page)], [[], filtered]);
      browser.go(-1);
      assert.equal(total(page), whole);
    });
  });

  it('marks the chosen one of several rows after a reload in the graph, and after a jump to the graph', () => {
    const affects = (id: string, to: string) => ({ ...rel(id, 'urn:cve', 'affects', [to]), type: 'security_VexAffectedVulnAssessmentRelationship' });
    const source = JSON.stringify({ '@graph': [
      { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware' }, { type: 'software_Package', spdxId: 'urn:lib', name: 'library' }, { type: 'security_Vulnerability', spdxId: 'urn:cve', name: 'CVE-1' },
      affects('urn:v1', 'urn:fw'), affects('urn:v2', 'urn:lib'),
    ] });
    const marked = (page: Page): string | undefined => page.root.querySelector<HTMLElement>(`${ROW}[aria-selected="true"]`)?.dataset['key'];
    const page = open(source);
    page.tab('vulnerabilities');
    const [first, second] = page.root.querySelectorAll(ROW);
    assert.ok(first && second);
    page.fire(first, 'click');
    page.fire(second, 'click');
    const chosen = marked(page);
    page.click('button[data-role="graph-view"]');
    page.past.go(page.past.at() - 2);
    assert.notEqual(marked(page), chosen);
    page.past.go(page.past.at() + 2);
    page.click('button[data-role="table-view"]');
    assert.equal(marked(page), chosen, 'after a jump');
    page.past.back();
    const again = open(source, '', {}, page.past);
    again.click('button[data-role="table-view"]');
    assert.equal(marked(again), chosen, 'after a reload');
  });

  it('keeps the chosen row of an element with several rows through its neighbors', () => {
    const affects = (id: string, to: string) => ({ ...rel(id, 'urn:cve', 'affects', [to]), type: 'security_VexAffectedVulnAssessmentRelationship' });
    const page = open(JSON.stringify({ '@graph': [
      { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware' }, { type: 'software_Package', spdxId: 'urn:lib', name: 'library' },
      { type: 'security_Vulnerability', spdxId: 'urn:cve', name: 'CVE-1' }, affects('urn:v1', 'urn:fw'), affects('urn:v2', 'urn:lib'),
    ] }));
    const marked = (): (string | undefined)[] => [...page.root.querySelectorAll<HTMLElement>(`${ROW}[aria-selected="true"]`)].map((row) => row.dataset['key']);
    page.tab('vulnerabilities');
    page.fire(page.root.querySelectorAll(ROW)[1]!, 'click');
    const chosen = marked();
    assert.equal(chosen.length, 1);
    page.click('[data-role="show-neighbors"]');
    page.click('button[data-role="table-view"]');
    assert.deepEqual(marked(), chosen);
  });

  it('moves back and forward over a tab, a selected row, and the Table and Graph switch', () => {
    const page = open();
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: '' });
    page.tab('files');
    page.choose('lib.c');
    page.click('button[data-role="graph-view"]');
    const last = page.screen();
    assert.deepEqual(last, { tab: 'files', page: 'graph', inspected: 'lib.c' });
    assert.deepEqual(page.past.entries, ['', '#tab=files', '#tab=files&el=urn%3Alib-file', '#page=graph&tab=files&el=urn%3Alib-file']);

    page.past.back();
    assert.deepEqual(page.screen(), { tab: 'files', page: 'table', inspected: 'lib.c' });
    page.past.back();
    assert.deepEqual(page.screen(), { tab: 'files', page: 'table', inspected: '' });
    page.past.back();
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: '' });
    assert.equal(page.past.at(), 0);

    page.past.forward();
    assert.deepEqual(page.screen(), { tab: 'files', page: 'table', inspected: '' });
    page.past.forward();
    page.past.forward();
    assert.deepEqual(page.screen(), last);
    assert.equal(page.past.entries.length, 4, 'going through the history adds no entry');
  });

  it('puts the screen in the hash, and nothing in the hash for the start screen', () => {
    const page = open();
    assert.equal(page.past.host.hash(), '');
    page.tab('files');
    page.choose('boot.bin');
    assert.equal(page.past.host.hash(), '#tab=files&el=urn%3Afw-file');
    page.tab('packages');
    assert.equal(page.past.host.hash(), '#el=urn%3Afw-file');
  });

  it('goes back over a column filter, and forward again', () => {
    const page = open();
    filterSupplier(page);
    assert.deepEqual(page.names(), ['firmware']);
    assert.equal(page.past.entries.length, 2);
    page.past.back();
    assert.deepEqual(page.names(), ['firmware', 'library', 'tool']);
    page.past.forward();
    assert.deepEqual(page.names(), ['firmware']);
    page.click('[data-role="filters-clear"]');
    assert.equal(page.past.entries.length, 3);
    page.past.back();
    assert.deepEqual(page.names(), ['firmware']);
  });

  it('goes back over a type filter of the graph', () => {
    const page = open(SAMPLE, '', { page: 'graph' });
    typeFilter(page, 'software_File');
    assert.equal(page.drawn().includes('tool'), false, 'the filter keeps the files and what touches them');
    assert.equal(page.past.entries.length, 2);
    assert.match(page.past.host.hash(), /type=software_File/);
    page.past.back();
    assert.equal(page.drawn().includes('tool'), true);
    page.past.forward();
    assert.equal(page.drawn().includes('tool'), false);
  });

  it('makes one entry of a move to a validation issue, and goes back to the screen before it', () => {
    const page = open(FILE_NAME_IS_A_NUMBER);
    goToIssue(page, 'name must be string');
    assert.equal(page.screen().tab, 'files');
    assert.equal(page.past.entries.length, 2);
    page.past.back();
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: '' });
    page.past.forward();
    assert.equal(page.screen().tab, 'files');
    assert.ok(page.root.querySelector(`${ROW}[aria-selected="true"]`));
  });

  it('undoes a move to a validation issue that leaves the package scope back to the scope and the selection before it, in the graph view and the table view', () => {
    const outside = JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'sample document', rootElement: ['urn:fw'] },
        { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware' },
        { type: 'software_Package', spdxId: 'urn:lib', name: 'library' },
        { type: 'software_File', spdxId: 'urn:bad-file', name: 5 },
        { type: 'software_File', spdxId: 'urn:lib-file', name: 'lib.c' },
        rel('urn:r1', 'urn:fw', 'contains', ['urn:bad-file']),
        rel('urn:r2', 'urn:lib', 'contains', ['urn:lib-file']),
      ],
    });
    const goToAndUndo = (page: Page): void => {
      goToIssue(page, 'name must be string');
      assert.doesNotMatch(page.past.host.hash(), /scope=/);
      assert.match(page.past.host.hash(), /el=urn%3Abad-file/);
      page.click('button[data-role="mode-edit"]');
      page.click('button[data-role="undo"]');
      assert.match(page.past.host.hash(), /scope=urn%3Alib/);
      assert.match(page.past.host.hash(), /el=urn%3Alib-file/);
      assert.equal(page.screen().inspected, 'lib.c');
    };
    const graph = open(outside);
    openPackageGraph(graph, 'library');
    graph.pick('urn:lib-file', 'node');
    goToAndUndo(graph);
    assert.equal(graph.scope(), 'Scope: library×');

    const table = open(outside, '#scope=urn%3Alib&tab=files');
    table.choose('lib.c');
    goToAndUndo(table);
    assert.equal(table.screen().page, 'table');
  });

  it('undoes a move to a validation issue that pins a node that the depth hides in one step', () => {
    const page = open(largeGraph([{ type: 'software_File', spdxId: 'bad-file', name: 5 }, rel('bad-rel', 'urn:pkg-9', 'contains', ['bad-file'])]), '', { page: 'graph' });
    assert.equal(page.drawn().length, 71);
    page.pick('urn:pkg-3', 'node');
    goToIssue(page, 'name must be string');
    assert.equal(page.drawn().includes('bad-file'), true);
    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.equal(page.drawn().includes('bad-file'), false);
    assert.equal(page.screen().inspected, 'pkg-3');
  });

  it('pins the node of a move made where the depth limit is off, so the simplified graph with no filter draws it, and one Undo takes the pin away', () => {
    const source = largeGraph([{ type: 'software_File', spdxId: 'bad-file', name: 5 }, rel('bad-rel', 'urn:pkg-9', 'contains', ['bad-file'])]);
    const contexts: [string, (page: Page) => void, (page: Page) => void][] = [
      ['the full graph', (page) => page.click('button[data-role="graph-full"]'), (page) => page.click('button[data-role="graph-simplified"]')],
      ['a search', (page) => page.search('bad-file'), (page) => page.search('')],
      ['a type filter', (page) => typeFilter(page, 'software_File'), (page) => typeFilter(page, '')],
      ['a neighbor graph', (page) => page.click('#details-panel button[data-role="show-neighbors"]'), (page) => page.click('[data-role="breadcrumb-root"]')],
    ];
    for (const [context, enter, leave] of contexts) {
      const page = open(source, '', { page: 'graph' });
      page.pick('urn:pkg-9', 'node');
      enter(page);
      goToIssue(page, 'name must be string');
      leave(page);
      assert.equal(page.drawn().includes('bad-file'), true, context);
    }

    const page = open(source, '', { page: 'graph' });
    page.pick('urn:pkg-3', 'node');
    page.click('button[data-role="graph-full"]');
    goToIssue(page, 'name must be string');
    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.equal(page.find('button[data-role="graph-full"]').getAttribute('aria-pressed'), 'true', 'the Undo takes back only the move');
    assert.equal(page.screen().inspected, 'pkg-3');
    page.click('button[data-role="graph-simplified"]');
    assert.equal(page.drawn().includes('bad-file'), false, 'one Undo takes the pin away');
  });

  it('adds no Undo step for a move to an element that the simplified graph does not draw while an expansion exists', () => {
    const page = open(largeGraph([{ ...rel('bad-rel', 'urn:pkg-9', 'contains', ['urn:nowhere']), name: 5 }]), '', { page: 'graph' });
    page.pick('urn:pkg-3', 'node');
    page.click('button[data-role="popup-expand"]');
    assert.equal(page.drawn().length, 91);
    goToIssue(page, 'name must be string');
    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.equal(page.drawn().length, 71, 'the one Undo takes back the Expand');
  });

  it('makes an entry of a click on the background of the graph that clears the selection, and none of a pick of the box select', () => {
    const page = open(SAMPLE, '', { page: 'graph' });
    page.pick('urn:lib', 'node');
    assert.equal(page.past.entries.length, 2);
    page.pick(null, 'background');
    assert.equal(page.past.entries.length, 3);
    assert.equal(page.screen().inspected, '');
    page.past.back();
    assert.equal(page.screen().inspected, 'library');

    const box = page.find<HTMLInputElement>('input[data-role="box-select"]');
    box.checked = true;
    page.fire(box, 'change');
    page.pick('urn:tool', 'node');
    assert.equal(page.past.entries.length, 3);
  });
});

describe('Back and Forward over the scope and the breadcrumb of the graph', () => {
  it('goes back over the package graph of a package, and forward again, with the way back to the table each time', () => {
    const page = open();
    openPackageGraph(page, 'library');
    assert.equal(page.scope(), 'Scope: library×');
    assert.ok(page.root.querySelector('#graph-view button[data-role="graph-return"]'));
    assert.match(page.past.host.hash(), /page=graph.*scope=urn%3Alib.*from=table/);
    const scoped = page.drawn();

    page.past.back();
    assert.equal(page.screen().page, 'table');
    assert.equal(page.scope(), null);
    page.past.forward();
    assert.equal(page.screen().page, 'graph');
    assert.equal(page.scope(), 'Scope: library×');
    assert.deepEqual(page.drawn(), scoped);

    page.click('#graph-view button[data-role="graph-return"]');
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: 'library' });
    assert.equal(page.scope(), null);
    assert.equal(page.past.entries.length, 3);
  });

  it('keeps the way back to the table of a package graph over a reload', () => {
    const page = open();
    openPackageGraph(page, 'library');
    const reloaded = open(SAMPLE, '', {}, page.past);
    assert.equal(reloaded.scope(), 'Scope: library×');
    assert.ok(reloaded.root.querySelector('#graph-view button[data-role="graph-return"]'));
    reloaded.click('#graph-view button[data-role="graph-return"]');
    assert.deepEqual(reloaded.screen(), { tab: 'packages', page: 'table', inspected: 'library' });
    assert.equal(reloaded.scope(), null);
    reloaded.past.back();
    assert.equal(reloaded.screen().page, 'graph');
    assert.ok(reloaded.root.querySelector('#graph-view button[data-role="graph-return"]'));
  });

  it('goes back to the tab of the hash from a package graph that a link opens', () => {
    const page = open(SAMPLE, '#page=graph&tab=files&scope=urn%3Alib&from=table');
    assert.equal(page.scope(), 'Scope: library×');
    page.click('#graph-view button[data-role="graph-return"]');
    assert.equal(page.screen().page, 'table');
    assert.equal(page.screen().tab, 'files');
    assert.deepEqual(page.names(), ['boot.bin', 'lib.c']);
  });

  it('shows no way back to the table for a scope that the scope menu chose, and none for a scope that the document lacks', () => {
    const page = open();
    page.fire(page.row('library'), 'contextmenu');
    page.click('button[data-role="menu-scope"]');
    page.click('button[data-role="graph-view"]');
    assert.equal(page.scope(), 'Scope: library×');
    assert.equal(page.root.querySelector('#graph-view button[data-role="graph-return"]'), null);
    assert.doesNotMatch(page.past.host.hash(), /from=/);
    const reloaded = open(SAMPLE, '', {}, page.past);
    assert.equal(reloaded.root.querySelector('#graph-view button[data-role="graph-return"]'), null);

    const gone = open(SAMPLE, '#page=graph&scope=urn%3Agone&from=table');
    assert.equal(gone.scope(), null);
    assert.equal(gone.root.querySelector('#graph-view button[data-role="graph-return"]'), null);
    assert.equal(gone.past.host.hash(), '#page=graph');
  });

  it('keeps the scope of the table over Back, Forward, and Back from a package graph that the scoped table opened', () => {
    const page = open();
    page.fire(page.row('firmware'), 'contextmenu');
    page.click('button[data-role="menu-scope"]');
    const scoped = page.past.host.hash();
    assert.equal(scoped, '#scope=urn%3Afw');
    openPackageGraph(page, 'firmware');
    page.past.back();
    page.past.forward();
    assert.ok(page.root.querySelector('#graph-view button[data-role="graph-return"]'));
    page.past.back();
    assert.equal(page.screen().page, 'table');
    assert.equal(page.past.host.hash(), scoped);
    page.tab('files');
    assert.deepEqual(page.names(), ['boot.bin']);
  });

  it('goes back to the table with no scope from a package graph that a reload opened, though a scoped table opened it', () => {
    const page = open();
    page.fire(page.row('firmware'), 'contextmenu');
    page.click('button[data-role="menu-scope"]');
    openPackageGraph(page, 'library');
    const reloaded = open(SAMPLE, '', {}, page.past);
    reloaded.click('#graph-view button[data-role="graph-return"]');
    assert.deepEqual(reloaded.screen(), { tab: 'packages', page: 'table', inspected: 'library' });
    assert.equal(reloaded.past.host.hash(), '#el=urn%3Alib');
  });

  it('keeps the way back to the table of the graph that the name of a file opened over a reload', () => {
    const page = open();
    page.tab('files');
    page.fire(page.row('lib.c').querySelector('button[data-role="package-graph"]') ?? page.root, 'click');
    assert.equal(page.scope(), 'Scope: lib.c×');
    const reloaded = open(SAMPLE, '', {}, page.past);
    reloaded.click('#graph-view button[data-role="graph-return"]');
    assert.deepEqual(reloaded.screen(), { tab: 'files', page: 'table', inspected: 'lib.c' });
  });

  it('writes no way back to the table on a page that has only the table', () => {
    const page = open(SAMPLE, '#page=graph&scope=urn%3Alib&from=table', { parts: pageParts({ view: 'table' }) });
    assert.equal(page.past.host.hash(), '#scope=urn%3Alib');
  });

  it('goes back over the neighbor graph of an element, and forward again', () => {
    const page = open();
    page.choose('firmware');
    page.click('#details-panel button[data-role="show-neighbors"]');
    assert.equal(page.screen().page, 'graph');
    assert.deepEqual(page.steps(), ['firmware']);
    assert.match(page.past.host.hash(), /trail=urn%3Afw/);
    const opened = page.drawn();

    page.past.back();
    assert.equal(page.screen().page, 'table');
    assert.deepEqual(page.steps(), []);
    page.past.forward();
    assert.equal(page.screen().page, 'graph');
    assert.deepEqual(page.steps(), ['firmware']);
    assert.deepEqual(page.drawn(), opened);
  });

  it('drops an element of the scope or the breadcrumb that the document no longer has', () => {
    const page = open();
    page.tab('files');
    page.past.typed('#page=graph&scope=urn%3Agone&trail=urn%3Anobody&trail=urn%3Afw');
    assert.equal(page.scope(), null);
    assert.deepEqual(page.steps(), ['firmware']);
    assert.equal(page.past.host.hash(), '#page=graph&trail=urn%3Afw');
  });

  it('tells apart the rows of one vulnerability that the Vulnerabilities tab shows, by the row in the hash', () => {
    const vex = ['vendor.openvex.json', 'distributor.openvex.json'].flatMap((name) => parseOpenVex(fixture(`vex/${name}`), name));
    const page = open(fixture('vex/sbom.spdx.json'), '', { vex, parts: pageParts({ vex: JSON.stringify(vex) }) });
    page.tab('vulnerabilities');
    const first = (): HTMLElement => page.rowWhere('vulnerability', 'CVE-2026-1001', ['product', 'alpha']);
    const second = (): HTMLElement => page.rowWhere('vulnerability', 'CVE-2026-1001', ['product', 'beta']);
    page.fire(first(), 'click');
    page.fire(second(), 'click');
    assert.equal(page.past.entries.length, 4);
    assert.equal(second().getAttribute('aria-selected'), 'true');
    assert.equal(first().getAttribute('aria-selected'), null);

    page.past.back();
    assert.equal(first().getAttribute('aria-selected'), 'true');
    assert.equal(second().getAttribute('aria-selected'), null);
    page.past.forward();
    assert.equal(second().getAttribute('aria-selected'), 'true');
  });
});

describe('Back and Forward over Collapse and a move to a referencing element in the graph', () => {
  const shown = (page: Page, label: string): boolean => page.drawn().includes(label);

  it('leaves a collapse as it is over Back and Forward, and Undo still brings the expansion back', () => {
    const page = open(largeGraph(), '', { page: 'graph' });
    page.pick('urn:pkg-3', 'node');
    page.click('button[data-role="popup-expand"]');
    page.pick('urn:file-3-2', 'node');
    page.pick('urn:pkg-3', 'node');
    page.click('button[data-role="popup-collapse"]');
    assert.equal(page.drawn().length, 71);
    page.pick('urn:pkg-5', 'node');

    page.past.back();
    assert.equal(page.drawn().length, 71, 'Back does not undo the collapse');
    assert.equal(title(page), 'pkg-3');
    page.past.back();
    assert.equal(shown(page, 'file-3-2'), true, 'Back to a node that the collapse hid shows it again');
    assert.equal(page.drawn().length, 72);
    page.past.forward();
    page.past.forward();
    assert.equal(title(page), 'pkg-5');

    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.equal(shown(page, 'file-3-5'), true, 'Undo brings back the collapsed expansion');
  });

  it('collapses a node that Back visited while an expansion showed it, also when the node has an arrow to a drawn node, and takes the hidden nodes out of the box selection', () => {
    const page = open(largeGraph([rel('urn:uses-3-2', 'urn:pkg-5', 'dependsOn', ['urn:file-3-2'])]), '', { page: 'graph' });
    const before = page.drawn();
    page.pick('urn:pkg-3', 'node');
    page.click('button[data-role="popup-expand"]');
    assert.equal(shown(page, 'file-3-2'), true);
    page.pick('urn:file-3-2', 'node');
    page.pick('urn:pkg-5', 'node');
    page.past.back();
    assert.equal(title(page), 'file-3-2');
    page.pick('urn:pkg-3', 'node');
    page.click('button[data-role="popup-collapse"]');
    assert.deepEqual(page.drawn(), before, 'the arrow from pkg-5 does not keep file-3-2');

    page.click('button[data-role="popup-expand"]');
    const box = page.find<HTMLInputElement>('input[data-role="box-select"]');
    box.checked = true;
    page.fire(box, 'change');
    page.pick('urn:file-3-2', 'node');
    page.pick('urn:pkg-3', 'node');
    page.pick('urn:pkg-3', 'node');
    assert.deepEqual(page.picks(), ['urn:pkg-3', 'urn:file-3-2']);
    page.click('button[data-role="popup-collapse"]');
    assert.deepEqual(page.picks(), ['urn:pkg-3']);
  });

  it('collapses a node that a table row pinned and Expand opened, also over a node below it that Back visited', () => {
    const below = ['sub-0', 'sub-1'].flatMap((name) => [{ type: 'software_File', spdxId: `urn:${name}`, name }, rel(`urn:has-${name}`, 'urn:file-3-4', 'contains', [`urn:${name}`])]);
    const page = open(largeGraph(below));
    page.tab('files');
    page.search('file-3-4');
    page.choose('file-3-4');
    page.search('');
    page.click('button[data-role="graph-view"]');
    page.pick('urn:file-3-4', 'node');
    page.click('button[data-role="popup-expand"]');
    assert.equal(shown(page, 'sub-0'), true);
    page.pick('urn:sub-0', 'node');
    page.pick('urn:pkg-5', 'node');
    page.past.back();
    assert.equal(title(page), 'sub-0');
    page.pick('urn:file-3-4', 'node');
    page.click('button[data-role="popup-collapse"]');
    assert.equal(shown(page, 'sub-0'), false);
    assert.equal(shown(page, 'file-3-4'), true);
  });

  it('offers Collapse after an expand, which hides what the expand by any or one relationship showed and keeps a pinned node and the expansion of another node, in English and Japanese, with Undo and Redo', () => {
    const page = open(largeGraph());
    page.tab('files');
    page.search('file-3-4');
    page.choose('file-3-4');
    page.search('');
    page.click('button[data-role="graph-view"]');
    assert.equal(page.drawn().length, 72);
    page.pick('urn:pkg-3', 'node');
    assert.equal(page.root.querySelector('[data-role="popup-collapse"]'), null);
    page.click('button[data-role="popup-expand"]');
    assert.equal(page.drawn().length, 91);
    const collapse = page.find('button[data-role="popup-collapse"]');
    assert.equal(collapse.getAttribute('aria-label'), 'Collapse this node');
    assert.equal(collapse.getAttribute('title'), 'Collapse this node: hide the nodes that Expand showed from it');
    assert.ok(collapse.querySelector('svg'));
    assert.equal(collapse.textContent, '');

    page.pick('urn:pkg-5', 'node');
    const by = page.find<HTMLSelectElement>('select[data-role="popup-expand-type"]');
    by.querySelectorAll('option')[2]?.setAttribute('selected', '');
    page.fire(by, 'change');
    page.click('button[data-role="popup-expand"]');
    assert.equal(page.drawn().length, 96);
    page.click('button[data-role="popup-expand"]');
    assert.equal(page.drawn().length, 111);
    page.pick('urn:pkg-3', 'node');
    page.click('button[data-role="popup-collapse"]');
    assert.equal(page.drawn().length, 92);
    assert.equal(shown(page, 'file-3-4'), true, 'a pinned node stays');
    assert.equal(shown(page, 'file-3-5'), false);
    assert.equal(shown(page, 'file-5-0'), true, 'the expansion of another node stays');
    assert.equal(page.root.querySelector('[data-role="popup-collapse"]'), null);
    assert.equal(page.find('button[data-role="popup-expand"]').textContent, 'Expand +19');

    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.equal(page.drawn().length, 111);
    page.find('#details-panel button[data-role="details-collapse"]');
    page.click('button[data-role="redo"]');
    assert.equal(page.drawn().length, 92);
    page.pick('urn:pkg-5', 'node');
    page.click('#details-panel button[data-role="details-collapse"]');
    assert.equal(page.drawn().length, 72, 'Collapse takes back the expansion by one relationship and the one by any');

    page.click('button[data-role="mode-view"]');
    page.click('button[data-lang="ja"]');
    page.click('button[data-role="popup-expand"]');
    const japanese = page.find('button[data-role="popup-collapse"]');
    assert.equal(japanese.getAttribute('aria-label'), 'このノードを折りたたむ');
    assert.equal(japanese.getAttribute('title'), 'このノードを折りたたむ: このノードの展開で表示したノードを隠す');
  });

  it('offers no Collapse where the graph does not draw the expansion: in the full graph and under a type filter', () => {
    const page = open(largeGraph(), '', { page: 'graph' });
    const offered = (): boolean => page.root.querySelector('[data-role="popup-collapse"]') !== null;
    page.pick('urn:pkg-3', 'node');
    page.click('button[data-role="popup-expand"]');
    assert.equal(offered(), true);
    page.click('button[data-role="graph-full"]');
    assert.equal(title(page), 'pkg-3');
    assert.equal(offered(), false);
    page.click('button[data-role="graph-simplified"]');
    assert.equal(offered(), true);
    typeFilter(page, 'software_Package');
    assert.equal(title(page), 'pkg-3');
    assert.equal(offered(), false);
  });

  const choices = (page: ReturnType<typeof open>, where: 'popup' | 'details', arrow: string): string[] =>
    [...page.root.querySelectorAll(`select[data-role="${where}-go-to-choice"] option`)].map((option) => option.textContent ?? '').filter((entry) => entry.startsWith(arrow));
  const describes = { type: 'Relationship', spdxId: 'urn:describes-0', relationshipType: 'describes', from: 'urn:file-9-9', to: ['urn:pkg-0'] };
  it('goes to a referencing element that the depth hides, pins it as one Undo step, and Back selects the referenced element again', () => {
    const page = open(largeGraph([describes]), '', { page: 'graph' });
    assert.equal(page.drawn().length, 71);
    page.pick('urn:pkg-3', 'node');
    const goToButton = page.find('button[data-role="popup-go-to"]');
    assert.equal(goToButton.getAttribute('aria-label'), 'Go to the chosen related element');
    assert.equal(goToButton.getAttribute('title'), 'Go to the chosen related element: “Referenced by” lists the elements that refer to this element by a relationship, rootElement, or subject, and “References” lists the elements that this element refers to');
    assert.equal(goToButton.textContent, '');
    assert.deepEqual(choices(page, 'popup', '↖︎'), ['↖︎ dependsOn: pkg-0'], 'one referencing element still gets the list');
    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'pkg-0');
    assert.equal(page.drawn().length, 71);
    assert.deepEqual(choices(page, 'popup', '↖︎'), ['↖︎ describes: file-9-9', '↖︎ rootElement: doc']);

    assert.equal(shown(page, 'file-9-9'), false);
    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'file-9-9');
    assert.equal(shown(page, 'file-9-9'), true);
    assert.equal(page.drawn().length, 72);
    assert.match(page.past.host.hash(), /el=urn%3Afile-9-9/);

    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'pkg-9');
    assert.equal(page.find('button[data-role="popup-expand"]').textContent, 'Expand +19');
    page.click('button[data-role="popup-expand"]');
    assert.equal(page.drawn().length, 91);

    page.past.back();
    assert.equal(title(page), 'file-9-9');
    page.past.back();
    assert.equal(title(page), 'pkg-0');
    assert.equal(page.drawn().length, 91, 'Back leaves the pin and the expansion');
    page.past.forward();
    assert.equal(title(page), 'file-9-9');

    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.equal(page.drawn().length, 72);
    page.click('button[data-role="undo"]');
    assert.equal(shown(page, 'file-9-9'), false, 'Undo takes the pin of the referencing element away');
    page.click('button[data-role="redo"]');
    assert.equal(shown(page, 'file-9-9'), true);

    page.click('button[data-lang="ja"]');
    const japanese = page.find('#details-panel button[data-role="details-go-to"]');
    assert.equal(japanese.getAttribute('aria-label'), '選んだ関連要素へ移動');
    assert.equal(page.find('#details-panel select[data-role="details-go-to-choice"]').getAttribute('aria-label'), '移動先の関連要素');
  });

  it('chooses one of several referencing elements by its relationship and leaves a package scope that leaves that element out, which Back restores', () => {
    const page = open(largeGraph([
      describes,
      { ...describes, spdxId: 'urn:describes-1', from: 'urn:pkg-7', to: ['urn:pkg-3'] },
      { ...describes, spdxId: 'urn:describes-2', from: 'urn:pkg-7', to: ['urn:pkg-3', 'urn:pkg-4'] },
      { ...describes, spdxId: 'urn:describes-3', from: 'urn:dep-3', to: ['urn:pkg-3'] },
      { ...describes, spdxId: 'urn:describes-4', from: 'urn:gone', to: ['urn:pkg-3'] },
      { ...describes, spdxId: 'urn:describes-5', from: 'urn:pkg-3', to: ['urn:pkg-3'] },
      { type: 'Annotation', spdxId: 'urn:note', name: 'note', annotationType: 'other', subject: 'urn:pkg-3' },
    ]));
    openPackageGraph(page, 'pkg-3');
    assert.equal(page.scope(), 'Scope: pkg-3×');
    const scoped = page.drawn();
    page.pick('urn:pkg-3', 'node');
    const choice = page.find<HTMLSelectElement>('select[data-role="popup-go-to-choice"]');
    assert.equal(choice.getAttribute('aria-label'), 'Related element to go to');
    assert.deepEqual(choices(page, 'popup', '↖︎'), ['↖︎ dependsOn: pkg-0', '↖︎ describes: pkg-7', '↖︎ subject: note'], 'one entry for each element and type, and none for a relationship, a missing element, or the element itself');
    page.pick('urn:pkg-0', 'node');
    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'file-9-9');
    assert.equal(page.scope(), null);
    page.past.back();
    assert.equal(page.scope(), 'Scope: pkg-3×');
    assert.equal(title(page), 'pkg-0');
    assert.deepEqual(page.drawn(), scoped);

    page.pick('urn:pkg-3', 'node');
    const again = page.find<HTMLSelectElement>('select[data-role="popup-go-to-choice"]');
    again.querySelectorAll('option')[1]?.setAttribute('selected', '');
    page.fire(again, 'change');
    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'pkg-7');
  });

  it('undoes a move to a referencing element that leaves the package graph back to the scope and the referenced element', () => {
    const page = open(largeGraph([describes]));
    openPackageGraph(page, 'pkg-3');
    page.pick('urn:pkg-3', 'node');
    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'pkg-0');
    assert.equal(page.scope(), 'Scope: pkg-3×');
    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'file-9-9');
    assert.equal(page.scope(), null);
    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.equal(page.scope(), 'Scope: pkg-3×');
    assert.equal(page.screen().inspected, 'pkg-0');
  });

  it('adds no Undo step for a referencing element that an expansion already shows', () => {
    const page = open(largeGraph([describes]), '', { page: 'graph' });
    page.pick('urn:pkg-9', 'node');
    page.click('button[data-role="popup-expand"]');
    assert.equal(page.drawn().length, 91);
    page.pick('urn:pkg-0', 'node');
    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'file-9-9');
    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.equal(page.drawn().length, 71, 'the first Undo takes back the expansion');
  });

  it('undoes a move to a referencing element in the table view that leaves the package scope back to the scope and the referenced element', () => {
    const page = open(largeGraph([{ ...describes, from: 'urn:file-7-1', to: ['urn:file-3-4'] }]), '#scope=urn%3Apkg-3&tab=files');
    page.search('file-3-4');
    page.choose('file-3-4');
    const choice = page.find<HTMLSelectElement>('#details-panel select[data-role="details-go-to-choice"]');
    const other = [...choice.options].find((option) => option.textContent === '↖︎ describes: file-7-1');
    assert.ok(other);
    other.setAttribute('selected', '');
    page.fire(choice, 'change');
    page.click('#details-panel button[data-role="details-go-to"]');
    assert.equal(page.screen().inspected, 'file-7-1');
    assert.doesNotMatch(page.past.host.hash(), /scope=/);
    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.match(page.past.host.hash(), /scope=urn%3Apkg-3/);
    assert.match(page.past.host.hash(), /el=urn%3Afile-3-4/);
    assert.equal(page.screen().inspected, 'file-3-4');
  });

  it('goes to a referenced element by its icon, or by the choice of several, outside the drawn depth, as one Undo step', () => {
    const page = open(largeGraph([{ type: 'Annotation', spdxId: 'urn:note', name: 'note', annotationType: 'other', subject: 'urn:pkg-9' }]), '', { page: 'graph' });
    page.pick('urn:note', 'node');
    assert.deepEqual(choices(page, 'popup', ''), ['↘︎ subject: pkg-9'], 'one referenced element still gets the list');
    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'pkg-9');
    assert.equal(shown(page, 'file-9-3'), false);
    const choice = page.find<HTMLSelectElement>('select[data-role="popup-go-to-choice"]');
    assert.deepEqual([...choice.querySelectorAll('optgroup')].map((group) => group.label), ['Referenced by', 'References'], 'the two groups share one list');
    assert.deepEqual(choices(page, 'popup', '↘︎').slice(0, 2), ['↘︎ contains: file-9-0', '↘︎ contains: file-9-1']);
    [...choice.options].find((option) => option.textContent === '↘︎ contains: file-9-3')?.setAttribute('selected', '');
    page.fire(choice, 'change');
    page.click('button[data-role="popup-go-to"]');
    assert.equal(title(page), 'file-9-3');
    assert.equal(shown(page, 'file-9-3'), true);
    page.click('button[data-role="mode-edit"]');
    page.click('button[data-role="undo"]');
    assert.equal(shown(page, 'file-9-3'), false, 'Undo takes the pin of the referenced element away');
    page.click('button[data-lang="ja"]');
    assert.deepEqual([...page.root.querySelectorAll<HTMLOptGroupElement>('#details-panel optgroup')].map((group) => group.label), ['参照元', '参照先']);
  });

  it('lists at most 50 referencing elements and says how many more there are, in English and Japanese', () => {
    const uses = (id: string, from: string, relationshipType: string): Record<string, unknown> => rel(id, from, relationshipType, ['urn:file-1-1']);
    const page = open(largeGraph([...Array.from({ length: 50 }, (_, at) => uses(`urn:uses-${at}`, `urn:pkg-${at}`, 'dependsOn')), ...Array.from({ length: 10 }, (_, at) => uses(`urn:made-${at}`, `urn:pkg-${at}`, 'generates'))]));
    page.tab('files');
    page.search('file-1-1');
    page.choose('file-1-1');
    const options = (): string[] => [...page.root.querySelectorAll<HTMLOptionElement>('#details-panel select[data-role="details-go-to-choice"] option')].map((option) => `${option.disabled ? 'disabled ' : ''}${option.textContent}`);
    assert.equal(options().length, 51);
    assert.deepEqual(options().slice(0, 2), ['↖︎ contains: pkg-1', '↖︎ dependsOn: pkg-0']);
    assert.equal(options().at(-1), 'disabled 11 more are not listed. On a page with tables, the Relationships tab lists the relationships.');
    page.click('button[data-lang="ja"]');
    assert.equal(options().at(-1), 'disabled ほか 11 件は一覧にありません。表のあるページでは、関係を「関係」タブで確認できます。');
  });

  it('selects the referencing element in the table view, as the move to a validation issue does', () => {
    const page = open(largeGraph());
    page.tab('files');
    page.search('file-3-4');
    page.choose('file-3-4');
    assert.deepEqual(choices(page, 'details', ''), ['↖︎ contains: pkg-3']);
    const before = page.past.entries.length;
    page.click('#details-panel button[data-role="details-go-to"]');
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: 'pkg-3' });
    assert.equal(page.root.querySelector(`${ROW}[aria-selected="true"] ${cellSelector('name')}`)?.textContent, 'pkg-3');
    assert.equal(page.past.entries.length, before + 1);
    page.past.back();
    assert.deepEqual(page.screen(), { tab: 'files', page: 'table', inspected: 'file-3-4' });
  });
});

describe('a page that opens with a hash', () => {
  it('shows the screen of the hash, and writes the hash back as the one form of it', () => {
    const page = open(SAMPLE, '#el=urn%3Alib-file&tab=files&page=graph&type=');
    assert.deepEqual(page.screen(), { tab: 'files', page: 'graph', inspected: 'lib.c' });
    assert.deepEqual(page.past.entries, ['#page=graph&tab=files&el=urn%3Alib-file']);
  });

  it('selects the tab of the hash in the tab strip on a reload of the graph view, and Table shows that tab', () => {
    const page = open();
    page.tab('files');
    page.click('button[data-role="graph-view"]');
    const reloaded = open(SAMPLE, '', {}, page.past);
    assert.deepEqual(reloaded.screen(), { tab: 'files', page: 'graph', inspected: '' });
    reloaded.click('button[data-role="table-view"]');
    assert.deepEqual(reloaded.screen(), { tab: 'files', page: 'table', inspected: '' });
    assert.deepEqual(reloaded.names(), ['boot.bin', 'lib.c']);
  });

  it('restores the filters of the hash', () => {
    const filters = encodeURIComponent(JSON.stringify({ packages: { supplier: { contains: '', values: ['Ann'] } } }));
    const page = open(SAMPLE, `#f=${filters}`);
    assert.deepEqual(page.names(), ['firmware']);
  });

  it('opens at the start for no hash, and writes nothing', () => {
    const page = open();
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: '' });
    assert.deepEqual(page.past.entries, ['']);
  });

  it('keeps one page for the screen of a page that has only the graph', () => {
    const page = open(SAMPLE, '#tab=files&page=table', { parts: pageParts({ view: 'graph' }) });
    assert.equal(page.screen().page, 'graph');
  });
});

describe('a hash that somebody else typed', () => {
  const HIDDEN_COLUMN = `#f=${encodeURIComponent(JSON.stringify({ packages: { vex: { contains: 'never', values: null } } }))}`;
  const NOT_A_SCREEN = '#tab=nope&page=%00&el=urn%3Anobody&f={';

  it('opens at the start for a filter on a column that the layout does not show', () => {
    const page = open(SAMPLE, HIDDEN_COLUMN);
    assert.deepEqual(page.names(), ['firmware', 'library', 'tool']);
    assert.equal(page.past.host.hash(), '');
  });

  it('shows the start screen for a hash that is not a screen as the target of Back, and keeps the document', () => {
    const page = open();
    page.tab('files');
    page.choose('boot.bin');
    const held = page.mounted.getDocument();
    page.past.typed(NOT_A_SCREEN);
    assert.equal(page.mounted.getDocument(), held);
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: '' });
    assert.deepEqual(page.names(), ['firmware', 'library', 'tool']);
    page.tab('files');
    assert.deepEqual(page.names(), ['boot.bin', 'lib.c']);
  });
});

describe('Back and Forward with edits', () => {
  function edit(extra: Partial<MountOptions> = {}) {
    const page = open(SAMPLE, '', extra);
    page.click('button[data-role="mode-edit"]');
    const name = (): HTMLTextAreaElement => page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]');
    const rename = (value: string): void => {
      name().value = value;
      page.fire(name(), 'change');
    };
    const stored = (id: string): unknown => graphOf(page.mounted.getDocument()).find((obj) => obj['spdxId'] === id)?.['name'];
    const notExported = (): boolean => !page.find('[data-role="not-exported"]').hidden;
    const disabled = (role: 'undo' | 'redo'): boolean => page.find<HTMLButtonElement>(`button[data-role="${role}"]`).disabled;
    return { ...page, name, rename, stored, notExported, disabled };
  }

  // The tests have no focus. A browser keeps the focus in the field that is typed in, and sends the change of the field when the focus leaves it.
  function typing(page: ReturnType<typeof edit>, value: string): void {
    const field = page.name();
    const owner = page.root.ownerDocument;
    field.value = value;
    field.blur = () => {
      Reflect.deleteProperty(owner, 'activeElement');
      page.fire(field, 'change');
    };
    Object.defineProperty(owner, 'activeElement', { configurable: true, get: () => field });
  }

  it('keeps an edit, the Not exported mark, and the undo of the edit when it goes back', () => {
    const page = edit();
    page.choose('firmware');
    page.rename('renamed');
    page.tab('files');
    const document = page.mounted.getDocument();
    assert.equal(page.notExported(), true);

    page.past.back();
    assert.equal(page.screen().tab, 'packages');
    assert.equal(page.stored('urn:fw'), 'renamed');
    assert.equal(page.mounted.getDocument(), document);
    assert.equal(page.notExported(), true);
    assert.equal(page.disabled('undo'), false);
    assert.equal(page.screen().inspected, 'renamed');

    page.past.forward();
    assert.equal(page.screen().tab, 'files');
    assert.equal(page.stored('urn:fw'), 'renamed');

    page.past.back();
    page.click('button[data-role="undo"]');
    assert.equal(page.stored('urn:fw'), 'firmware');
    assert.equal(page.notExported(), false);
    assert.equal(page.disabled('undo'), true);
    page.click('button[data-role="redo"]');
    assert.equal(page.stored('urn:fw'), 'renamed');
  });

  it('does not make an entry of an edit, of its undo, or of its redo', () => {
    const page = edit();
    page.choose('firmware');
    const before = page.past.entries.length;
    page.rename('renamed');
    page.click('button[data-role="undo"]');
    page.click('button[data-role="redo"]');
    assert.equal(page.past.entries.length, before);
  });

  it('changes the screen with one Back after a delete that leaves the screen of the entry before it', () => {
    const page = edit();
    page.tab('files');
    page.choose('boot.bin');
    page.click('button[data-role="delete-object"]');
    page.click('button[data-role="confirm-yes"]');
    assert.equal(page.stored('urn:fw-file'), undefined);
    assert.deepEqual(page.screen(), { tab: 'files', page: 'table', inspected: '' });
    assert.deepEqual(page.past.entries, ['', '#tab=files', '#tab=files']);

    page.past.back();
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: '' });
    assert.equal(page.past.at(), 0);
    page.past.forward();
    assert.deepEqual(page.screen(), { tab: 'files', page: 'table', inspected: '' });
  });

  it('changes the screen with one Back after an undo that selects the element of the entry before it', () => {
    const page = edit();
    page.choose('firmware');
    page.rename('renamed');
    page.choose('library');
    page.click('button[data-role="undo"]');
    assert.equal(page.screen().inspected, 'firmware');
    assert.deepEqual(page.past.entries, ['', '#el=urn%3Afw', '#el=urn%3Afw']);

    page.past.back();
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: '' });
    assert.equal(page.past.at(), 0);
  });

  it('stays on the page when Back finds only the screen that is shown before it', () => {
    const page = edit();
    page.choose('tool');
    page.click('button[data-role="delete-object"]');
    assert.deepEqual(page.past.entries, ['', '']);
    page.past.back();
    assert.equal(page.past.at(), 0);
    assert.deepEqual(page.screen(), { tab: 'packages', page: 'table', inspected: '' });
    page.past.forward();
    assert.equal(page.past.at(), 1);
  });

  it('leaves the redo of an edit as it was when it goes back over the package graph', () => {
    const page = edit();
    openPackageGraph(page, 'library');
    page.rename('renamed');
    page.click('button[data-role="undo"]');
    assert.equal(page.disabled('redo'), false);

    page.past.back();
    assert.equal(page.scope(), null);
    assert.equal(page.disabled('redo'), false);
    page.click('button[data-role="redo"]');
    assert.equal(page.stored('urn:lib'), 'renamed');
  });

  it('does not touch the text of the search field when it goes back', () => {
    const page = edit();
    page.tab('files');
    page.search('boot');
    page.past.back();
    assert.equal(page.find<HTMLInputElement>('input[data-role="search"]').value, 'boot');
  });

  it('commits a draft that is typed in a field to the element that it was typed for when it goes back with no blur', () => {
    const page = edit();
    page.choose('firmware');
    page.choose('library');
    typing(page, 'draft');
    page.past.back();
    assert.equal(page.stored('urn:lib'), 'draft');
    assert.equal(page.stored('urn:fw'), 'firmware');
    assert.equal(page.screen().inspected, 'firmware');
    assert.equal(page.disabled('undo'), false);
    page.click('button[data-role="undo"]');
    assert.equal(page.stored('urn:lib'), 'library');
  });

  it('commits a late change of a field of the screen that it left to the element that the field showed', () => {
    const page = edit();
    page.choose('firmware');
    page.choose('library');
    const field = page.name();
    field.value = 'late';
    page.past.back();
    assert.equal(page.screen().inspected, 'firmware');
    page.fire(field, 'change');
    assert.equal(page.stored('urn:lib'), 'late');
    assert.equal(page.stored('urn:fw'), 'firmware');
  });

  it('closes a dialog that is open before it goes back', () => {
    const page = edit();
    page.tab('files');
    page.click('button[data-role="open-relationship"]');
    const dialog = page.find<HTMLDialogElement>('dialog[data-role="relationship-dialog"]');
    assert.equal(dialog.open, true);
    page.past.back();
    assert.equal(dialog.open, false);
    assert.equal(page.screen().tab, 'packages');
  });
});

describe('what makes no entry', () => {
  it('writes no entry for typing in the search, for a sort, and for the move of the focus from row to row', () => {
    const page = open();
    page.choose('firmware');
    const before = [...page.past.entries];
    page.search('lib');
    page.search('');
    page.click('.tabulator-header button[data-column="name"]');
    page.click('.tabulator-header button[data-column="name"]');
    assert.deepEqual(page.past.entries, before);
  });

  it('writes no entry for the arrow keys that move the focus from row to row, and puts the move in the entry of the click', () => {
    const page = open();
    page.choose('firmware');
    page.fire(page.row('firmware'), 'keydown', 'ArrowDown');
    assert.equal(page.screen().inspected, 'library');
    assert.deepEqual(page.past.entries, ['', '#el=urn%3Alib']);
    page.fire(page.row('tool'), 'focus');
    assert.deepEqual(page.past.entries, ['', '#el=urn%3Alib', '#el=urn%3Atool'], 'a focus that no key moved is a press');
    page.past.back();
    assert.equal(page.screen().inspected, 'library');
  });

  it('stops listening when another page is mounted', () => {
    const page = open();
    assert.equal(page.past.listening(), true);
    open();
    assert.equal(page.past.listening(), false);
  });
});

describe('a page without a history host', () => {
  it('works as before when the host is off, and when the window has no history', () => {
    for (const extra of [{ nav: null }, { nav: undefined }] satisfies Partial<MountOptions>[]) {
      const page = open(SAMPLE, '', extra);
      page.tab('files');
      page.choose('boot.bin');
      assert.equal(page.screen().inspected, 'boot.bin');
    }
  });
});
