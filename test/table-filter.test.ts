import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NESTED, open } from './support/table-page.ts';

describe('column filters', () => {
  const FILTERED = JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [
      { type: 'Organization', spdxId: 'urn:acme', name: 'Acme' },
      { type: 'software_Package', spdxId: 'urn:p1', name: 'installer', software_primaryPurpose: 'install', suppliedBy: 'urn:acme', software_packageVersion: '10.0' },
      { type: 'software_Package', spdxId: 'urn:p2', name: 'libfoo', software_primaryPurpose: 'library', suppliedBy: 'urn:acme', software_packageVersion: '2.0' },
      { type: 'software_Package', spdxId: 'urn:p3', name: 'libbar', software_primaryPurpose: 'library' },
      { type: 'software_File', spdxId: 'urn:f1', name: 'a.tar', software_primaryPurpose: 'archive' },
      { type: 'software_File', spdxId: 'urn:f2', name: 'b.c', software_primaryPurpose: 'source' },
    ],
  });

  function openFiltered(source: string = FILTERED) {
    const page = open(source);
    const { root, find, fire } = page;
    const funnel = (column: string): HTMLElement => find(`.tabulator-header button[data-role="column-filter"][data-filter-column="${column}"]`);
    const popup = (): HTMLElement | null => root.querySelector<HTMLElement>('[data-role="filter-popup"]');
    const values = (): string[] => [...root.querySelectorAll<HTMLElement>('[data-role="filter-values"] li')].filter((item) => !item.hidden).map((item) => item.textContent ?? '');
    const check = (value: string, on: boolean): void => {
      const box = find<HTMLInputElement>(`input[data-role="filter-value"][data-value="${value}"]`);
      box.checked = on;
      fire(box, 'change');
    };
    const apply = (): boolean => fire(find('[data-role="filter-popup"]'), 'submit');
    const shown = (): string => find('[data-role="table-shown"]').textContent ?? '';
    return { ...page, funnel, popup, values, check, apply, shown };
  }

  it('opens from the funnel button and from a right click on the heading, and Escape closes it', () => {
    const { funnel, popup, values, fire, find, document } = openFiltered();
    assert.equal(funnel('purpose').getAttribute('aria-label'), 'Filter: software_primaryPurpose');
    assert.equal(funnel('purpose').getAttribute('aria-pressed'), 'false');
    fire(funnel('purpose'), 'click');
    assert.equal(popup()?.getAttribute('role'), 'dialog');
    assert.equal(popup()?.getAttribute('aria-label'), 'Filter: software_primaryPurpose');
    assert.deepEqual(values(), ['install1', 'library2']);
    fire(document.body, 'keydown', 'Escape');
    assert.equal(popup(), null);
    const heading = find('.tabulator-header button[data-column="supplier"]').parentElement;
    assert.ok(heading);
    fire(heading, 'contextmenu');
    assert.equal(popup(), null);
    fire(find('[data-role="column-menu"] button[data-role="column-menu-filter"]'), 'click');
    assert.deepEqual(values(), ['Acme2', '(blank)1']);
  });

  it('clears the filter of one column from the menu of its heading, which has the item only then', () => {
    const { funnel, check, apply, names, fire, find, root } = openFiltered();
    const menuOf = (column: string): void => void fire(find(`.tabulator-header button[data-column="${column}"]`).parentElement!, 'contextmenu');
    fire(funnel('purpose'), 'click');
    check('install', false);
    apply();
    assert.equal(names().length, 2);
    menuOf('supplier');
    assert.equal(root.querySelector('[data-role="column-menu-filter-clear"]'), null);
    menuOf('purpose');
    fire(find('button[data-role="column-menu-filter-clear"]'), 'click');
    assert.equal(names().length, 3);
    assert.equal(funnel('purpose').getAttribute('aria-pressed'), 'false');
  });

  it('lists the values of a column in numeric order', () => {
    const { funnel, values, fire } = openFiltered();
    fire(funnel('version'), 'click');
    assert.deepEqual(values(), ['2.01', '10.01', '(blank)1']);
  });

  it('opens the filter from the funnel while no column menu is open', () => {
    const { funnel, root, fire } = openFiltered();
    fire(funnel('purpose'), 'click');
    assert.equal(root.querySelector('[data-role="column-menu"]'), null);
  });

  it('keeps the rows of the checked values, marks the heading, and counts what is shown', () => {
    const { funnel, check, apply, names, shown, popup, fire, find, root } = openFiltered();
    fire(funnel('purpose'), 'click');
    check('install', false);
    assert.equal(find<HTMLInputElement>('input[data-role="filter-all"]').checked, false);
    apply();
    assert.equal(popup(), null);
    assert.deepEqual(names(), ['libfoo', 'libbar']);
    assert.equal(shown(), 'Showing 2 of 3');
    assert.equal(funnel('purpose').getAttribute('aria-pressed'), 'true');
    assert.equal(funnel('name').getAttribute('aria-pressed'), 'false');
    fire(funnel('purpose'), 'click');
    assert.equal(find<HTMLInputElement>('input[data-role="filter-value"][data-value="install"]').checked, false);
    assert.equal(find<HTMLInputElement>('input[data-role="filter-value"][data-value="library"]').checked, true);
    fire(find('button[data-role="filter-clear"]'), 'click');
    assert.deepEqual(names(), ['installer', 'libfoo', 'libbar']);
    assert.equal(root.querySelector('button[data-role="filters-clear"]'), null);
  });

  it('combines the filters of two columns and clears them all with one control', () => {
    const { funnel, check, apply, names, shown, values, fire, find, root } = openFiltered();
    fire(funnel('purpose'), 'click');
    check('install', false);
    apply();
    fire(funnel('supplier'), 'click');
    assert.deepEqual(values(), ['Acme1', '(blank)1']);
    check('', false);
    apply();
    assert.deepEqual(names(), ['libfoo']);
    assert.equal(shown(), 'Showing 1 of 3');
    fire(find('button[data-role="filters-clear"]'), 'click');
    assert.deepEqual(names(), ['installer', 'libfoo', 'libbar']);
    assert.equal(root.querySelector('button[data-role="filters-clear"]'), null);
    assert.equal(funnel('purpose').getAttribute('aria-pressed'), 'false');
  });

  it('filters by contained text, offers only text for a long column, and unchecks all at once', () => {
    const { funnel, apply, names, values, fire, find, root, document } = openFiltered();
    fire(funnel('id'), 'click');
    assert.equal(root.querySelector('[data-role="filter-values"]'), null);
    const contains = find<HTMLInputElement>('input[data-role="filter-contains"]');
    contains.value = ' URN:P2 ';
    apply();
    assert.deepEqual(names(), ['libfoo']);
    fire(funnel('id'), 'click');
    assert.equal(find<HTMLInputElement>('input[data-role="filter-contains"]').value, 'URN:P2');
    fire(document.body, 'keydown', 'Escape');
    fire(find('button[data-role="filters-clear"]'), 'click');
    fire(funnel('name'), 'click');
    const text = find<HTMLInputElement>('input[data-role="filter-contains"]');
    text.value = 'lib';
    fire(text, 'input');
    assert.deepEqual(values(), ['libbar1', 'libfoo1']);
    const all = find<HTMLInputElement>('input[data-role="filter-all"]');
    all.checked = false;
    fire(all, 'change');
    assert.equal(find<HTMLInputElement>('input[data-role="filter-value"][data-value="libfoo"]').checked, false);
    apply();
    assert.deepEqual(names(), []);
  });

  it('offers only text for a column of lists and for the comment of a relationship', () => {
    const { funnel, fire, root, tab, document } = openFiltered(NESTED);
    for (const column of ['hashes', 'notice']) {
      fire(funnel(column), 'click');
      assert.equal(root.querySelector('[data-role="filter-values"]'), null, column);
      fire(document.body, 'keydown', 'Escape');
    }
    tab('relationships');
    fire(funnel('comment'), 'click');
    assert.equal(root.querySelector('[data-role="filter-values"]'), null);
  });

  it('lists at most 300 values of a column, says how many more there are, and narrows the list by text', () => {
    const many = JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': Array.from({ length: 305 }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `pkg-${String(at).padStart(3, '0')}` })),
    });
    const { funnel, values, fire, find, root } = openFiltered(many);
    fire(funnel('name'), 'click');
    assert.equal(values().length, 300);
    assert.equal(root.querySelectorAll('[data-role="filter-values"] li').length, 300);
    assert.match(find('[data-role="filter-more"]').textContent ?? '', /5/);
    const text = find<HTMLInputElement>('input[data-role="filter-contains"]');
    text.value = 'pkg-12';
    fire(text, 'input');
    const narrowed = values();
    assert.equal(narrowed.length, 10);
    assert.equal(narrowed.every((value) => value.startsWith('pkg-12')), true);
  });

  it('lists every value of a column that has 300 or fewer, with no note about more', () => {
    const few = JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': Array.from({ length: 300 }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `pkg-${String(at).padStart(3, '0')}` })),
    });
    const { funnel, values, fire, root } = openFiltered(few);
    fire(funnel('name'), 'click');
    assert.equal(values().length, 300);
    assert.equal(root.querySelector('[data-role="filter-more"]'), null);
  });

  it('keeps the filters of each tab apart', () => {
    const { funnel, check, apply, names, tab, fire, cell } = openFiltered();
    fire(funnel('purpose'), 'click');
    check('install', false);
    apply();
    tab('files');
    assert.deepEqual(names(), ['a.tar', 'b.c']);
    assert.deepEqual([cell('a.tar', 'purpose').textContent, cell('b.c', 'purpose').textContent], ['archive', 'source']);
    fire(funnel('purpose'), 'click');
    check('source', false);
    apply();
    assert.deepEqual(names(), ['a.tar']);
    tab('packages');
    assert.deepEqual(names(), ['libfoo', 'libbar']);
  });
});
