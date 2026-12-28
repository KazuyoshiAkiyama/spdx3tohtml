import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf } from '../src/model/document.ts';
import { mountTabulator } from '../src/app/table.ts';
import { fixture } from './fixture.ts';
import { cellSelector, docOf, fire, NESTED, open, PURL_GIVEN_TWICE, rel, ROW, SAMPLE } from './support/table-page.ts';

const panelRows = (panel: Element, section: string): string[][] => [...panel.querySelectorAll(`section[data-section="${section}"] dl > div`)].map((pair) => [pair.querySelector('dt')?.textContent ?? '', pair.querySelector('dd')?.textContent ?? '']);

describe('table view', () => {
  it('opens on the Packages tab and leaves the graph undrawn until its page is shown', () => {
    const { find, page, names, counts, attached, click } = open();
    assert.equal(page(), 'table');
    assert.equal(find('button[data-role="table-view"]').getAttribute('aria-pressed'), 'true');
    assert.equal(find('button[data-tab="packages"]').getAttribute('aria-selected'), 'true');
    assert.deepEqual(names(), ['firmware', 'library', 'tool']);
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '3', licenses: '1', relationships: '5', document: '1', other: '1' });
    assert.equal(find('.shell').getAttribute('data-side'), 'on');
    assert.equal(attached(), 0);
    click('button[data-role="graph-view"]');
    assert.equal(attached(), 1);
    assert.equal(page(), 'graph');
  });

  it('opens on the graph when the caller asks for it', () => {
    const { page, attached } = open(SAMPLE, { page: 'graph' });
    assert.equal(page(), 'graph');
    assert.equal(attached(), 1);
  });

  it('shows the rows of each tab and the document as a panel', () => {
    const { tab, names, rows, table, find, root, cell, inspected, click } = open();
    tab('files');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    assert.equal(cell('boot.bin', 'package').textContent, 'firmware');
    assert.equal(cell('stray.txt', 'package').textContent, 'No package');
    tab('licenses');
    assert.deepEqual(names(), ['MIT']);
    tab('relationships');
    assert.equal(rows().length, 5);
    assert.deepEqual(table('to').flat(), ['boot.bin', 'lib.c', 'library', 'tool', 'MIT']);
    tab('other');
    assert.deepEqual(names(), ['Ann']);
    tab('document');
    assert.equal(root.querySelector('.tabulator-tableholder'), null);
    const panel = find('[data-role="document-tab"]');
    assert.match(panel.textContent ?? '', /sample document/);
    assert.equal(panel.querySelector('section[data-section="profiles"]') !== null, true);
    assert.equal(panel.querySelector('button[data-role="chip"]')?.textContent, 'firmware');
    assert.deepEqual(panelRows(panel, 'profiles'), [['Core', '6'], ['Software', '6'], ['Simple Licensing', '1']]);
    click('button[data-role="document-details"]');
    assert.equal(inspected(), 'sample document');
    assert.equal(find('[data-role="document-tab"]'), panel);
  });

  it('splits a nested document over the tabs, summarizes each package, and names the owner of each file', () => {
    const { tab, table, names, counts, click, find } = open(NESTED);
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '5', licenses: '3', relationships: '17', document: '1', other: '5' });
    assert.deepEqual(table('name', 'type', 'supplier', 'concluded', 'declared', 'copyright', 'purl', 'cpe', 'notice', 'files', 'dependencyCount', 'dependencies'), [
      ['firmware', 'software_Package', 'Ann', 'NOASSERTION', 'MIT, CC0-1.0', 'Copyright firmware', 'pkg:generic/fw@1', 'cpe:2.3:a:acme:fw:1', 'Copyright firmware\nThanks to the library authors\nCopyright boot', '1', '2', 'library, model'],
      ['library', 'software_Package', '', '', 'MIT', 'NOASSERTION', 'pkg:generic/lib@2', '', 'Thanks to the library authors\nCopyright lib', '2', '1', 'model'],
      ['model', 'ai_AIPackage', '', '', '', '', PURL_GIVEN_TWICE, '', '', '0', '0', ''],
    ]);
    click('.tabulator-header button[data-column="files"]');
    click('.tabulator-header button[data-column="files"]');
    assert.deepEqual(names(), ['library', 'firmware', 'model']);
    tab('files');
    assert.deepEqual(table('name', 'kind', 'package', 'fromFile'), [
      ['boot.bin', 'file', 'firmware', ''],
      ['lib.c', 'file', 'library', ''],
      ['loose.txt', 'file', 'sbom', ''],
      ['stray.txt', 'file', 'No package', ''],
      ['snippet', 'snippet', 'library', 'lib.c'],
    ]);
    tab('licenses');
    assert.deepEqual(table('name', 'kind', 'text', 'usedBy'), [
      ['MIT', 'simplelicensing_LicenseExpression', '', '2'],
      ['CC0-1.0', 'simplelicensing_LicenseExpression', '', '2'],
      ['Custom', 'expandedlicensing_CustomLicense', 'licenseText', '0'],
    ]);
    tab('relationships');
    assert.deepEqual(table('id').flat(), ['urn:r1', 'urn:r1', 'urn:r2', 'urn:r3', 'urn:r4', 'urn:r5', 'urn:r6', 'urn:r7', 'urn:r8', 'urn:r9', 'urn:r9', 'urn:r9', 'urn:r10', 'urn:r10', 'urn:r10', 'urn:r11', 'urn:r11']);
    assert.deepEqual(table('from', 'relationshipType', 'to', 'scope', 'class').filter((_, at) => [0, 1, 7, 8].includes(at)), [
      ['firmware', 'contains', 'boot.bin', '', 'Relationship'],
      ['firmware', 'contains', 'library', '', 'Relationship'],
      ['firmware', 'hasConcludedLicense', 'NOASSERTION', '', 'Relationship'],
      ['data', 'hasPrerequisite', 'firmware', 'build', 'LifecycleScopedRelationship'],
    ]);
    tab('other');
    assert.deepEqual(table('name', 'type', 'profile', 'purpose'), [
      ['_:info', 'CreationInfo', 'Core', ''],
      ['Ann', 'Person', 'Core', ''],
      ['second document', 'SpdxDocument', 'Core', ''],
      ['sbom', 'software_Sbom', 'Software', ''],
      ['data', 'dataset_DatasetPackage', 'Dataset', 'data'],
    ]);
    tab('document');
    const panel = find('[data-role="document-tab"]');
    assert.deepEqual([...panel.querySelectorAll('section')].map((section) => section.dataset['section']), ['document', 'creation', 'profiles', 'root']);
    assert.deepEqual(panelRows(panel, 'document').slice(0, 4), [['name', 'doc'], ['spdxId', 'urn:doc'], ['dataLicense', 'CC0-1.0'], ['rootElement', 'sbom']]);
    assert.deepEqual(panelRows(panel, 'creation').slice(0, 2), [['created', '2026-01-01T00:00:00Z'], ['createdBy', 'Ann']]);
    assert.deepEqual(panelRows(panel, 'profiles'), [['Core', '15'], ['Software', '8'], ['Simple Licensing', '2'], ['Expanded Licensing', '1'], ['AI', '1'], ['Dataset', '1']]);
  });

  it('shows an element of two unrelated classes as the same one of them, in whatever order the document lists them', () => {
    const shownAs = (...type: string[]): string[] => {
      const page = open(docOf([{ type, spdxId: 'urn:x', name: 'both' }]));
      const tab = Object.entries(page.counts()).find(([, count]) => count === '1')?.[0] ?? '';
      page.tab(tab);
      return [tab, ...(tab === 'other' ? page.table('type')[0] ?? [] : [])];
    };
    for (const [types, shown] of [
      [['security_Vulnerability', 'expandedlicensing_CustomLicense'], ['vulnerabilities']],
      [['Person', 'Organization'], ['other', 'Organization']],
      [['aaa', 'extension_Unknown'], ['other', 'extension_Unknown']],
    ] as const) {
      assert.deepEqual(shownAs(...types), shown);
      assert.deepEqual(shownAs(...[...types].reverse()), shown);
    }
  });

  it('shows only the profiles and the roots on the Document tab of a file without an SpdxDocument', () => {
    const { tab, find } = open(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [{ type: 'software_Package', spdxId: 'urn:a', name: 'alpha' }] }));
    tab('document');
    assert.deepEqual([...find('[data-role="document-tab"]').querySelectorAll('section')].map((section) => section.dataset['section']), ['profiles', 'root']);
  });

  it('marks a file in no package as 未所属 on a Japanese page', () => {
    const { tab, cell } = open(SAMPLE, { lang: 'ja' });
    tab('files');
    assert.equal(cell('stray.txt', 'package').textContent, 'パッケージなし');
  });

  it('splits the incomplete sample over the tabs and shows its missing properties as empty cells', () => {
    const { tab, cell, counts } = open(fixture('incomplete-sample.spdx.json'));
    assert.deepEqual(counts(), { packages: '4', vulnerabilities: '0', files: '4', licenses: '2', relationships: '13', document: '1', other: '3' });
    for (const column of ['version', 'supplier', 'declared', 'concluded', 'copyright']) assert.equal(cell('libcodec', column).textContent, '', column);
    tab('files');
    assert.equal(cell('notes/orphan.txt', 'package').textContent, 'No package');
    assert.equal(cell('notes/orphan.txt', 'declared').textContent, '');
  });

  it('shows the end of an identifier first and keeps the whole of it in the title', () => {
    const outside = 'https://example.org/spdx/elsewhere/package/outside';
    const gpl = 'https://example.org/spdx/elsewhere/license/GPL-2.0-only';
    const lgpl = 'https://example.org/spdx/elsewhere/license/LGPL-2.0-only';
    const noAssertion = 'https://spdx.org/rdf/3.0.1/terms/ExpandedLicensing/NoAssertionLicense';
    const { cell, tab, rows, find, fire, click } = open(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'software_Package', spdxId: 'urn:named', name: 'named' },
        { type: 'software_Package', spdxId: 'urn:bare-package' },
        { type: 'software_File', spdxId: 'urn:bare-file' },
        { type: 'expandedlicensing_CustomLicense', spdxId: 'urn:bare-license', simplelicensing_licenseText: 'text' },
        { type: 'x_Custom', '@id': 'urn:custom' },
        { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
        rel('urn:r', 'urn:named', 'contains', ['urn:bare-file', outside]),
        rel('urn:d', 'urn:bare-package', 'hasDeclaredLicense', [gpl, lgpl, noAssertion]),
      ],
    }));
    const shown = (node: Element | null | undefined): unknown[] => [node?.classList.contains('tail-first'), node?.textContent, node?.getAttribute('title')];
    const filterValues = (column: string): unknown[][] => {
      click(`button[data-role="column-filter"][data-filter-column="${column}"]`);
      const popup = find('[data-role="filter-popup"]');
      const values = [...popup.querySelectorAll('.filter-name')].map(shown);
      fire(popup, 'submit');
      return values;
    };
    assert.deepEqual(shown(cell('named', 'id').firstElementChild), [true, 'urn:named', 'urn:named']);
    assert.deepEqual(shown(cell('named', 'name').querySelector('button')), [false, 'named', 'named']);
    assert.deepEqual(shown(cell('urn:bare-package', 'name').querySelector('button')), [true, 'urn:bare-package', 'urn:bare-package']);
    assert.deepEqual([...cell('urn:bare-package', 'declared').querySelectorAll('.chip')].map(shown), [
      [true, gpl, gpl],
      [true, lgpl, lgpl],
      [false, 'NOASSERTION', noAssertion],
    ]);
    assert.deepEqual(filterValues('declared'), [
      [true, gpl, gpl],
      [true, lgpl, lgpl],
      [false, 'NOASSERTION', 'NOASSERTION'],
      [false, '(blank)', '(blank)'],
    ]);
    tab('files');
    assert.deepEqual(shown(cell('urn:bare-file', 'name').querySelector('button')), [true, 'urn:bare-file', 'urn:bare-file']);
    tab('licenses');
    assert.deepEqual(shown(cell('urn:bare-license', 'name').querySelector('button')), [true, 'urn:bare-license', 'urn:bare-license']);
    assert.deepEqual(shown(cell('urn:bare-license', 'id').firstElementChild), [true, 'urn:bare-license', 'urn:bare-license']);
    tab('other');
    assert.deepEqual(shown(cell('urn:custom', 'name').firstElementChild), [true, 'urn:custom', 'urn:custom']);
    assert.deepEqual(shown(cell('Ann', 'name').firstElementChild), [false, 'Ann', 'Ann']);
    assert.deepEqual(filterValues('name'), [[false, 'Ann', 'Ann'], [true, 'urn:custom', 'urn:custom']]);
    tab('relationships');
    const chips = rows().flatMap((row) => [...row.querySelectorAll(`${cellSelector('from')} .chip, ${cellSelector('to')} .chip`)]);
    assert.deepEqual(chips.map(shown).slice(0, 4), [
      [false, 'named', 'urn:named'],
      [true, 'urn:bare-file', 'urn:bare-file'],
      [false, 'named', 'urn:named'],
      [true, outside, outside],
    ]);
    assert.deepEqual(chips.slice(0, 4).map((chip) => chip.tagName), ['BUTTON', 'BUTTON', 'BUTTON', 'SPAN']);
  });

  it('shows the element of a selected row, of a focused row, and of a clicked chip in the details panel below', () => {
    const { row, cell, fire, inspected, tab, rows, find } = open();
    assert.match(find('#details-panel').textContent ?? '', /No object is selected/);
    fire(row('library'), 'click');
    assert.equal(inspected(), 'library');
    assert.equal(row('library').getAttribute('aria-selected'), 'true');
    const kept = row('tool');
    fire(kept, 'focus');
    assert.equal(inspected(), 'tool');
    assert.equal(row('tool'), kept);
    assert.equal(row('library').hasAttribute('aria-selected'), false);
    fire(row('firmware'), 'keydown', 'Enter');
    assert.equal(inspected(), 'firmware');
    const chip = cell('firmware', 'supplier').querySelector('button[data-role="chip"]');
    assert.ok(chip);
    fire(chip, 'click');
    assert.equal(inspected(), 'Ann');
    assert.equal(rows().some((item) => item.hasAttribute('aria-selected')), false);
    tab('relationships');
    const targets = rows().filter((item) => item.querySelector(cellSelector('id'))?.textContent === 'urn:r3');
    assert.equal(targets.length, 2);
    fire(targets[1] ?? targets[0]!, 'click');
    assert.deepEqual(rows().filter((item) => item.hasAttribute('aria-selected')), targets);
  });

  it('opens the full content of a cell with more values than it shows in a popup that Escape closes', () => {
    const { cell, fire, find, root, document, inspected } = open();
    const hashes = cell('firmware', 'hashes').querySelector('button[data-role="cell-overflow"]');
    assert.ok(hashes);
    assert.deepEqual([...hashes.children].map((part) => [part.className, part.textContent]), [['cell-text', `sha256: ${'a'.repeat(12)}…`], ['cell-more', '+1']]);
    fire(hashes, 'click');
    const popup = find('[data-role="cell-popup"]');
    assert.deepEqual([...popup.querySelectorAll('li')].map((item) => item.textContent), [`sha256: ${'a'.repeat(64)}`, `sha512: ${'b'.repeat(128)}`]);
    assert.match(popup.textContent ?? '', /verifiedUsing/);
    assert.match(popup.textContent ?? '', /firmware/);
    assert.equal(inspected(), '');
    fire(document.body, 'keydown', 'Escape');
    assert.equal(root.querySelector('[data-role="cell-popup"]'), null);
    const notice = cell('firmware', 'notice').querySelector('button[data-role="cell-overflow"]');
    assert.ok(notice);
    fire(notice, 'click');
    assert.deepEqual([...find('[data-role="cell-popup"]').querySelectorAll('li')].map((item) => item.textContent), ['Copyright firmware', 'Copyright boot']);
    fire(find('button[data-role="cell-popup-close"]'), 'click');
    assert.equal(root.querySelector('[data-role="cell-popup"]'), null);
    assert.equal(cell('library', 'hashes').querySelectorAll('button').length, 0);
  });

  it('sorts each tab by a clicked heading and keeps the sort of another tab', () => {
    const { click, names, tab, find } = open();
    click('.tabulator-header button[data-column="name"]');
    click('.tabulator-header button[data-column="name"]');
    assert.deepEqual(names(), ['tool', 'library', 'firmware']);
    assert.equal(find('.tabulator-header button[data-column="name"]').textContent, 'name ↓');
    click('.tabulator-header button[data-column="files"]');
    assert.deepEqual(names(), ['tool', 'firmware', 'library']);
    tab('files');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    tab('packages');
    assert.equal(find('.tabulator-header button[data-column="files"]').textContent, 'Files ↑');
  });

  it('puts a blank cell last in both directions of a sort', () => {
    const { click, names } = open();
    click('.tabulator-header button[data-column="supplier"]');
    assert.equal(names()[0], 'firmware');
    click('.tabulator-header button[data-column="supplier"]');
    assert.equal(names()[0], 'firmware');
  });

  it('narrows every tab by the search, by a derived cell too, and keeps the tab counts', () => {
    const { search, names, tab, counts, find } = open();
    search('mit');
    assert.deepEqual(names(), ['library']);
    assert.equal(find('[data-role="table-shown"]').textContent, 'Showing 1 of 3');
    assert.equal(counts()['packages'], '3');
    tab('files');
    assert.deepEqual(names(), []);
    search('');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
  });
});

describe('table pages', () => {
  // The validation of 2,500 packages takes as long as their rows. A schedule that drops its tasks never starts it.
  const UNCHECKED = { schedule: { soon() {}, afterPaint() {} } };
  const MANY = docOf(Array.from({ length: 2500 }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `p${String(at).padStart(4, '0')}` })));

  it('shows 1,000 rows a page, turns pages with the buttons and the page field, and goes back to the first page on a new sort', () => {
    const { names, click, find, root } = open(MANY, UNCHECKED);
    const shown = (): string[] => [names().length, names()[0]].map(String);
    assert.deepEqual(shown(), ['1000', 'p0000']);
    assert.equal(find('[data-role="table-pager"]').textContent, '‹of 3›');
    assert.equal(find<HTMLButtonElement>('button[data-role="page-previous"]').disabled, true);
    click('button[data-role="page-next"]');
    assert.deepEqual(shown(), ['1000', 'p1000']);
    const field = find<HTMLInputElement>('input[data-role="page-number"]');
    field.value = '3';
    fire(field, 'change');
    assert.deepEqual(shown(), ['500', 'p2000']);
    assert.equal(find<HTMLButtonElement>('button[data-role="page-next"]').disabled, true);
    click('.tabulator-header button[data-column="name"]');
    click('.tabulator-header button[data-column="name"]');
    assert.deepEqual(shown(), ['1000', 'p2499']);
    assert.equal(find<HTMLInputElement>('input[data-role="page-number"]').value, '1');
    assert.match(root.querySelector('[data-role="table-shown"]')?.textContent ?? '', /Showing 2500 of 2500/);
  });

  it('moves past the edge of a page with the arrow keys onto the next and the previous page', () => {
    const { row, names, inspected } = open(MANY, UNCHECKED);
    fire(row('p0999'), 'keydown', 'ArrowDown');
    assert.deepEqual([names()[0], inspected()], ['p1000', 'p1000']);
    fire(row('p1000'), 'keydown', 'ArrowUp');
    assert.deepEqual([names()[0], inspected()], ['p0000', 'p0999']);
  });

  it('keeps the focus on the pager control that turned the page, and on the page field when that control ends', () => {
    const { find, click, document } = open(MANY, UNCHECKED);
    // linkedom's focus() only sends an event and never moves activeElement, so this spy tracks the focus.
    const { focus } = globalThis.HTMLElement.prototype;
    let focused: HTMLElement | null = null;
    globalThis.HTMLElement.prototype.focus = function spy(this: HTMLElement): void {
      focused = this;
    };
    Object.defineProperty(document, 'activeElement', { configurable: true, get: () => (focused?.isConnected === true ? focused : document.body) });
    try {
      const next = find<HTMLButtonElement>('button[data-role="page-next"]');
      next.focus();
      click('button[data-role="page-next"]');
      assert.equal(document.activeElement, next);
      click('button[data-role="page-next"]');
      assert.equal(document.activeElement, find('input[data-role="page-number"]'));
    } finally {
      globalThis.HTMLElement.prototype.focus = focus;
      Reflect.deleteProperty(document, 'activeElement');
    }
  });

  it('keeps the page for a page field left empty or not a whole number', () => {
    const { find, click, names } = open(MANY, UNCHECKED);
    click('button[data-role="page-next"]');
    const field = find<HTMLInputElement>('input[data-role="page-number"]');
    for (const typed of ['', '1.5', '-1']) {
      field.value = typed;
      fire(field, 'change');
      assert.deepEqual([names()[0], field.value], ['p1000', '2'], typed);
    }
  });

  it('goes back to the first page on another tab and on a new query of the graph', () => {
    const { click, names, tab, search } = open(MANY, UNCHECKED);
    click('button[data-role="page-next"]');
    tab('files');
    tab('packages');
    assert.equal(names()[0], 'p0000');
    click('button[data-role="page-next"]');
    search('p');
    assert.equal(names()[0], 'p0000');
  });

  it('goes to the top on a new sort', async (t) => {
    // Tabulator warns once of the pinned column.
    t.mock.method(console, 'warn', () => {});
    const { names, find, click } = open(docOf(['b', 'a'].map((name) => ({ type: 'software_Package', spdxId: `urn:${name}`, name }))), { grid: mountTabulator });
    const drawn = async (first: string): Promise<void> => {
      for (let turn = 0; turn < 200 && names()[0] !== first; turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
      // The table takes its place in the turn after its rows.
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(names()[0], first);
    };
    await drawn('b');
    const holder = find('.tabulator-tableholder');
    holder.scrollTop = 40;
    click('.tabulator-header button[data-column="name"]');
    await drawn('a');
    assert.notEqual(holder.scrollTop, 40);
  });

  it('closes the menu of a row when the page turns, as after a long press that leaves the page field', () => {
    const { find, click, names, root } = open(MANY, UNCHECKED);
    const field = find<HTMLInputElement>('input[data-role="page-number"]');
    field.value = '2';
    click(`${ROW} button[data-role="row-menu-open"]`);
    assert.ok(root.querySelector('[data-role="row-menu"]'));
    fire(field, 'change');
    assert.equal(names()[0], 'p1000');
    assert.equal(root.querySelector('[data-role="row-menu"]'), null);
  });

  it('shows no page field on a tab of at most 1,000 rows', () => {
    const { root } = open();
    assert.equal(root.querySelector('[data-role="table-pager"]'), null);
  });
});

describe('headings and the column picker', () => {
  const headings = (root: Element): string[] => [...root.querySelectorAll('.tabulator-header button[data-column]')].map((item) => item.getAttribute('data-column') ?? '');
  const levelOf = (root: Element, column: string): string | null => root.querySelector(`.tabulator-header button[data-column="${column}"]`)?.closest('.tabulator-col')?.getAttribute('data-level') ?? null;

  it('heads a column with its SPDX name in both languages and translates only a derived heading and the tooltip', () => {
    const { find, click } = open();
    const title = (column: string): HTMLElement => find(`.tabulator-header button[data-column="${column}"]`);
    assert.equal(title('version').textContent, 'software_packageVersion');
    assert.equal(title('version').title, 'Version · Required');
    assert.equal(title('files').textContent, 'Files');
    assert.equal(title('files').title, 'Files');
    click('button[data-lang="ja"]');
    assert.equal(title('version').textContent, 'software_packageVersion');
    assert.equal(title('version').title, 'バージョン · 必須');
    assert.equal(title('files').textContent, 'ファイル数');
  });

  it('tints a heading by its level and leaves a derived one plain', () => {
    const { root, tab } = open();
    assert.equal(levelOf(root, 'name'), 'required');
    assert.equal(levelOf(root, 'homePage'), 'recommended');
    assert.equal(levelOf(root, 'type'), 'optional');
    assert.equal(levelOf(root, 'notice'), null);
    tab('files');
    assert.equal(levelOf(root, 'name'), 'required');
    assert.equal(levelOf(root, 'contentType'), 'optional');
    assert.equal(levelOf(root, 'package'), null);
  });

  it('offers the picker on every tab that is a grid, as the same icon button, and not on the Document tab', () => {
    const { root, tab, click } = open();
    const button = (): HTMLElement | null => root.querySelector<HTMLElement>('[data-role="columns-open"]');
    for (const [id, expected] of [['packages', true], ['files', true], ['licenses', true], ['relationships', true], ['document', false], ['other', true]] as const) {
      tab(id);
      assert.equal(button() !== null, expected, id);
      if (!expected) continue;
      assert.ok(button()?.querySelector('svg.icon path'), id);
      assert.equal(button()?.getAttribute('aria-label'), 'Show or hide columns', id);
      assert.equal(button()?.title, 'Show or hide columns', id);
      assert.equal(button()?.textContent, '', id);
    }
    click('button[data-lang="ja"]');
    assert.equal(button()?.getAttribute('aria-label'), '列の表示と非表示を選ぶ');
    assert.equal(button()?.title, '列の表示と非表示を選ぶ');
  });

  it('hides a column of the Licenses, the Relationships, and the Other tab, each with its own choice', () => {
    const { root, find, fire, click, tab } = open();
    const hide = (column: string): void => {
      click('[data-role="columns-open"]');
      const check = find<HTMLInputElement>(`[data-role="column-picker"] input[data-column="${column}"]`);
      assert.equal(root.querySelector('[data-role="column-picker"] input[data-column="name"], [data-role="column-picker"] input[data-column="from"]'), null);
      check.checked = false;
      fire(check, 'change');
      click('[data-role="columns-close"]');
    };
    tab('licenses');
    hide('usedBy');
    assert.deepEqual(headings(root), ['name', 'kind', 'text', 'comment', 'id']);
    tab('relationships');
    assert.equal(root.querySelector('[data-role="columns-hidden"]'), null);
    hide('scope');
    hide('class');
    assert.deepEqual(headings(root), ['from', 'relationshipType', 'to', 'comment', 'id']);
    assert.equal(find('[data-role="columns-hidden"]').textContent, '2 hidden');
    tab('other');
    hide('profile');
    assert.deepEqual(headings(root), ['name', 'type', 'purpose', 'summary', 'comment', 'id']);
    tab('licenses');
    assert.deepEqual(headings(root), ['name', 'kind', 'text', 'comment', 'id']);
    assert.equal(find('[data-role="columns-hidden"]').textContent, '1 hidden');
    click('[data-role="columns-open"]');
    click('[data-role="columns-all"]');
    assert.deepEqual(headings(root), ['name', 'kind', 'text', 'comment', 'usedBy', 'id']);
  });

  it('hides and shows a column, keeps the choice of each tab, and never offers the first column', () => {
    const { root, find, fire, click, tab, cell } = open();
    const toggle = (column: string): void => {
      const check = find<HTMLInputElement>(`[data-role="column-picker"] input[data-column="${column}"]`);
      check.checked = !check.checked;
      fire(check, 'change');
    };
    click('[data-role="columns-open"]');
    const offered = [...find('[data-role="column-picker"]').querySelectorAll('input[data-role="column-toggle"]')].map((check) => check.getAttribute('data-column'));
    assert.equal(offered.includes('name'), false);
    assert.equal(offered.length, headings(root).length - 1);
    assert.deepEqual([...find('[data-role="column-legend"]').children].map((entry) => entry.textContent), ['Required', 'Recommended', 'Optional']);
    toggle('id');
    toggle('cpe');
    assert.ok(root.querySelector('[data-role="column-picker"]'));
    assert.equal(headings(root).includes('id'), false);
    assert.equal(headings(root).includes('cpe'), false);
    assert.equal(root.querySelector(cellSelector('id')), null);
    assert.equal(cell('firmware', 'supplier').textContent, 'Ann');
    assert.equal(find('[data-role="columns-hidden"]').textContent, '2 hidden');
    toggle('id');
    assert.equal(headings(root).includes('id'), true);
    assert.equal(find('[data-role="columns-hidden"]').textContent, '1 hidden');
    tab('files');
    assert.equal(headings(root).includes('id'), true);
    assert.equal(root.querySelector('[data-role="columns-hidden"]'), null);
    tab('packages');
    assert.equal(headings(root).includes('cpe'), false);
    click('[data-role="columns-open"]');
    click('[data-role="columns-all"]');
    assert.equal(headings(root).includes('cpe'), true);
    assert.equal(root.querySelector('[data-role="columns-hidden"]'), null);
    click('[data-role="columns-close"]');
    assert.equal(root.querySelector('[data-role="column-picker"]'), null);
  });

  it('searches inside the shown tab only, beside the column filters, and leaves the search of the document alone', () => {
    const { root, find, fire, click, tab, names, counts, search, seen } = open();
    const field = (): HTMLInputElement => find<HTMLInputElement>('.table-status input[data-role="table-search"]');
    const within = (value: string): void => {
      field().value = value;
      fire(field(), 'input');
    };
    assert.equal(field().placeholder, 'Search in this table');
    assert.equal(field().getAttribute('aria-label'), 'Search in this table');
    assert.match(field().title, /^Search in this table: /);
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').placeholder, 'Search the whole document');
    assert.equal(find('[data-role="columns-open"]').nextElementSibling === field() || find('[data-role="columns-open"]').parentElement?.nextElementSibling === field(), true);

    const kept = field();
    within('URN:LIB');
    assert.deepEqual(names(), ['library']);
    assert.equal(find('[data-role="table-shown"]').textContent, 'Showing 1 of 3');
    assert.equal(field(), kept);
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '3', licenses: '1', relationships: '5', document: '1', other: '1' });
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').value, '');
    tab('files');
    assert.equal(field().value, '');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    within('boot');
    assert.deepEqual(names(), ['boot.bin']);
    tab('packages');
    assert.equal(field().value, 'URN:LIB');
    assert.deepEqual(names(), ['library']);
    click('button[data-role="graph-view"]');
    assert.equal(seen.at(-1)?.nodes.length, 9);
    click('button[data-role="table-view"]');

    within('aaaaaaaa');
    assert.deepEqual(names(), ['firmware']);
    within('urn:ann');
    assert.deepEqual(names(), []);
    within('');
    search('urn:ann');
    assert.deepEqual(names(), ['firmware']);
    search('');

    within('i');
    assert.deepEqual(names(), ['firmware', 'library']);
    click('button[data-role="column-filter"][data-filter-column="supplier"]');
    const blank = find<HTMLInputElement>('[data-role="filter-popup"] input[data-role="filter-value"][data-value=""]');
    blank.checked = false;
    fire(blank, 'change');
    fire(find('[data-role="filter-popup"]'), 'submit');
    assert.deepEqual(names(), ['firmware']);
    click('[data-role="filters-clear"]');
    assert.deepEqual(names(), ['firmware', 'library']);
    assert.equal(field().value, 'i');

    fire(field(), 'keydown', 'Escape');
    assert.equal(field().value, '');
    assert.deepEqual(names(), ['firmware', 'library', 'tool']);

    tab('document');
    assert.equal(field().hidden, true);
    tab('relationships');
    assert.equal(field().hidden, false);
    within('dependsOn');
    assert.equal(find('[data-role="table-shown"]').textContent, 'Showing 2 of 5');
    click('button[data-lang="ja"]');
    assert.equal(field().placeholder, 'この表内を検索');
    assert.equal(field().getAttribute('aria-label'), 'この表内を検索');
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').placeholder, '文書全体を検索');
    assert.equal(root.querySelectorAll('input[data-role="table-search"]').length, 1);
  });

  it('clears the filter of a column that is hidden', () => {
    const { root, find, fire, click, names } = open();
    click('button[data-role="column-filter"][data-filter-column="supplier"]');
    const blank = find<HTMLInputElement>('[data-role="filter-popup"] input[data-role="filter-value"][data-value=""]');
    blank.checked = false;
    fire(blank, 'change');
    fire(find('[data-role="filter-popup"]'), 'submit');
    assert.deepEqual(names(), ['firmware']);
    click('[data-role="columns-open"]');
    const check = find<HTMLInputElement>('[data-role="column-picker"] input[data-column="supplier"]');
    check.checked = false;
    fire(check, 'change');
    assert.deepEqual(names(), ['firmware', 'library', 'tool']);
    assert.equal(root.querySelector('[data-role="filters-clear"]'), null);
  });
});

describe('collapsing the toolbar of the header', () => {
  it('collapses to a bar with the control that opens it, stays collapsed across views and selections, and opens again', () => {
    const { root, find, click, row, fire } = open();
    const shell = find('.shell');
    const toggle = find('header button[data-role="header-collapse"]');
    assert.equal(find('header').lastElementChild, toggle);
    assert.equal(shell.getAttribute('data-header'), 'open');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(toggle.getAttribute('aria-controls'), find('header').id);
    assert.equal(toggle.getAttribute('aria-label'), 'Collapse the header');
    assert.equal(toggle.title, 'Collapse the header');
    assert.ok(toggle.querySelector('svg.icon path'));
    click('header button[data-role="header-collapse"]');
    assert.equal(shell.getAttribute('data-header'), 'collapsed');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(toggle.getAttribute('aria-label'), 'Expand the header');
    assert.equal(toggle.title, 'Expand the header');
    fire(row('library'), 'click');
    click('button[data-role="details-panel-collapse"]');
    click('button[data-role="graph-view"]');
    assert.equal(shell.getAttribute('data-header'), 'collapsed');
    assert.equal(shell.getAttribute('data-shown-view'), 'graph');
    click('button[data-role="table-view"]');
    assert.equal(shell.getAttribute('data-header'), 'collapsed');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    assert.equal(find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
    click('button[data-lang="ja"]');
    assert.equal(toggle.getAttribute('aria-label'), 'ヘッダーを展開');
    click('button[data-lang="en"]');
    click('header button[data-role="header-collapse"]');
    assert.equal(shell.getAttribute('data-header'), 'open');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(root.querySelectorAll('button[data-role="header-collapse"]').length, 1);
  });

  it('closes the Menu panel when the toolbar collapses', () => {
    const { find, click } = open();
    click('button[data-role="menu"]');
    assert.equal(find('[data-role="menu-panel"]').hidden, false);
    click('header button[data-role="header-collapse"]');
    assert.equal(find('[data-role="menu-panel"]').hidden, true);
    assert.equal(find('button[data-role="menu"]').getAttribute('aria-expanded'), 'false');
  });
});

describe('collapsing the details panel', () => {
  it('collapses to a bar that names the selection, stays collapsed on a selection, and opens from the bar', () => {
    const { root, find, click, row, fire, inspected } = open();
    const shell = find('.shell');
    const toggle = find('button[data-role="details-panel-collapse"]');
    const label = (): string | null => find('[data-role="details-panel-label"]').textContent;
    assert.equal(find('#side').firstElementChild?.getAttribute('data-role'), 'details-panel-bar');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(toggle.getAttribute('aria-label'), 'Collapse the details panel');
    assert.equal(label(), 'No object is selected');
    click('button[data-role="details-panel-collapse"]');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(toggle.getAttribute('aria-label'), 'Expand the details panel');
    fire(row('library'), 'click');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    assert.equal(label(), 'library · software_Package');
    assert.equal(inspected(), 'library');
    click('button[data-lang="ja"]');
    assert.equal(toggle.getAttribute('aria-label'), '詳細パネルを展開');
    click('button[data-lang="en"]');
    click('button[data-role="details-panel-collapse"]');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
    assert.equal(label(), 'library · software_Package');
    assert.ok(root.querySelector('#side #details-panel'));
  });

  it('stays collapsed across the two views and a selection in the graph', () => {
    const { find, click, row, fire } = open();
    const shell = find('.shell');
    click('button[data-role="mode-edit"]');
    click('button[data-role="details-panel-collapse"]');
    click('button[data-role="graph-view"]');
    assert.equal(shell.getAttribute('data-side'), 'on');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    click('button[data-role="table-view"]');
    fire(row('tool'), 'click');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    assert.equal(find('[data-role="details-panel-label"]').textContent, 'tool · software_Package');
  });

  it('opens for a request that names the panel: a cell that the details panel edits, the Menu entry, and the Menu switch', () => {
    const { find, click, cell, fire } = open();
    const shell = find('.shell');
    const collapsed = (): void => {
      click('button[data-role="details-panel-collapse"]');
      assert.equal(shell.getAttribute('data-collapsed'), 'on');
    };
    click('button[data-role="mode-edit"]');
    collapsed();
    fire(cell('firmware', 'hashes'), 'dblclick');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
    collapsed();
    click('[data-role="menu-validation"]');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
    collapsed();
    const side = find<HTMLInputElement>('input[data-role="details-panel-toggle"]');
    side.checked = true;
    fire(side, 'change');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
  });
});

describe('row menu and package scope', () => {
  it('opens the row menu from the button, a right click, and the context menu key', () => {
    const { row, fire, find, root, document, tab } = open();
    const items = (): (string | undefined)[] => [...root.querySelectorAll<HTMLElement>('[data-role="row-menu"] button')].map((item) => item.dataset['role']);
    fire(find(`${ROW} button[data-role="row-menu-open"]`), 'click');
    assert.deepEqual(items(), ['menu-package-graph', 'menu-show-packages', 'menu-scope', 'menu-details']);
    assert.equal(find('[data-role="row-menu"]').getAttribute('role'), 'menu');
    fire(document.body, 'keydown', 'Escape');
    assert.equal(root.querySelector('[data-role="row-menu"]'), null);
    fire(row('library'), 'contextmenu');
    assert.equal(items().length, 4);
    fire(find('button[data-role="menu-details"]'), 'click');
    assert.equal(root.querySelector('[data-role="row-menu"]'), null);
    assert.equal(root.querySelector<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]')?.value, 'library');
    fire(row('tool'), 'keydown', 'ContextMenu');
    assert.equal(items().length, 4);
    tab('files');
    assert.equal(root.querySelector('[data-role="row-menu"]'), null);
    fire(row('lib.c'), 'contextmenu');
    assert.deepEqual(items(), ['menu-details', 'menu-show-graph']);
  });

  it('scopes Files and Relationships to a package, marks its row, and clears with the chip or Undo', () => {
    const { row, fire, find, root, tab, names, counts, click, rows, table } = open();
    fire(row('library'), 'contextmenu');
    fire(find('button[data-role="menu-scope"]'), 'click');
    assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Scope: library×');
    assert.equal(row('library').className, 'tabulator-row row-marked');
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '1', licenses: '1', relationships: '3', document: '1', other: '1' });
    tab('files');
    assert.deepEqual(names(), ['lib.c']);
    tab('relationships');
    assert.deepEqual(table('id').flat(), ['urn:r2', 'urn:r3', 'urn:r4']);
    click('.table-status button[data-role="scope-clear"]');
    assert.equal(root.querySelector('[data-role="scope-chip"]'), null);
    assert.equal(rows().length, 5);
    click('button[data-role="undo"]');
    assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Scope: library×');
    assert.equal(rows().length, 3);
    click('button[data-role="undo"]');
    assert.equal(root.querySelector('[data-role="scope-chip"]'), null);
    assert.equal(find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
  });
});

describe('hiding a column from its heading', () => {
  const menuOf = (page: ReturnType<typeof open>, column: string): boolean => page.fire(page.find(`.tabulator-header button[data-column="${column}"]`).parentElement as Element, 'contextmenu');
  const heads = (page: ReturnType<typeof open>): string[] => [...page.root.querySelectorAll('.tabulator-header button[data-column]')].map((button) => button.getAttribute('data-column') ?? '');
  const strips = (page: ReturnType<typeof open>): HTMLButtonElement[] => [...page.root.querySelectorAll<HTMLButtonElement>('.tabulator-header button[data-role="column-strip"]')];

  it('opens a menu with the filter and the hide item, and prevents the browser menu on the heading only', () => {
    const page = open();
    const heading = page.find('.tabulator-header button[data-column="supplier"]').parentElement as Element;
    const event = new (page.document.defaultView as Window & typeof globalThis).Event('contextmenu', { bubbles: true, cancelable: true });
    heading.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.deepEqual([...page.root.querySelectorAll('[data-role="column-menu"] button')].map((button) => button.getAttribute('data-role')), ['column-menu-sort-asc', 'column-menu-sort-desc', 'column-menu-filter', 'column-menu-copy', 'column-menu-select', 'column-menu-hide', 'column-menu-columns']);
    const elsewhere = new (page.document.defaultView as Window & typeof globalThis).Event('contextmenu', { bubbles: true, cancelable: true });
    page.find('.table-status').dispatchEvent(elsewhere);
    assert.equal(elsewhere.defaultPrevented, false);
  });

  it('sorts in the direction of the item, whatever the order was', () => {
    const page = open();
    const sorted = (item: string): (string | null | undefined)[] => {
      menuOf(page, 'name');
      page.click(`button[data-role="column-menu-${item}"]`);
      return [page.root.querySelector('[data-role="column-menu"]')?.tagName, page.find('.tabulator-header button[data-column="name"]').closest('.tabulator-col')?.getAttribute('aria-sort')];
    };
    assert.deepEqual(['sort-desc', 'sort-desc', 'sort-asc', 'sort-asc'].map(sorted), ['descending', 'descending', 'ascending', 'ascending'].map((order) => [undefined, order]));
  });

  it('opens the picker of the columns', () => {
    const page = open();
    menuOf(page, 'supplier');
    page.click('button[data-role="column-menu-columns"]');
    assert.equal(page.root.querySelector('[data-role="column-menu"]'), null);
    assert.ok(page.find('[data-role="column-picker"] input[data-column="supplier"]'));
  });

  it('closes the menu on Select column and leaves the column in place', () => {
    const page = open();
    const before = heads(page);
    menuOf(page, 'supplier');
    assert.equal(page.find('button[data-role="column-menu-select"]').textContent, 'Select column');
    page.click('button[data-role="column-menu-select"]');
    assert.equal(page.root.querySelector('[data-role="column-menu"]'), null);
    assert.deepEqual(heads(page), before);
  });

  it('leaves a strip button in place of the hidden column, and a click on the strip brings the column back', () => {
    const page = open();
    const before = heads(page);
    assert.ok(before.includes('supplier'));
    menuOf(page, 'supplier');
    page.click('button[data-role="column-menu-hide"]');
    assert.equal(page.root.querySelector('[data-role="column-menu"]'), null);
    assert.equal(heads(page).includes('supplier'), false);
    const [strip] = strips(page);
    assert.equal(strips(page).length, 1);
    assert.equal(strip?.getAttribute('aria-label'), 'Show column: suppliedBy');
    assert.equal(page.root.querySelectorAll(ROW).length, 3);
    page.fire(strip as Element, 'click');
    assert.deepEqual(heads(page), before);
    assert.equal(strips(page).length, 0);
  });

  it('does nothing on a right click of a strip', () => {
    const page = open();
    menuOf(page, 'supplier');
    page.click('button[data-role="column-menu-hide"]');
    const view = page.document.defaultView as Window & typeof globalThis;
    const event = new view.Event('contextmenu', { bubbles: true, cancelable: true });
    strips(page)[0]?.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
    assert.equal(page.root.querySelector('[data-role="column-menu"]'), null);
  });

  it('cannot hide the first column: the item is disabled with a reason and the column stays', () => {
    const page = open();
    menuOf(page, 'name');
    const hide = page.find<HTMLButtonElement>('button[data-role="column-menu-hide"]');
    assert.equal(hide.disabled, true);
    assert.equal(hide.getAttribute('aria-disabled'), 'true');
    assert.equal(hide.title, 'The first column always stays visible');
    page.fire(hide, 'click');
    assert.equal(heads(page)[0], 'name');
    assert.equal(strips(page).length, 0);
  });

  it('keeps the hidden columns of one tab out of the others and out of the exported document', () => {
    const page = open();
    const before = JSON.stringify(graphOf(page.mounted.getDocument()));
    menuOf(page, 'supplier');
    page.click('button[data-role="column-menu-hide"]');
    assert.equal(JSON.stringify(graphOf(page.mounted.getDocument())), before);
    page.tab('files');
    assert.equal(strips(page).length, 0);
    page.tab('packages');
    assert.equal(strips(page).length, 1);
  });

  it('expands every strip when the column picker says Show all', () => {
    const page = open();
    menuOf(page, 'supplier');
    page.click('button[data-role="column-menu-hide"]');
    menuOf(page, 'cpe');
    page.click('button[data-role="column-menu-hide"]');
    assert.equal(strips(page).length, 2);
    page.click('[data-role="columns-open"]');
    page.click('button[data-role="columns-all"]');
    assert.equal(strips(page).length, 0);
    assert.ok(heads(page).includes('supplier') && heads(page).includes('cpe'));
  });

  it('an unchecked column in the picker leaves the table without a strip', () => {
    const page = open();
    page.click('[data-role="columns-open"]');
    const box = page.find<HTMLInputElement>('input[data-role="column-toggle"][data-column="supplier"]');
    box.checked = false;
    page.fire(box, 'change');
    assert.equal(heads(page).includes('supplier'), false);
    assert.equal(strips(page).length, 0);
  });

  it('keeps the place of the table from side to side when two columns leave before Tabulator has drawn', async () => {
    const { warn } = console;
    // Tabulator warns once of the pinned column, which test/grid-contract.test.ts holds.
    console.warn = () => {};
    try {
      const page = open(SAMPLE, { grid: mountTabulator });
      const holder = (): HTMLElement | null => page.root.querySelector<HTMLElement>('.tabulator-tableholder');
      const drawn = async (): Promise<HTMLElement> => {
        for (let turn = 0; turn < 200 && page.rows().length === 0; turn += 1) await new Promise((resolve) => setTimeout(resolve, 5));
        // The table takes its place in the turn after its rows.
        await new Promise((resolve) => setTimeout(resolve, 0));
        return holder() as HTMLElement;
      };
      (await drawn()).scrollLeft = 300;
      page.click('[data-role="columns-open"]');
      for (const column of ['supplier', 'cpe']) {
        const box = page.find<HTMLInputElement>(`input[data-role="column-toggle"][data-column="${column}"]`);
        box.checked = false;
        page.fire(box, 'change');
        assert.equal(holder(), null, 'Tabulator draws after a wait');
      }
      assert.equal((await drawn()).scrollLeft, 300);
    } finally {
      console.warn = warn;
    }
  });
});
