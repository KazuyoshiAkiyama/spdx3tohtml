import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { text } from '../src/app/i18n.ts';
import { parseDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from './support/mount.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { fakeHistory } from './support/fake-history.ts';
import { finder, freshRoot, openableDialogs, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';
import { cpuTime } from './support/cpu-time.ts';

// The DOM of the tests has no layout, and its focus() sends an event and never moves the focus.
const { focus, blur } = globalThis.HTMLElement.prototype;
before(() => {
  const { document } = globalThis;
  let focused: HTMLElement | null = null;
  globalThis.HTMLElement.prototype.focus = function moved(this: HTMLElement): void {
    focused = this;
    this.dispatchEvent(new document.defaultView!.Event('focusin', { bubbles: true }));
  };
  globalThis.HTMLElement.prototype.getClientRects = function rects(this: HTMLElement) { return { length: this.closest('[hidden]') ? 0 : 1 } as DOMRectList; };
  globalThis.HTMLElement.prototype.blur = function left(this: HTMLElement): void { if (focused === this) focused = null; };
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => (focused?.isConnected === true ? focused : document.body) });
});
after(() => {
  globalThis.HTMLElement.prototype.focus = focus;
  globalThis.HTMLElement.prototype.blur = blur;
  Reflect.deleteProperty(globalThis.HTMLElement.prototype, 'getClientRects');
  Reflect.deleteProperty(globalThis.document, 'activeElement');
});

type Item = Record<string, unknown>;
const packaged = (id: string, more: Item = {}): Item => ({ type: 'software_Package', spdxId: `urn:${id}`, name: id, ...more });
const joins = (from: string, relationshipType: string, ...to: string[]): Item => ({ type: 'Relationship', spdxId: `urn:${from}-${relationshipType}`, from: `urn:${from}`, relationshipType, to: to.map((id) => `urn:${id}`) });
const documentOf = (graph: Item[], ...roots: string[]): string => JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [{ type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: roots.map((id) => `urn:${id}`) }, ...graph] });

// image needs app and ssl, app needs ssl, and ssl needs app again. libssl3 and ssl have one Build, which has a source.
const GRAPH = [
  packaged('image', { software_primaryPurpose: 'archive' }), packaged('app'), packaged('lone'),
  packaged('ssl', { software_packageVersion: '3.5', software_primaryPurpose: 'install' }), packaged('libssl3'), packaged('ssl-ptest'), packaged('tests'),
  { type: 'build_Build', spdxId: 'urn:ssl:do', name: 'ssl:do' }, { type: 'software_File', spdxId: 'urn:ssl.tar', name: 'ssl.tar' },
  packaged('idle', { software_primaryPurpose: 'specification' }),
  joins('image', 'dependsOn', 'app', 'ssl'), joins('app', 'dependsOn', 'libssl3'), joins('ssl', 'dependsOn', 'app'), joins('ssl-ptest', 'dependsOn', 'tests'),
  joins('ssl:do', 'hasOutput', 'ssl', 'libssl3', 'ssl-ptest'), joins('ssl:do', 'hasInput', 'ssl.tar'),
];
const SAMPLE = documentOf(GRAPH, 'image');

function open(source = SAMPLE, hash = '#page=packages', extra: Partial<MountOptions> = {}) {
  const root = freshRoot(), past = fakeHistory(hash), find = finder(root), view = globalThis.document.defaultView!;
  mount({ root, document: parseDocument(source), parts: pageParts(), searchDelay: 0, nav: past.host, grid: mountPlainGrid, loadValidator, attachGraph: () => fakeGraph({}), ...extra });
  openableDialogs(root);
  const fire = (target: Element, type: string, key?: string): void => {
    const event = new view.Event(type, { bubbles: true, cancelable: true });
    if (key !== undefined) Object.defineProperty(event, 'key', { value: key });
    target.dispatchEvent(event);
  };
  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-role="card-row"]')];
  const nameOf = (row: Element): string => row.querySelector('strong, .cards-more, .cards-outside')?.textContent ?? '';
  // The nth place on the screen where a card stands.
  const row = (name: string, nth = 0): HTMLElement => {
    const found = rows().filter((one) => nameOf(one) === name)[nth];
    assert.ok(found, `${name} is not one of ${rows().map(nameOf).join()}`);
    return found;
  };
  return {
    root, past, find, fire, rows, row,
    click: (selector: string): void => fire(find(selector), 'click'),
    // The names with a > for each level below the first.
    tree: (): string[] => rows().map((one) => '>'.repeat(Number(one.getAttribute('aria-level')) - 1) + nameOf(one)),
    toggle: (name: string, nth = 0): void => fire(row(name, nth).querySelector('.card-mark')!, 'click'),
    choose: (name: string, nth = 0): void => fire(row(name, nth), 'click'),
    press(key: string): void { fire(globalThis.document.activeElement!, 'keydown', key); },
    focused: (): string => nameOf(globalThis.document.activeElement!),
    chosen: (): string[] => rows().filter((one) => one.getAttribute('aria-selected') === 'true').map(nameOf),
    details: (): Record<string, string[]> => Object.fromEntries([...root.querySelectorAll<HTMLElement>('[data-role="card-details"] section')].map((part) => [part.querySelector('h3')!.textContent!, [...part.querySelectorAll('.card-member-name')].map((name) => name.textContent!)])),
    shown: (): string | null => find('.shell').getAttribute('data-shown-view'),
    search(value: string): void {
      const field = find<HTMLInputElement>('input[data-role="search"]');
      field.value = value;
      fire(field, 'input');
    },
  };
}

describe('the package tree', () => {
  it('opens from the header and from Menu, with the only root open', () => {
    for (const from of ['packages-view', 'menu-packages-view']) {
      const page = open(SAMPLE, '');
      page.click(`button[data-role="${from}"]`);
      assert.equal(page.shown(), 'packages');
      assert.deepEqual(page.tree(), ['image', '>app', '>ssl', 'Packages not in the tree 1']);
      assert.equal(page.past.entries.at(-1), '#page=packages');
    }
  });

  it('shows on a card its version, its purpose, and how many members its sections have', () => {
    assert.match(open().row('ssl').textContent!, /ssl3\.5installInstalled 3 Build 1 Sources 1$/);
  });

  it('opens and closes a card, and does not open a card below itself', () => {
    const page = open();
    page.toggle('app');
    assert.deepEqual(page.tree(), ['image', '>app', '>>ssl', '>ssl', 'Packages not in the tree 1']);
    page.toggle('ssl');
    assert.deepEqual(page.tree(), ['image', '>app', '>>ssl', '>>>app', '>>>tests', '>ssl', 'Packages not in the tree 1']);
    assert.equal(page.row('app', 1).getAttribute('aria-expanded'), null);
    assert.ok(page.row('app', 1).textContent!.includes(text('en', 'cardBack', { name: 'app' })));
    assert.ok(page.row('tests').textContent!.includes(text('en', 'cardVia', { name: 'ssl-ptest' })));
    page.toggle('app');
    assert.deepEqual(page.tree(), ['image', '>app', '>ssl', 'Packages not in the tree 1']);
  });

  it('lists the packages that no root leads to, and the package that contains one', () => {
    const page = open(documentOf([packaged('a'), packaged('b'), packaged('inner'), joins('a', 'dependsOn', 'b'), joins('b', 'contains', 'inner')], 'a'));
    page.choose('Packages not in the tree 1');
    assert.ok(page.row('inner').textContent!.includes(text('en', 'cardInside', { name: 'b' })));
  });

  it('gives 100 cards at a time, and says how many remain', () => {
    const many = Array.from({ length: 250 }, (_, at) => `p${String(at).padStart(3, '0')}`);
    const page = open(documentOf([packaged('a'), ...many.map((id) => packaged(id)), joins('a', 'dependsOn', ...many)], 'a'));
    assert.equal(page.rows().length, 102);
    page.choose('Show more (150 remain)');
    assert.equal(page.focused(), 'p100');
    page.choose('Show more (50 remain)');
    assert.equal(page.rows().length, 251);
  });

  it('can be 2,000 cards deep', () => {
    const ids = Array.from({ length: 2000 }, (_, at) => `d${at}`);
    const page = open(documentOf([...ids.map((id) => packaged(id)), ...ids.slice(1).map((id, at) => joins(ids[at]!, 'dependsOn', id))], 'd0'), '#page=packages&el=urn%3Ad1999');
    assert.deepEqual([page.rows().length, page.chosen(), page.row('d1999').getAttribute('aria-level')], [2000, ['d1999'], '2000']);
  });

  it('says of each row its place in its list and how many the list has', () => {
    const page = open(), place = (row: HTMLElement): (string | null)[] => ['aria-posinset', 'aria-setsize'].map((name) => row.getAttribute(name));
    assert.deepEqual(page.rows().map(place), [['1', '2'], ['1', '2'], ['2', '2'], ['2', '2']]);
  });

  it('counts the recipes and the sources that are on no card, and leads to their table', () => {
    const page = open();
    assert.ok(page.find('[data-role="cards-unused"]').textContent!.includes(text('en', 'cardsUnused', { recipes: 1, sources: 0 })));
    page.click('button[data-role="cards-to-table"]');
    assert.equal(page.shown(), 'table');
    assert.ok(page.root.querySelector('[data-role="tab"][data-tab="packages"][aria-selected="true"]'));
  });

  it('says that a document has no packages', () => {
    assert.equal(open(documentOf([])).find('[data-role="cards-empty"]').textContent, text('en', 'cardsNone'));
  });

  it('has no place on a page with one view', () => {
    const page = open(SAMPLE, '#page=packages', { parts: pageParts({ view: 'table' }) });
    assert.equal(page.shown(), 'table');
    assert.equal(page.root.querySelector('#packages-view, [data-role="menu-packages-view"], [data-role="show-packages"]'), null);
  });

  it('marks a guessed member and its card only with the border', () => {
    const same = { software_packageVersion: '1' }, page = open(documentOf([packaged('a', same), { ...packaged('r', { ...same, software_primaryPurpose: 'specification' }), name: 'a' }], 'a'));
    page.choose('a');
    assert.equal(page.row('a').querySelector<HTMLElement>('.card')!.dataset['inferred'], 'true');
    assert.deepEqual([...page.root.querySelectorAll<HTMLElement>('[data-role="card-member"]')].map((member) => member.dataset['inferred']), [undefined, 'true']);
  });

  it('is in Japanese too', () => {
    const headings = (lang: 'en' | 'ja'): string[] => ([['sectionNeeds', 2], ['sectionNeededBy', 2], ['sectionInstalled', 3], ['sectionBuild', 1], ['sectionOtherSources', 1]] as const).map(([key, count]) => `${text(lang, key)} ${count}`);
    assert.ok(headings('ja').every((heading) => !headings('en').includes(heading)));
    const page = open(SAMPLE, '#page=packages', { lang: 'ja' });
    page.choose('ssl');
    assert.equal(page.find('[data-role="packages-view"]').getAttribute('aria-label'), text('ja', 'packagesView'));
    assert.deepEqual(Object.keys(page.details()), headings('ja'));
    page.click('button[data-lang="en"]');
    assert.deepEqual([Object.keys(page.details()), page.tree().at(-1)], [headings('en'), 'Packages not in the tree 1']);
  });
});

describe('the details of a card', () => {
  it('have the sections that are not empty', () => {
    const page = open();
    assert.equal(page.find('[data-role="card-none"]').textContent, text('en', 'cardChoose'));
    page.choose('ssl');
    assert.deepEqual(page.details(), { 'Depends on 2': ['app', 'tests'], 'Needed by 2': ['app', 'image'], 'Installed 3': ['libssl3', 'ssl 3.5', 'ssl-ptest'], 'Build 1': ['ssl:do'], 'Sources: other 1': ['ssl.tar'] });
  });

  it('give 100 members at a time', () => {
    const many = Array.from({ length: 130 }, (_, at) => `p${at}`);
    const page = open(documentOf([...many.map((id) => packaged(id)), { type: 'build_Build', spdxId: 'urn:b', name: 'b' }, joins('b', 'hasOutput', ...many)]));
    page.fire(page.rows()[0]!, 'click');
    assert.equal(page.details()['Installed 130']!.length, 100);
    page.click('button[data-role="card-members-more"]');
    assert.equal(page.details()['Installed 130']!.length, 130);
    assert.equal(globalThis.document.activeElement, page.root.querySelectorAll('button[data-role="card-member-row"]')[100]);
  });

  it('say how a card is joined to the ones that it depends on, and lead to each', () => {
    const page = open(), line = (at: number): string => page.root.querySelectorAll('[data-section="needs"] li')[at]!.textContent!;
    page.choose('ssl');
    assert.deepEqual([line(0), line(1)], ['appdependsOnGo to card', 'testsdependsOn, through ssl-ptestGo to card']);
    const steps = page.past.entries.length;
    page.fire(page.root.querySelectorAll('[data-role="card-tie-card"]')[1]!, 'click');
    assert.deepEqual([page.chosen(), page.focused(), page.past.entries.length], [['tests'], 'tests', steps + 1]);
    page.past.back();
    assert.deepEqual([page.chosen(), page.focused()], [['ssl'], 'ssl']);
  });

  it('lead to a card also from a search, which ends', () => {
    const page = open(SAMPLE, '#page=packages&el=urn%3Assl');
    page.search('image');
    page.click('[data-section="needs"] button');
    assert.deepEqual([page.chosen(), page.find<HTMLInputElement>('input[data-role="search"]').value], [['app'], '']);
  });

  it('stay open and scrolled after a way to another card and back, and after an edit', () => {
    const many = Array.from({ length: 9 }, (_, at) => `p${at}`), page = open(documentOf([packaged('lib'), ...many.map((id) => packaged(id)), ...many.map((id) => joins(id, 'dependsOn', 'lib'))], 'p0'), '#page=packages&el=urn%3Alib', { mode: 'edit' });
    const pane = page.find('[data-role="card-details"]'), state = (): unknown[] => [page.chosen(), page.details()['Needed by 9']?.length, pane.scrollTop];
    page.click('button[data-role="card-members-more"]');
    pane.scrollTop = 70;
    page.fire(page.root.querySelectorAll('[data-role="card-tie-card"]')[6]!, 'click');
    assert.deepEqual(state(), [['p6'], undefined, 0]);
    page.past.back();
    assert.deepEqual(state(), [['lib'], 9, 70]);
    const name = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]');
    name.value = 'lib2';
    page.fire(name, 'change');
    assert.equal(page.find('.card-details h2').textContent, 'lib2');
    assert.deepEqual(state(), [['lib2'], 9, 70]);
  });

  it('start with 5 cards that need the chosen one', () => {
    const many = Array.from({ length: 120 }, (_, at) => `p${String(at).padStart(3, '0')}`), page = open(documentOf([packaged('lib'), ...many.map((id) => packaged(id)), ...many.map((id) => joins(id, 'dependsOn', 'lib'))], 'p000'), '#page=packages&el=urn%3Alib');
    assert.equal(page.details()['Needed by 120']!.length, 5);
    page.click('button[data-role="card-members-more"]');
    assert.equal(page.details()['Needed by 120']!.length, 105);
    assert.equal(globalThis.document.activeElement, page.root.querySelectorAll('button[data-role="card-tie-card"]')[5]);
  });

  it('say what a Build is and where a source comes from', () => {
    const page = open(documentOf([
      packaged('a', { software_downloadLocation: 'https://a.example/a' }), packaged('a-dev'), packaged('src', { software_primaryPurpose: 'source', software_downloadLocation: 'https://a.example/a.tar' }), packaged('src2', { software_primaryPurpose: 'source', software_downloadLocation: 'NOASSERTION' }),
      { type: 'software_File', spdxId: 'urn:f1', name: 'f1' }, { type: 'software_File', spdxId: 'urn:f2', name: 'f2' }, joins('a', 'contains', 'f1', 'f2'),
      { type: 'build_Build', spdxId: 'urn:b', name: 'b', build_buildType: 'urn:make', build_buildStartTime: '2026-01-01T00:00:00Z', build_parameter: [{ type: 'DictionaryEntry', key: 'k', value: 'v' }] }, joins('b', 'hasOutput', 'a', 'a-dev'), joins('b', 'hasInput', 'src', 'src2'),
    ]), '#page=packages&el=urn%3Aa');
    const notes = Object.fromEntries([...page.root.querySelectorAll('[data-role="card-member"]')].map((line) => [line.querySelector('.card-member-name')!.firstChild!.textContent, line.querySelector('.card-member-note')?.textContent ?? null]));
    assert.deepEqual([...page.root.querySelectorAll('[data-role="card-files-toggle"]')].map((toggle) => [toggle.textContent, toggle.getAttribute('aria-label')]), [['Files: 2', 'Files: 2, a']]);
    assert.deepEqual(notes, { a: null, 'a-dev': null, b: 'urn:make\n2026-01-01T00:00:00Z\nParameters: 1', src: 'https://a.example/a.tar', src2: null });
  });

  describe('the files of a package', () => {
    const many = Array.from({ length: 230 }, (_, at) => `usr/lib/${String(229 - at).padStart(3, '0')}.so`);
    const graph = [packaged('app'), packaged('tiny'), packaged('src', { software_primaryPurpose: 'source' }), { type: 'build_Build', spdxId: 'urn:b', name: 'b' }, joins('b', 'hasOutput', 'app', 'tiny'), joins('b', 'hasInput', 'src'),
      ...[...many, 'usr/bin/App', 'main.c', 'etc/tiny'].map((id) => ({ type: 'software_File', spdxId: `urn:${id}`, name: id })), joins('app', 'contains', ...many, 'usr/bin/App'), joins('src', 'contains', 'main.c'), joins('tiny', 'contains', 'etc/tiny')];
    const openFiles = () => {
      const page = open(documentOf(graph, 'app'), '#page=packages&el=urn%3Aapp'), listAt = (name: string): HTMLElement => page.root.querySelector<HTMLElement>(`[aria-label$=", ${name}"]`)!.parentElement!;
      return {
        page, listAt,
        toggle: (name: string) => page.fire(listAt(name).querySelector('button')!, 'click'),
        files: (name: string) => [...listAt(name).querySelectorAll('[data-role="card-file"] .card-member-name')].map((file) => file.textContent),
        search: (value: string) => { const field = listAt('app').querySelector<HTMLInputElement>('input')!; field.value = value; page.fire(field, 'input'); return field; },
      };
    };

    it('open below it by name, 100 at a time, and close', () => {
      const { page, listAt, toggle, files } = openFiles();
      assert.deepEqual(files('app'), []);
      toggle('app');
      assert.deepEqual([files('app').length, files('app').slice(0, 2), files('tiny')], [100, ['usr/bin/App', 'usr/lib/000.so'], []]);
      page.click('button[data-role="card-files-more"]');
      assert.equal(files('app').length, 200);
      assert.equal(globalThis.document.activeElement, listAt('app').querySelectorAll('button[data-role="card-file-row"]')[100]);
      page.click('button[data-role="card-files-more"]');
      assert.deepEqual([files('app').length, page.root.querySelector('[data-role="card-files-more"]')], [231, null]);
      toggle('app');
      assert.deepEqual([files('app'), listAt('app').querySelector('button')!.getAttribute('aria-expanded')], [[], 'false']);
    });

    it('are searched by name in any case, and only in a list of more than 5', () => {
      const { listAt, toggle, files, search } = openFiles();
      toggle('app');
      toggle('tiny');
      assert.deepEqual([files('tiny'), listAt('tiny').querySelector('input')], [['etc/tiny'], null]);
      const field = search(' BIN/app ');
      assert.deepEqual([files('app'), field.isConnected], [['usr/bin/App'], true]);
      search('nothing');
      assert.ok(listAt('app').textContent!.endsWith(text('en', 'filesNoMatch')));
    });

    it('have the order of the numbers in their names', () => {
      const names = ['lib2.so', 'lib10.so', 'lib10.so.1.9', 'lib10.so.1.10', 'lib010a', 'libc', 'x1', 'x01b', 'x99999999999999999999', 'x100000000000000000000'], given = [...names].reverse();
      const page = open(documentOf([packaged('app'), ...given.map((name, at) => ({ type: 'software_File', spdxId: `urn:f${at}`, name })), joins('app', 'contains', ...given.map((_, at) => `f${at}`))], 'app'), '#page=packages&el=urn%3Aapp');
      page.click('button[data-role="card-files-toggle"]');
      assert.deepEqual([...page.root.querySelectorAll('[data-role="card-file"] .card-member-name')].map((file) => file.textContent), names);
    });

    it('open below a source that has some', () => {
      const { toggle, files } = openFiles();
      toggle('src');
      assert.deepEqual(files('src'), ['main.c']);
    });

    it('open in each section that has the package, apart from each other', () => {
      const page = open(documentOf([packaged('app'), packaged('dual'), { type: 'build_Build', spdxId: 'urn:b', name: 'b' }, joins('b', 'hasOutput', 'app'), joins('b', 'hasInput', 'dual'), joins('app', 'hasDistributionArtifact', 'dual'), { type: 'software_File', spdxId: 'urn:f', name: 'f' }, joins('dual', 'contains', 'f')], 'app'), '#page=packages&el=urn%3Aapp');
      const files = (): number[] => ['sources', 'distribution'].map((section) => page.root.querySelectorAll(`[data-section="${section}"] [data-role="card-file"]`).length);
      page.click('[data-section="sources"] button[data-role="card-files-toggle"]');
      assert.deepEqual(files(), [1, 0]);
      page.click('[data-section="distribution"] button[data-role="card-files-toggle"]');
      assert.deepEqual(files(), [1, 1]);
    });

    it('keep the search field while a search is on, also when 5 files are left', () => {
      const six = Array.from({ length: 6 }, (_, at) => `six${at}`);
      const page = open(documentOf([packaged('app'), ...six.map((id) => ({ type: 'software_File', spdxId: `urn:${id}`, name: id })), joins('app', 'contains', ...six)], 'app'), '#page=packages&el=urn%3Aapp', { mode: 'edit' });
      page.click('button[data-role="card-files-toggle"]');
      const field = page.find<HTMLInputElement>('[data-role="card-files-search"]');
      field.value = 'six5';
      page.fire(field, 'input');
      page.click('button[data-role="card-file-row"]');
      page.click('button[data-role="delete-object"]');
      page.click('button[data-role="confirm-yes"]');
      page.click('button[data-role="packages-view"]');
      page.choose('app');
      assert.match(page.find('[data-role="card-files"]').textContent!, /^Files: 5/);
      assert.equal(page.find<HTMLInputElement>('[data-role="card-files-search"]').value, 'six5');
    });

    it('lead to their row, and Back shows the same list again', () => {
      const { page, toggle, files, search } = openFiles();
      toggle('app');
      search('00');
      const before = files('app');
      page.click('button[data-role="card-file-row"]');
      assert.equal(page.root.querySelector(`${ROW}[aria-selected="true"] ${cellSelector('name')}`)?.textContent, 'usr/lib/000.so');
      page.past.back();
      assert.deepEqual([files('app'), page.find<HTMLInputElement>('[data-role="card-files-search"]').value], [before, '00']);
    });
  });

  it('give the sources by their purpose, and packages before files', () => {
    const inputs = [{ type: 'software_File', spdxId: 'urn:a.cfg', name: 'a.cfg', software_primaryPurpose: 'source' }, packaged('b.tar', { software_primaryPurpose: 'source' }), { type: 'software_File', spdxId: 'urn:c.patch', name: 'c.patch', software_primaryPurpose: 'patch' }, { type: 'software_File', spdxId: 'urn:d', name: 'd' }];
    const page = open(documentOf([packaged('app'), { type: 'build_Build', spdxId: 'urn:b', name: 'b' }, joins('b', 'hasOutput', 'app'), joins('b', 'hasInput', 'a.cfg', 'b.tar', 'c.patch', 'd'), ...inputs], 'app'), '#page=packages&el=urn%3Aapp');
    const { 'Sources: source code 2': code, 'Sources: patches 1': patches, 'Sources: other 1': other } = page.details();
    assert.deepEqual([code, patches, other], [['b.tar', 'a.cfg'], ['c.patch'], ['d']]);
  });

  it('change without new rows in the tree', () => {
    const page = open(), before = page.rows();
    page.choose('app');
    page.choose('ssl');
    assert.deepEqual([page.chosen(), Object.keys(page.details())[0]], [['ssl'], 'Depends on 2']);
    assert.ok(page.rows().every((row, at) => row === before[at]));
  });

  it('lead from a member to its row in one step, and Back returns to the same place of the card', () => {
    const page = open();
    page.toggle('app');
    page.choose('ssl');
    const path = page.row('ssl').dataset['path'], steps = page.past.entries.length;
    page.click('[data-section="otherSources"] button[data-role="card-member-row"]');
    assert.equal(page.shown(), 'table');
    assert.equal(page.root.querySelector(`${ROW}[aria-selected="true"] ${cellSelector('name')}`)?.textContent, 'ssl.tar');
    assert.equal(page.past.entries.length, steps + 1);
    page.past.back();
    assert.equal(page.shown(), 'packages');
    assert.deepEqual(page.rows().filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.dataset['path']), [path]);
  });
});

describe('the facts of a package', () => {
  // The name of an element is another text than its id.
  const named = (type: string, id: string): Item => ({ type, spdxId: `urn:${id}`, name: `The ${id}` });
  const factsOf = (more: Item, others: Item[] = [], lang: 'en' | 'ja' = 'en') => {
    const page = open(documentOf([packaged('a', more), ...others], 'a'), '#page=packages', { lang });
    page.choose('a');
    const lines = (): Record<string, string> => Object.fromEntries([...page.root.querySelectorAll('[data-role="card-facts"] > div')].map((line) => [line.querySelector('dt')!.textContent!, line.querySelector('dd')!.textContent!]));
    return { ...page, lines };
  };
  const others = [named('Organization', 'maker'), named('Person', 'author'), { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', simplelicensing_licenseExpression: 'MIT' }, joins('a', 'hasDeclaredLicense', 'mit'), joins('a', 'hasConcludedLicense', 'mit')];
  const full = {
    summary: 'A library', description: 'It reads files', suppliedBy: 'urn:maker', originatedBy: ['urn:author'], software_homePage: 'https://a.example/', software_downloadLocation: 'https://a.example/a.tar', software_packageUrl: 'pkg:generic/a@1',
    externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cpe23', identifier: 'cpe:2.3:a:a:a:1' }], verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ab'.repeat(32) }],
    software_copyrightText: 'Copyright A\nCopyright B', releaseTime: '2026-01-02T00:00:00Z', builtTime: '2026-01-01T00:00:00Z',
  };

  it('are a line each, with names in place of ids', () => {
    assert.deepEqual(factsOf(full, others).lines(), {
      Summary: 'A library', Description: 'It reads files', Supplier: 'The maker', Originator: 'The author', 'Declared license': 'MIT', 'Concluded license': 'MIT', 'Home page': 'https://a.example/', 'Download location': 'https://a.example/a.tar',
      'Package URL': 'pkg:generic/a@1', CPE: 'cpe:2.3:a:a:a:1', Hashes: `sha256: ${'ab'.repeat(32)}`, Copyright: 'Copyright A\nCopyright B', Released: '2026-01-02T00:00:00Z', Built: '2026-01-01T00:00:00Z',
    });
    assert.deepEqual(Object.keys(factsOf(full, others, 'ja').lines()).slice(0, 4), ['概要', '説明', 'サプライヤー', '作成元']);
  });

  it('have no line for what the document does not say', () => {
    assert.deepEqual(factsOf({}).lines(), {});
    assert.deepEqual(factsOf({ summary: '', software_downloadLocation: 'NOASSERTION', software_copyrightText: 'NOASSERTION' }).lines(), {});
  });

  it('do not repeat a summary with which the description starts', () => {
    assert.deepEqual(factsOf({ summary: 'A tool', description: 'A tool for files' }).lines(), { Description: 'A tool for files' });
    assert.deepEqual(factsOf({ summary: 'A tool.', description: 'A tool.It reads' }).lines(), { Description: 'A tool.It reads' });
    assert.deepEqual(factsOf({ summary: 'A tool' }).lines(), { Summary: 'A tool' });
  });

  it('keep a summary that is only the first letters of a word of the description', () => {
    assert.deepEqual(factsOf({ summary: 'lib', description: 'library of things' }).lines(), { Summary: 'lib', Description: 'library of things' });
  });

  it('have no line for a text of only spaces', () => {
    assert.deepEqual(factsOf({ summary: '   ', description: ' \n' }).lines(), {});
    assert.deepEqual(factsOf({ summary: '   ', description: 'x' }).lines(), { Description: 'x' });
  });

  it('link only to a web address, and show markup as text', () => {
    const page = factsOf({ description: '<img src=x>', software_homePage: 'javascript:alert(1)', software_downloadLocation: 'https://a.example/a.tar' });
    assert.deepEqual([...page.root.querySelectorAll('[data-role="card-facts"] a')].map((link) => [link.getAttribute('href'), link.getAttribute('rel')]), [['https://a.example/a.tar', 'noopener noreferrer']]);
    assert.equal(page.root.querySelector('[data-role="card-facts"] img'), null);
    assert.equal(page.lines()['Description'], '<img src=x>');
  });

  it('cut a long text until the user asks for the whole', () => {
    const whole = '😀'.repeat(201), page = factsOf({ description: whole });
    assert.equal(page.lines()['Description'], `${'😀'.repeat(200)}…Show the whole text`);
    page.click('button[data-role="card-fact-whole"]');
    assert.equal(page.lines()['Description'], whole);
    assert.equal(globalThis.document.activeElement!.textContent, whole);
  });

  it('cut no visible character in two, and read only the start of a long text', () => {
    const family = '👨‍👩‍👧‍👦', shown = (description: string): string => factsOf({ description }).lines()['Description']!.replace(/Show the whole text$/, '');
    assert.equal(shown(`${'a'.repeat(199)}${family}${family}`), `${'a'.repeat(199)}${family}…`);
    assert.equal(shown(family.repeat(200)), family.repeat(200));
    assert.equal(shown(`e${'\u0301'.repeat(5000)}`), `e${'\u0301'.repeat(3999)}…`, 'one character that is longer than what is read');
    // An accent for each code point that is read for the cut.
    assert.equal(shown(`ab${'\u0301'.repeat(5000)}c`), 'a…');
    const start = cpuTime();
    assert.equal(shown('b'.repeat(1_000_000)), `${'b'.repeat(200)}…`);
    assert.ok(cpuTime() - start < 3000);
  });

  it('cut a long text also in a browser without Intl.Segmenter', (t) => {
    const { Segmenter } = Intl;
    t.after(() => { Object.assign(Intl, { Segmenter }); });
    Reflect.deleteProperty(Intl, 'Segmenter');
    assert.equal(factsOf({ description: '😀'.repeat(201) }).lines()['Description'], `${'😀'.repeat(200)}…Show the whole text`);
  });

  it('have a line for each CPE, and cut none in two', () => {
    const cpes = Array.from({ length: 5 }, (_, at) => `cpe:2.3:a:maker:${'x'.repeat(80)}:${at}`);
    const page = factsOf({ externalIdentifier: cpes.map((identifier) => ({ type: 'ExternalIdentifier', externalIdentifierType: 'cpe23', identifier })) });
    assert.equal(page.lines()['CPE'], `${cpes.slice(0, 3).join('\n')}Show the whole text`);
    page.click('button[data-role="card-fact-whole"]');
    assert.equal(page.lines()['CPE'], cpes.join('\n'));
  });

  it('lead from a license to its row', () => {
    const page = factsOf({}, others);
    page.click('[data-fact="declared"] button');
    assert.equal(page.shown(), 'table');
    assert.equal(page.root.querySelector(`${ROW}[aria-selected="true"] ${cellSelector('name')}`)?.textContent, 'MIT');
  });

  it('are those of the edited document', () => {
    const page = factsOf({ software_copyrightText: 'Before' });
    page.click('button[data-role="mode-edit"]');
    const property = [...page.root.querySelectorAll('#side .property')].find((line) => line.querySelector('label')!.textContent!.startsWith('software_copyrightText'))!;
    const field = property.querySelector<HTMLInputElement>('input, textarea')!;
    field.value = 'After';
    page.fire(field, 'change');
    assert.equal(page.lines()['Copyright'], 'After');
  });
});

describe('the vulnerabilities of a card', () => {
  const vulnerability = (id: string): Item => ({ type: 'security_Vulnerability', spdxId: `urn:${id}`, name: id });
  const says = (id: string, status: 'Fixed' | 'Affected', type: string, to: string): Item => ({ ...joins(id, type, to), type: `security_Vex${status}VulnAssessmentRelationship`, spdxId: `urn:${id}-${status}-${to}` });
  const lines = (page: ReturnType<typeof open>): string[] => [...page.root.querySelectorAll('[data-role="card-vulnerability"]')].map((line) => [...line.querySelectorAll('.card-member-name, .card-member-kind')].map((part) => part.textContent).join(' in '));
  // The recipe has two, as in a Yocto image, and a split package has one without a status.
  const graph = [
    packaged('a'), packaged('a-dev'), packaged('other'), packaged('a-recipe', { software_primaryPurpose: 'specification' }), joins('a-recipe', 'generates', 'a', 'a-dev'),
    vulnerability('CVE-1'), vulnerability('CVE-2'), vulnerability('CVE-3'), vulnerability('CVE-4'),
    says('CVE-1', 'Fixed', 'fixedIn', 'a-recipe'), says('CVE-2', 'Affected', 'affects', 'a-recipe'), joins('a-dev', 'hasAssociatedVulnerability', 'CVE-3'), says('CVE-4', 'Affected', 'affects', 'other'),
  ];

  it('are those of its packages and its recipe, the most severe status first', () => {
    const page = open(documentOf(graph), '#page=packages&el=urn%3Aa');
    assert.deepEqual(lines(page), ['CVE-2 affected in a-recipe · Build', 'CVE-3 in a-dev', 'CVE-1 fixed in a-recipe · Build']);
  });

  it('lead to their rows in one step', () => {
    const page = open(documentOf(graph), '#page=packages&el=urn%3Aa'), steps = page.past.entries.length;
    page.fire(page.root.querySelectorAll('[data-role="card-vulnerability-row"]')[2]!, 'click');
    assert.ok(page.root.querySelector('[data-role="tab"][data-tab="vulnerabilities"][aria-selected="true"]'));
    assert.deepEqual([page.shown(), page.root.querySelector(`${ROW}[aria-selected="true"] ${cellSelector('vulnerability')}`)?.textContent, page.past.entries.length], ['table', 'CVE-1', steps + 1]);
    page.past.back();
    assert.deepEqual([page.shown(), page.chosen().length], ['packages', 1]);
  });

  it('have no list if there are none', () => {
    assert.equal(open(SAMPLE, '#page=packages&el=urn%3Assl').root.querySelector('[data-section="vulnerabilities"]'), null);
  });
});

describe('the table behind the package tree', () => {
  it('is made only when it is shown, because Tabulator loses the place of a hidden one', () => {
    let count = 0;
    const page = open(SAMPLE, '#page=packages&el=urn%3Assl', { grid: (...args) => {
      count += 1;
      return mountPlainGrid(...args);
    } });
    assert.equal(count, 0);
    page.click('button[data-role="card-member-row"]');
    assert.equal(count, 1);
    assert.equal(page.root.querySelector(`${ROW}[aria-selected="true"] ${cellSelector('name')}`)?.textContent, 'libssl3');
  });
});

describe('the search in the package tree', () => {
  it('gives a flat list with the names of joined elements, and opens the way to the chosen card', () => {
    const page = open();
    page.toggle('image');
    page.search('SSL-PT');
    assert.deepEqual(page.tree(), ['ssl']);
    page.choose('ssl');
    assert.equal(page.find<HTMLInputElement>('input[data-role="search"]').value, '');
    assert.deepEqual(page.tree(), ['image', '>app', '>ssl', 'Packages not in the tree 1']);
    assert.deepEqual([page.chosen(), page.focused()], [['ssl'], 'ssl']);
    page.search('nowhere');
    assert.equal(page.find('[data-role="cards-empty"]').textContent, text('en', 'cardsNoMatch'));
  });
});

describe('the address of the package tree', () => {
  it('has the chosen card, and opens the card of a joined element', () => {
    const page = open();
    page.choose('ssl');
    assert.equal(page.past.entries.at(-1), '#page=packages&el=urn%3Assl');
    assert.deepEqual(open(SAMPLE, '#page=packages&el=urn%3Alibssl3').chosen(), ['ssl']);
    assert.deepEqual(open(SAMPLE, '#page=packages&el=urn%3Alone').tree(), ['image', '>app', '>ssl', 'Packages not in the tree 1', '>lone']);
  });

  it('opens what was closed above the chosen card, each time the view is shown', () => {
    const page = open(), choose = (): void => {
      page.toggle('app');
      page.choose('ssl');
      page.toggle('app');
      page.click('button[data-role="table-view"]');
    };
    const isSeen = (how: string): void => assert.deepEqual([page.tree(), page.chosen()], [['image', '>app', '>>ssl', '>ssl', 'Packages not in the tree 1'], ['ssl']], how);
    choose();
    page.click('button[data-role="packages-view"]');
    isSeen('the switch of the view');
    page.toggle('app');
    choose();
    page.click('button[data-role="show-packages"]');
    isSeen('Show in package tree');
    page.toggle('app');
    choose();
    page.past.back();
    isSeen('Back');
    page.toggle('app');
    page.past.back();
    page.past.forward();
    isSeen('Forward');
  });

  it('opens a list as far as the chosen card', () => {
    const many = Array.from({ length: 350 }, (_, at) => `p${String(at).padStart(3, '0')}`);
    const page = open(documentOf([packaged('a'), ...many.map((id) => packaged(id)), joins('a', 'dependsOn', ...many)], 'a'), '#page=packages&el=urn%3Ap200');
    assert.deepEqual([page.chosen(), page.tree().length, page.tree().at(-1)], [['p200'], 302, '>Show more (50 remain)']);
  });

  it('says that an element is on no card', () => {
    assert.equal(open(SAMPLE, '#page=packages&el=urn%3Aidle').find('[data-role="card-none"]').textContent, text('en', 'cardAbsent', { name: 'idle' }));
  });
});

describe('Show in package tree', () => {
  const rowOf = (page: ReturnType<typeof open>, name: string): Element => [...page.root.querySelectorAll(ROW)].find((row) => row.querySelector(cellSelector('name'))?.textContent === name)!;

  it('leads from the menu of a row and from the details panel to the card', () => {
    const page = open(SAMPLE, '');
    page.fire(rowOf(page, 'libssl3'), 'contextmenu');
    page.click('button[data-role="menu-show-packages"]');
    assert.deepEqual([page.shown(), page.chosen()], ['packages', ['ssl']]);
    page.click('button[data-role="table-view"]');
    page.fire(rowOf(page, 'app'), 'click');
    page.click('button[data-role="show-packages"]');
    assert.deepEqual([page.shown(), page.chosen()], ['packages', ['app']]);
  });

  it('ends a search, which would hide the tree', () => {
    for (const [hash, button] of [['#el=urn%3Aapp', 'show-packages'], ['#page=graph&el=urn%3Aapp', 'popup-packages']] as const) {
      const page = open(SAMPLE, hash);
      page.search('ap');
      page.click(`button[data-role="${button}"]`);
      assert.deepEqual([page.tree(), page.chosen()], [['image', '>app', '>ssl', 'Packages not in the tree 1'], ['app']], button);
      assert.equal(page.find<HTMLInputElement>('input[data-role="search"]').value, '');
    }
    const page = open(SAMPLE, '');
    page.search('libssl');
    page.fire(rowOf(page, 'libssl3'), 'contextmenu');
    page.click('button[data-role="menu-show-packages"]');
    assert.deepEqual([page.tree().length, page.chosen()], [4, ['ssl']]);
  });

  it('leads from the popup of a package in the graph, and no other element offers it', () => {
    const page = open(SAMPLE, '#page=graph&el=urn%3Aapp');
    page.click('.popup-host button[data-role="popup-packages"]');
    assert.deepEqual([page.shown(), page.chosen()], ['packages', ['app']]);
    const file = open(SAMPLE, '#page=graph&el=urn%3Assl.tar');
    assert.ok(file.find('.popup-host button[data-role="popup-table"]'));
    assert.equal(file.root.querySelector('button[data-role="popup-packages"]'), null);
    assert.ok(file.find('button[data-role="show-packages"]').hidden);
  });
});

describe('the keys in the package tree', () => {
  it('move, open, close, and choose with one stop of the Tab key', () => {
    const page = open();
    page.row('image').focus();
    page.press('ArrowDown');
    assert.equal(page.focused(), 'app');
    assert.deepEqual(page.rows().filter((row) => row.getAttribute('tabindex') === '0').map((row) => row.dataset['path']), [page.row('app').dataset['path']]);
    page.press('ArrowRight');
    assert.equal(page.row('app').getAttribute('aria-expanded'), 'true');
    assert.equal(page.focused(), 'app');
    page.press('ArrowRight');
    assert.equal(page.focused(), 'ssl');
    page.press('Enter');
    assert.deepEqual([page.chosen(), page.focused()], [['ssl'], 'ssl']);
    page.press('ArrowLeft');
    page.press('ArrowLeft');
    assert.deepEqual([page.focused(), page.tree().length], ['app', 4]);
    page.press('End');
    assert.equal(page.focused(), 'Packages not in the tree 1');
    page.press('Home');
    assert.equal(page.focused(), 'image');
  });

  it('do nothing with Alt, Ctrl, or Command', () => {
    const page = open(), view = globalThis.document.defaultView!;
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) {
      for (const key of ['Enter', 'ArrowRight']) {
        const event = new view.Event('keydown', { bubbles: true, cancelable: true });
        Object.assign(event, { key, [modifier]: true });
        page.row('app').dispatchEvent(event);
        assert.deepEqual([page.chosen(), page.tree().length, event.defaultPrevented], [[], 4, false], `${modifier} ${key}`);
      }
    }
  });

  it('do not delete the chosen package', () => {
    const page = open(SAMPLE, '#page=packages', { mode: 'edit' });
    page.choose('ssl');
    page.row('ssl').focus();
    page.press('Delete');
    assert.deepEqual(page.chosen(), ['ssl']);
    assert.equal(page.find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
  });
});

describe('the package tree after an edit', () => {
  it('has the new cards, keeps the chosen one, and follows Undo', () => {
    const page = open(SAMPLE, '#page=packages', { mode: 'edit' });
    page.choose('ssl');
    const name = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]');
    name.value = 'zlib';
    page.fire(name, 'change');
    assert.deepEqual([page.tree().slice(0, 3), page.chosen()], [['image', '>app', '>ssl'], ['ssl']]);
    page.click('button[data-role="table-view"]');
    page.fire([...page.root.querySelectorAll(ROW)].find((row) => row.querySelector(cellSelector('name'))?.textContent === 'app')!, 'click');
    page.click('button[data-role="delete-object"]');
    page.click('button[data-role="confirm-yes"]');
    page.click('button[data-role="packages-view"]');
    assert.ok(!page.tree().includes('>app'));
    page.click('button[data-role="undo"]');
    assert.ok(page.tree().includes('>app'));
  });
});

describe('the package tree of a diff', () => {
  it('shows the newer document', () => {
    const older = parseDocument(documentOf([packaged('image'), packaged('gone'), joins('image', 'dependsOn', 'gone')], 'image'));
    assert.deepEqual(open(SAMPLE, '#page=packages', { diff: { name: 'older.json', doc: older } as NonNullable<MountOptions['diff']> }).tree(), ['image', '>app', '>ssl', 'Packages not in the tree 1']);
  });
});

describe('the colors of the vulnerabilities', () => {
  const flaw = (id: string): Item => ({ type: 'security_Vulnerability', spdxId: `urn:${id}`, name: id });
  const says = (type: string, id: string, relationshipType: string, to: string, more: Item = {}): Item => ({ type: `security_Vex${type}VulnAssessmentRelationship`, spdxId: `urn:${id}-${to}`, from: `urn:${id}`, relationshipType, to: [`urn:${to}`], ...more });
  const VEX = documentOf([...GRAPH, ...['CVE-1', 'CVE-2', 'CVE-3', 'CVE-4'].map(flaw),
    says('Affected', 'CVE-1', 'affects', 'tests'), says('NotAffected', 'CVE-2', 'doesNotAffect', 'app', { security_justificationType: 'vulnerableCodeNotPresent' }),
    says('NotAffected', 'CVE-2', 'doesNotAffect', 'lone'), says('Fixed', 'CVE-3', 'fixedIn', 'app'), joins('ssl', 'hasAssociatedVulnerability', 'CVE-4')], 'image');
  const impacts = (page: ReturnType<typeof open>): Record<string, string | undefined> => Object.fromEntries(page.rows().flatMap((row) => {
    const card = row.querySelector<HTMLElement>('.card');
    return card ? [[row.querySelector('strong')!.textContent!, card.dataset['impact']]] : [];
  }));
  const pick = (page: ReturnType<typeof open>, name: string): void => {
    const select = page.find<HTMLSelectElement>('[data-role="impact-choice"]');
    [...select.options].find(({ textContent }) => (name === '' ? textContent!.startsWith('All') : textContent!.startsWith(`${name} · `)))!.selected = true;
    page.fire(select, 'change');
  };
  const legend = (page: ReturnType<typeof open>): string[] => [...page.find('[data-role="impact-legend"]').children].map((one) => one.textContent!);

  it('are those of the most severe one of each card, in words too', () => {
    const page = open(VEX);
    page.toggle('Packages not in the tree 1');
    assert.deepEqual(impacts(page), { image: undefined, app: 'fixed', ssl: 'unassessed', lone: 'unexplained' });
    assert.match(page.row('app').textContent!, /fixed 1from dependencies: affected 1, tests$/);
    assert.deepEqual(legend(page), ['affected', 'not assessed', 'fixed', 'not affected', 'not affected: not present']);
  });

  it('show how far the chosen one reaches, and open the way to where it comes from', () => {
    const page = open(VEX);
    pick(page, 'CVE-1');
    assert.deepEqual(impacts(page), { image: 'reached', app: 'reached', ssl: 'reached', tests: 'affected' });
    assert.deepEqual(legend(page), ['affected', 'in the range', 'Cards in the range: 4']);
    pick(page, 'CVE-2');
    assert.deepEqual([impacts(page)['app'], impacts(page)['image'], legend(page)], ['absent', undefined, ['not affected', 'not affected: not present']]);
    pick(page, '');
    assert.equal(impacts(page)['app'], 'fixed');
  });

  it('bring the first affected card on the screen to the top, not the cards above it', (t) => {
    const page = open(documentOf([...GRAPH, flaw('CVE-1'), says('Affected', 'CVE-1', 'affects', 'ssl'), says('Affected', 'CVE-1', 'affects', 'lone')], 'image'));
    const moved: unknown[] = [];
    t.mock.method(window.HTMLElement.prototype, 'scrollIntoView', function (this: HTMLElement, how: unknown) { moved.push([this.querySelector('strong')?.textContent, how]); });
    pick(page, 'CVE-1');
    assert.deepEqual([moved, impacts(page)['image']], [[['ssl', { block: 'start' }]], 'reached']);
  });

  it('say on a card where the impact comes from, with the way there in the details', () => {
    const page = open(VEX), chip = (name: string): string | undefined => page.row(name).querySelector('.impact:last-child')?.textContent ?? undefined;
    const lines = (): string[] => [...page.root.querySelectorAll('[data-role="card-reaching"] .card-member-name')].map((line) => line.textContent!);
    assert.equal(chip('image'), 'from dependencies: affected 1, tests');
    page.choose('image');
    assert.deepEqual(lines(), ['CVE-1 affectedimage → ssl → tests', 'CVE-4 not assessedimage → ssl']);
    page.fire(page.root.querySelectorAll('[data-role="card-reaching"] [data-role="card-vulnerability-range"]')[1]!, 'click');
    assert.equal(chip('image'), 'in the range: from ssl');
    assert.deepEqual(lines().map((line) => line.slice(0, 5)), ['CVE-4', 'CVE-1']);
    page.fire(page.root.querySelectorAll('[data-role="card-reaching-card"]')[1]!, 'click');
    assert.deepEqual([page.chosen(), page.focused(), lines()], [['tests'], 'tests', []]);
  });

  it('give the most severe impact, not that of the nearest card or of the last statement', () => {
    const chain = [...['appA', 'libB', 'libC'].map((id) => packaged(id)), joins('appA', 'dependsOn', 'libB'), joins('libB', 'dependsOn', 'libC'), flaw('CVE-1')], checks = (to: string): Item => says('UnderInvestigation', 'CVE-1', 'underInvestigationFor', to);
    const far = open(documentOf([...chain, checks('libB'), says('Affected', 'CVE-1', 'affects', 'libC')], 'appA'));
    assert.match(far.row('appA').textContent!, /from dependencies: affected 1, libC and 1 more$/);
    far.choose('appA');
    assert.match(far.find('[data-role="card-reaching"]').textContent!, /^CVE-1 affectedappA → libB → libC/);
    const members = [{ type: 'build_Build', spdxId: 'urn:b:do', name: 'b:do' }, { type: 'software_File', spdxId: 'urn:src', name: 'src' }, joins('b:do', 'hasOutput', 'libB'), joins('b:do', 'hasInput', 'src')];
    assert.match(open(documentOf([...chain, ...members, says('Affected', 'CVE-1', 'affects', 'libB'), checks('src')], 'appA')).row('appA').textContent!, /from dependencies: affected 1, libB$/);
  });

  it('give the focus back to the button of a row after its judgment, and keep the chosen range and card', () => {
    const page = open(documentOf([...GRAPH, packaged('leaf'), joins('app', 'contains', 'leaf'), flaw('CVE-1'), says('Affected', 'CVE-1', 'affects', 'leaf', { security_actionStatement: 'Update' })], 'image'), '#page=packages&el=urn%3Aapp', { mode: 'edit' });
    page.click('[data-role="card-vulnerability-range"]');
    const button = page.find('[data-role="card-judge"]');
    button.focus();
    page.click('[data-role="card-judge"]');
    page.click('[data-role="judgment-save"]');
    const now = globalThis.document.activeElement as HTMLElement;
    assert.deepEqual([now === button, now.dataset['role'], now.dataset['key'], now.getAttribute('aria-label')], [false, 'card-judge', button.dataset['key'], 'Edit judgment: CVE-1 in app']);
    assert.deepEqual([page.chosen(), page.find('[data-role="card-vulnerability-range"]').getAttribute('aria-pressed')], [['app'], 'true']);
  });

  it('keep the focus on a vulnerability whose range ends, also far down in its list', () => {
    const ids = Array.from({ length: 9 }, (_, at) => `CVE-${at + 1}`), page = open(documentOf([packaged('appA'), packaged('lib{count}'), packaged('libC'), joins('appA', 'dependsOn', 'lib{count}', 'libC'), ...ids.map(flaw),
      ...ids.map((id) => says('Affected', id, 'affects', 'lib{count}')), says('Affected', 'CVE-1', 'affects', 'libC')], 'appA'));
    assert.match(page.row('appA').textContent!, /affected 9, lib\{count\} and 1 more$/);
    page.choose('appA');
    pick(page, 'CVE-8');
    page.fire(page.root.querySelector('[data-role="card-reaching"] [data-role="card-vulnerability-range"]')!, 'click');
    assert.equal(globalThis.document.activeElement!.getAttribute('aria-label'), 'Show range: CVE-8');
  });

  it('say apart what comes only from the build or tests, and not again what is as severe in the product', () => {
    const scoped = (scope: string, to: string): Item => ({ ...joins('appA', 'dependsOn', to), type: 'LifecycleScopedRelationship', scope });
    const page = open(documentOf([...['appA', 'libB', 'bison', 'junit'].map((id) => packaged(id)), joins('appA', 'dependsOn', 'libB'), scoped('build', 'bison'), scoped('test', 'junit'), ...['CVE-1', 'CVE-2', 'CVE-3'].map(flaw),
      says('Affected', 'CVE-1', 'affects', 'libB'), says('Affected', 'CVE-1', 'affects', 'bison'), says('Affected', 'CVE-2', 'affects', 'bison'), says('UnderInvestigation', 'CVE-3', 'underInvestigationFor', 'libB'), says('Affected', 'CVE-3', 'affects', 'junit')], 'appA'));
    const chips = (): (string | null)[] => [...page.row('appA').querySelectorAll('.impact')].map((chip) => chip.textContent);
    assert.deepEqual(chips(), ['from dependencies: affected 1, libB', 'from the build or tests: affected 2, bison and 1 more']);
    page.choose('appA');
    assert.deepEqual([...page.root.querySelectorAll('[data-role="card-reaching"] .card-member-name')].map((line) => line.textContent), ['CVE-1 affectedappA → libB', 'CVE-2 affectedonly through the build or tests\nappA → bison',
      'CVE-3 affectedonly through the build or tests\nappA → junit', 'CVE-3 under investigationappA → libB']);
    pick(page, 'CVE-2');
    assert.deepEqual([chips(), impacts(page)['appA'], legend(page)], [['in the range of the build or tests: from bison'], 'outside', ['affected', 'in the range', 'Cards in the range: 1', 'in the range of the build or tests', 'Cards in the range: 1']]);
    pick(page, 'CVE-1');
    assert.deepEqual([chips(), impacts(page)['appA']], [['in the range: from libB'], 'reached']);
  });

  it('name the nearest card with the most severe impact, whichever vulnerability it has', () => {
    const page = open(documentOf([...['appA', 'libB', 'libC', 'libD'].map((id) => packaged(id)), joins('appA', 'dependsOn', 'libB', 'libC'), joins('libC', 'dependsOn', 'libD'), flaw('CVE-1'), flaw('CVE-2'),
      says('UnderInvestigation', 'CVE-1', 'underInvestigationFor', 'libB'), says('Affected', 'CVE-1', 'affects', 'libD'), says('Affected', 'CVE-2', 'affects', 'libC')], 'appA'));
    assert.match(page.row('appA').textContent!, /from dependencies: affected 2, libC and 2 more$/);
  });

  it('say what comes from a dependency also on a card that is itself not affected or fixed', () => {
    for (const [own, words] of [[says('NotAffected', 'CVE-1', 'doesNotAffect', 'appA', { security_justificationType: 'vulnerableCodeNotPresent' }), 'not affected: not present'], [says('Fixed', 'CVE-1', 'fixedIn', 'appA'), 'fixed']] as const) {
      const page = open(documentOf([packaged('appA'), packaged('libB'), joins('appA', 'dependsOn', 'libB'), flaw('CVE-1'), says('Affected', 'CVE-1', 'affects', 'libB'), own], 'appA'));
      const chips = (): (string | null)[] => [...page.row('appA').querySelectorAll('.impact')].map((chip) => chip.textContent);
      assert.deepEqual(chips(), [`${words} 1`, 'from dependencies: affected 1, libB']);
      page.choose('appA');
      assert.match(page.find('[data-role="card-reaching"]').textContent!, /^CVE-1 affectedappA → libB/);
      pick(page, 'CVE-1');
      assert.deepEqual(chips(), ['in the range: from libB', words]);
    }
  });

  it('name one of several cards that a vulnerability comes from, and leave out one that the card has itself', () => {
    const page = open(documentOf([...['appA', 'libB', 'libC'].map((id) => packaged(id)), joins('appA', 'dependsOn', 'libB', 'libC'), flaw('CVE-1'), flaw('CVE-2'),
      says('Affected', 'CVE-1', 'affects', 'libB'), says('Affected', 'CVE-1', 'affects', 'libC'), says('Affected', 'CVE-2', 'affects', 'libC'), says('Affected', 'CVE-2', 'affects', 'appA')], 'appA'));
    assert.match(page.row('appA').textContent!, /affected 1from dependencies: affected 1, libB and 1 more$/);
    page.choose('appA');
    assert.deepEqual([...page.root.querySelectorAll('[data-role="card-reaching"] .card-member-name')].map((line) => line.textContent), ['CVE-1 affectedappA → libB\nAlso from other cards: 1']);
    pick(page, 'CVE-1');
    assert.match(page.row('appA').textContent!, /in the range: from libB and 1 more$/);
  });

  it('open the way also to a fix, which has no range', () => {
    const page = open(documentOf([...GRAPH, flaw('CVE-1'), says('Fixed', 'CVE-1', 'fixedIn', 'tests')], 'image'));
    pick(page, 'CVE-1');
    assert.deepEqual([impacts(page), legend(page)], [{ image: undefined, app: undefined, ssl: undefined, tests: 'fixed' }, ['fixed']]);
  });

  it('keep the choice and its open cards after an edit, and Undo brings back a removed one', () => {
    const page = open(VEX, '#page=packages', { mode: 'edit' });
    pick(page, 'CVE-1');
    page.choose('image');
    const name = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]');
    name.value = 'product';
    page.fire(name, 'change');
    assert.deepEqual(impacts(page), { product: 'reached', app: 'reached', ssl: 'reached', tests: 'affected' });
    page.click('button[data-role="table-view"]');
    page.fire([...page.root.querySelectorAll(ROW)].find((row) => row.querySelector(cellSelector('name'))?.textContent === 'tests')!, 'click');
    page.click('button[data-role="delete-object"]');
    page.click('button[data-role="confirm-yes"]');
    page.click('button[data-role="packages-view"]');
    assert.equal(impacts(page)['app'], 'fixed');
    page.click('button[data-role="undo"]');
    assert.equal(impacts(page)['tests'], 'affected');
  });

  it('can be chosen in the details, which give the justification', () => {
    const page = open(VEX);
    page.choose('app');
    const lines = [...page.root.querySelectorAll('[data-role="card-vulnerability"]')].map((line) => line.textContent!);
    assert.match(lines[0]!, /^CVE-3 fixed/);
    assert.match(lines[1]!, /^CVE-2 not_affectedvulnerableCodeNotPresent/);
    page.fire(page.root.querySelectorAll('[data-role="card-vulnerability-range"]')[1]!, 'click');
    const pressed = page.find('[data-role="card-vulnerability-range"][aria-pressed="true"]');
    assert.equal(globalThis.document.activeElement, pressed);
    assert.equal(impacts(page)['app'], 'absent');
    page.fire(pressed, 'click');
    assert.equal(impacts(page)['app'], 'fixed');
  });

  it('are on each card of a shared source, whose details list the vulnerability', () => {
    const graph = [...['image', 'a', 'b'].map((id) => packaged(id)), { type: 'software_File', spdxId: 'urn:src', name: 'src' }, joins('image', 'dependsOn', 'a', 'b'), flaw('CVE-1'), says('Affected', 'CVE-1', 'affects', 'src'),
      ...['a', 'b'].flatMap((id) => [{ type: 'build_Build', spdxId: `urn:${id}:do`, name: `${id}:do` }, joins(`${id}:do`, 'hasOutput', id), joins(`${id}:do`, 'hasInput', 'src')])];
    const page = open(documentOf(graph, 'image'));
    assert.deepEqual(impacts(page), { image: undefined, a: 'affected', b: 'affected' });
    page.choose('b');
    assert.match(page.find('[data-role="card-vulnerability"]').textContent!, /^CVE-1 affectedsrc · Sources/);
  });

  it('of a file are on the cards of the packages that generate it, or else of those that contain it, with the name of the file', () => {
    const file = (id: string): Item => ({ type: 'software_File', spdxId: `urn:${id}`, name: id });
    const graph = [packaged('image'), packaged('lib'), packaged('tool'), file('lib.a'), file('tool.bin'), file('loose'), joins('image', 'dependsOn', 'lib', 'tool'), joins('image', 'contains', 'tool.bin'), joins('lib', 'contains', 'lib.a'), joins('tool', 'generates', 'tool.bin'),
      ...['CVE-1', 'CVE-2', 'CVE-3'].map(flaw), says('Affected', 'CVE-1', 'affects', 'lib.a'), says('Fixed', 'CVE-2', 'fixedIn', 'tool.bin'), says('Affected', 'CVE-3', 'affects', 'loose')];
    const page = open(documentOf(graph, 'image'));
    assert.deepEqual(impacts(page), { image: undefined, lib: 'affected', tool: 'fixed' });
    assert.match(page.find('[data-role="impacts-outside"]').textContent!, /: 1$/);
    page.choose('lib');
    assert.match(page.find('[data-role="card-vulnerability"]').textContent!, /^CVE-1 affectedlib\.a/);
  });

  it('count a vulnerability of several packages of a card once', () => {
    const page = open(documentOf([...GRAPH, flaw('CVE-1'), flaw('CVE-2'), says('Affected', 'CVE-1', 'affects', 'ssl'), says('Affected', 'CVE-1', 'affects', 'libssl3'), says('Affected', 'CVE-2', 'affects', 'ssl')], 'image'));
    assert.match(page.row('ssl').textContent!, /affected 2$/);
  });

  it('have one choice for each vulnerability, whatever its names', () => {
    const named = (id: string, name: string, more: Item = {}): Item => ({ ...flaw(id), name, ...more }), cve = [{ type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: 'CVE-2024-1111' }];
    const page = open(documentOf([...GRAPH, named('v1', 'CVE-2024-1111'), named('v2', 'GHSA-x', { externalIdentifier: cve }), named('v3', 'overflow'), named('v4', 'overflow'),
      says('Fixed', 'v2', 'fixedIn', 'ssl'), says('Fixed', 'v1', 'fixedIn', 'app'), says('Affected', 'v3', 'affects', 'app'), says('Affected', 'v4', 'affects', 'image')], 'image'));
    assert.deepEqual([...page.find<HTMLSelectElement>('[data-role="impact-choice"]').options].map(({ textContent }) => textContent), ['All (3)', 'overflow · affected', 'overflow · affected', 'CVE-2024-1111 · fixed']);
    pick(page, 'CVE-2024-1111');
    assert.deepEqual(impacts(page), { image: undefined, app: 'fixed', ssl: 'fixed' });
  });

  it('say how many vulnerabilities are on no card, and lead to their table', () => {
    const page = open(documentOf([...GRAPH, flaw('CVE-1'), says('Affected', 'CVE-1', 'affects', 'idle'), flaw('CVE-2')], 'image'));
    assert.equal(page.find('[data-role="impacts-outside"]').textContent, text('en', 'impactOutside', { count: 2 }));
    assert.equal(page.find('.impact-field').hidden, true);
    page.click('button[data-role="impacts-to-table"]');
    assert.equal(page.shown(), 'table');
    assert.ok(page.root.querySelector('[data-role="tab"][data-tab="vulnerabilities"][aria-selected="true"]'));
  });

  it('are not there without vulnerabilities', () => {
    assert.equal(open().find('[data-role="impacts"]').hidden, true);
  });
});

describe('the package tree after an edit', () => {
  const needs = (from: string, ...to: string[]): Item => ({ ...joins(from, 'dependsOn', ...to), spdxId: `urn:${from}-needs` });
  function editable(graph: Item[], ...roots: string[]) {
    const page = open(documentOf(graph, ...roots), '#page=packages', { mode: 'edit' }), select = (id: string): void => page.past.typed(`#el=urn:${id}`);
    return {
      ...page,
      // The rows with the mark of each, and a * for the chosen one.
      marks: (): string[] => page.rows().map((one, at) => page.tree()[at]! + one.querySelector('.card-mark')!.textContent + (one.getAttribute('aria-selected') === 'true' ? '*' : '')),
      show: (): void => page.click('button[data-role="packages-view"]'),
      undo: (): void => page.click('button[data-role="undo"]'),
      remove(id: string): void {
        select(id);
        page.click('button[data-role="delete-object"]');
        const yes = page.root.querySelector('dialog[open] [data-role="confirm-yes"]');
        if (yes) page.fire(yes, 'click');
      },
      rename(id: string, name: string): void {
        select(id);
        const field = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]');
        field.value = name;
        page.fire(field, 'change');
      },
    };
  }
  const chain = ['r', 'a', 'b', 'u'].map((id) => packaged(id));

  describe('a package that only relationships name', () => {
    const graph = [packaged('r'), packaged('a'), needs('r', 'a'), needs('a', 'pkg/zlib')], notes = (row: Element): string => row.textContent!;

    it('has a card that says so, with what needs it, and no button to make it in a page that only shows the document', () => {
      const page = open(documentOf(graph, 'r'), '#page=packages', { parts: { ...pageParts(), edit: false } });
      page.toggle('a');
      assert.deepEqual(page.tree(), ['r', '>a', '>>urn:pkg/zlib']);
      assert.ok(notes(page.row('urn:pkg/zlib')).includes(text('en', 'cardExternal')));
      assert.ok(!notes(page.row('a')).includes(text('en', 'cardExternal')));
      page.choose('urn:pkg/zlib');
      assert.deepEqual([page.chosen(), page.details()], [['urn:pkg/zlib'], { 'Needed by 1': ['a'] }]);
      assert.ok(page.find('[data-role="card-external"]').textContent!.includes(text('en', 'cardExternalHint')));
      assert.equal(page.root.querySelector('[data-role="card-create"]'), null);
      page.choose('a');
      assert.equal(page.root.querySelector('[data-role="card-external"]'), null);
    });

    it('cannot be made if the name is no valid spdxId', () => {
      const page = open(documentOf([packaged('r'), { ...needs('r', 'x'), to: ['_:lost'] }], 'r'), '#page=packages');
      page.click('[data-role="mode-edit"]');
      page.choose('_:lost');
      assert.equal(page.root.querySelector('[data-role="card-create"]'), null);
    });

    it('is found by its id, and from the details of the card that needs it', () => {
      const page = open(documentOf(graph, 'r'));
      const search = page.find<HTMLInputElement>('input[type="search"]');
      search.value = 'ZLIB';
      page.fire(search, 'input');
      assert.deepEqual(page.tree(), ['urn:pkg/zlib']);
      page.choose('urn:pkg/zlib');
      assert.deepEqual([page.tree(), page.chosen()], [['r', '>a', '>>urn:pkg/zlib'], ['urn:pkg/zlib']]);
      page.choose('a');
      page.click('[data-role="card-tie-card"][aria-label$="urn:pkg/zlib"]');
      assert.deepEqual(page.chosen(), ['urn:pkg/zlib']);
    });

    it('becomes an element of the document with its button, and no longer is one after Undo', () => {
      const page = editable(graph, 'r');
      page.toggle('a');
      page.choose('urn:pkg/zlib');
      page.click('[data-role="card-create"]');
      assert.deepEqual(page.tree(), ['r', '>a', '>>zlib']);
      assert.deepEqual(page.chosen(), ['zlib']);
      page.undo();
      assert.deepEqual(page.tree(), ['r', '>a', '>>urn:pkg/zlib']);
    });
  });

  it('opens nothing below a card that a merge put below itself', () => {
    const page = editable([...['root', 'A', 'B', 'C', 'D'].map((id) => packaged(id)), needs('root', 'A'), needs('A', 'B'), needs('B', 'C'), needs('C', 'D'), { type: 'build_Build', spdxId: 'urn:do', name: 'do' }, joins('do', 'hasOutput', 'A', 'C')], 'root');
    page.remove('do');
    page.show();
    for (const name of ['A', 'B', 'C']) if (page.row(name).getAttribute('aria-expanded') === 'false') page.toggle(name);
    assert.deepEqual(page.marks().map((line) => line.replace('*', '')), ['root▾', '>A▾', '>>B▾', '>>>C▾', '>>>>D·']);
    page.undo();
    const back = page.rows().findIndex((row) => row.querySelector('.card-mark')!.textContent === '↻');
    assert.ok(back > 0);
    assert.ok(Number(page.rows()[back + 1]?.getAttribute('aria-level') ?? 0) <= Number(page.rows()[back]!.getAttribute('aria-level')));
  });

  it('opens a root that became the only one, and leaves one closed that the user closed', () => {
    const page = editable([...chain.slice(0, 3), needs('r', 'a'), needs('a', 'b')], 'r');
    page.remove('r');
    page.show();
    assert.deepEqual(page.marks(), ['a▾', '>b·']);
    page.undo();
    assert.match(page.marks()[0]!, /^r▾/);
    page.choose('r');
    page.toggle('r');
    page.rename('r', 'r2');
    page.show();
    assert.deepEqual(page.marks(), ['r2▸*']);
  });

  it('keeps the place of the chosen card below a card that the user closed', () => {
    const page = editable([...chain, needs('r', 'a', 'b'), needs('a', 'u'), needs('b', 'u')], 'r');
    page.toggle('b');
    page.choose('u');
    page.toggle('b');
    page.rename('u', 'u2');
    page.show();
    assert.deepEqual(page.marks(), ['r▾', '>a▸', '>b▾', '>>u2·*']);
  });

  it('keeps the place and the branches of a card that a new name moves far down', () => {
    const many = Array.from({ length: 150 }, (_, at) => `p${String(at).padStart(3, '0')}`);
    const page = editable([...['r', 'a', 'b', 'kid', ...many].map((id) => packaged(id)), needs('r', 'a', 'b'), needs('a', 'p005'), needs('b', ...many), needs('p005', 'kid')], 'r');
    page.toggle('b');
    page.toggle('p005');
    page.choose('p005');
    page.rename('p005', 'zzz');
    page.show();
    const near = (): string[] => page.marks().filter((line) => !/p\d+·$/.test(line));
    assert.deepEqual(near(), ['r▾', '>a▸', '>b▾', '>>zzz▾*', '>>>kid·']);
    page.undo();
    assert.deepEqual(near().slice(0, 5), ['r▾', '>a▸', '>b▾', '>>p005▾*', '>>>kid·']);
  });
});
