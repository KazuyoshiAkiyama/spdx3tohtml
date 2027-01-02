import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { text } from '../src/app/i18n.ts';
import { RELATIONSHIP_TYPES } from '../src/model/schema-facts.generated.ts';
import { resolveLayout } from '../src/config/columns.ts';
import { cellSelector, docOf, editorIn, open, openEditor, rel, SAMPLE, stored, undoDisabled } from './support/table-page.ts';

describe('editing a cell in place', () => {
  const EDITABLE_GRAPH = [
    { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
    { type: 'Person', spdxId: 'urn:bob', name: 'Bob' },
    { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware', software_packageVersion: '1.0', suppliedBy: 'urn:ann', originatedBy: ['urn:ann'], software_primaryPurpose: 'firmware', verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }] },
    { type: 'software_File', spdxId: 'urn:file', name: 'boot.bin', software_copyrightText: 'one\ntwo' },
    rel('urn:r1', 'urn:fw', 'contains', ['urn:file']),
  ];
  const EDITABLE = docOf(EDITABLE_GRAPH);
  const editableWith = (...extra: Record<string, unknown>[]) => open(docOf([...EDITABLE_GRAPH, ...extra]), { mode: 'edit' });
  const edit = () => editableWith();
  type Page = ReturnType<typeof open>;
  const begin = (page: Page, name: string, column: string): HTMLInputElement => {
    const input = openEditor(page.cell(name, column));
    assert.ok(input, `${name}.${column} has no editor`);
    return input;
  };
  const OPTION = '[data-role="combobox-option"]';
  const offered = (page: Page, scope: string): string[] => [...page.root.querySelectorAll(`${scope} ${OPTION}`)].map((item) => item.textContent ?? '');
  const counted = (page: Page, scope: string): (string | undefined)[][] => [...page.root.querySelectorAll<HTMLElement>(`${scope} ${OPTION}`)].map((item) => [item.textContent ?? '', item.dataset['count']]);
  const listOf = (page: Page, key: string): string => {
    const field = page.find(`#details-panel [data-key="${key}"]`);
    page.fire(field, 'focus');
    return `#${field.getAttribute('aria-controls')}`;
  };
  // The DOM of the tests has no focus: this reads the key of the last field that the action focused.
  const focusedBy = (act: () => void): string | undefined => {
    const { focus } = globalThis.HTMLElement.prototype;
    let key: string | undefined;
    globalThis.HTMLElement.prototype.focus = function spy(this: HTMLElement): void {
      key = this.dataset['key'];
    };
    try {
      act();
    } finally {
      globalThis.HTMLElement.prototype.focus = focus;
    }
    return key;
  };
  const purposeEditor = (page: Page): HTMLInputElement => {
    const input = begin(page, 'firmware', 'purpose');
    page.fire(input, 'focus');
    return input;
  };
  const purposeField = (page: Page): HTMLInputElement => page.find<HTMLInputElement>('#details-panel input[data-key="software_primaryPurpose"]');
  const typeText = (page: Page, input: HTMLInputElement, text: string): void => {
    input.value = text;
    page.fire(input, 'input');
  };
  const OUTSIDE_VOCABULARY = 'homemade';
  const PURPOSES = ['application', 'archive', 'bom', 'configuration', 'container', 'data', 'device', 'deviceDriver', 'diskImage', 'documentation', 'evidence', 'executable', 'file', 'filesystemImage', 'firmware', 'framework', 'install', 'library', 'manifest', 'model', 'module', 'operatingSystem', 'other', 'patch', 'platform', 'requirement', 'source', 'specification', 'test'];

  it('opens an editor with the stored value on a double click, marks the cell, keeps the editor through clicks on it, and commits on Enter as one history step even when the focus then leaves', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'version');
    assert.equal(input.value, '1.0');
    assert.equal(input.getAttribute('aria-label'), 'Edit: software_packageVersion');
    assert.equal(page.cell('firmware', 'version').classList.contains('cell-editing'), true);
    const reached: string[] = [];
    for (const type of ['click', 'dblclick']) page.row('firmware').addEventListener(type, () => reached.push(type));
    page.fire(input, 'click');
    page.fire(input, 'dblclick');
    assert.deepEqual(reached, []);
    assert.equal(editorIn(page.cell('firmware', 'version')), input);
    input.value = 'new';
    page.fire(input, 'keydown', 'Enter');
    page.fire(input, 'blur');
    assert.equal(page.cell('firmware', 'version').classList.contains('cell-editing'), false);
    assert.equal(stored(page, 2, 'software_packageVersion'), 'new');
    assert.equal(page.cell('firmware', 'version').textContent, 'new');
    assert.equal(page.inspected(), 'firmware');
    assert.equal(page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="software_packageVersion"]').value, 'new');
    page.click('button[data-role="undo"]');
    assert.equal(stored(page, 2, 'software_packageVersion'), '1.0');
    assert.equal(undoDisabled(page), true);
  });

  it('commits when the editor loses the focus, an emptied text included, and refreshes the validation', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'purpose');
    typeText(page, input, OUTSIDE_VOCABULARY);
    page.fire(input, 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), OUTSIDE_VOCABULARY);
    assert.ok([...page.root.querySelectorAll('#validation [data-role="issue"]')].some((issue) => issue.textContent?.includes('software_primaryPurpose')));
    const emptied = edit();
    const version = begin(emptied, 'firmware', 'version');
    version.value = '';
    emptied.fire(version, 'blur');
    assert.equal(stored(emptied, 2, 'software_packageVersion'), '');
    assert.equal(undoDisabled(emptied), false);
  });

  it('cancels on Escape, with and without candidates and for typed text that is a candidate, and commits nothing on the blur that follows or for an unchanged value', () => {
    const page = edit();
    const cancelled = begin(page, 'firmware', 'version');
    cancelled.value = '9.9';
    page.fire(cancelled, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'version')) === cancelled, true);
    assert.equal(page.root.querySelector<HTMLElement>('.table-floating [data-role="combobox-list"]')?.hidden, true);
    page.fire(cancelled, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'version')) === null, true);
    assert.equal(page.cell('firmware', 'version').textContent, '1.0');
    const plain = begin(page, 'firmware', 'homePage');
    plain.value = 'new';
    page.fire(plain, 'keydown', 'Escape');
    page.fire(plain, 'blur');
    assert.equal(editorIn(page.cell('firmware', 'homePage')) === null, true);
    assert.equal(stored(page, 2, 'software_homePage'), undefined);
    const candidate = purposeEditor(page);
    typeText(page, candidate, 'library');
    page.fire(candidate, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'purpose')) === candidate, true);
    assert.equal(page.root.querySelector<HTMLElement>('.table-floating [data-role="combobox-list"]')?.hidden, true);
    page.fire(candidate, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'purpose')) === null, true);
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'firmware');
    const same = begin(page, 'firmware', 'version');
    page.fire(same, 'keydown', 'Enter');
    assert.equal(page.cell('firmware', 'version').textContent, '1.0');
    assert.equal(stored(page, 2, 'software_packageVersion'), '1.0');
    assert.equal(undoDisabled(page), true);
  });

  it('closes the list that the focus opened on the first Escape and cancels on the second, for a stored value that is a candidate', () => {
    const page = edit();
    const held = purposeEditor(page);
    const list = page.find('.table-floating [data-role="combobox-list"]');
    assert.equal(list.hidden, false);
    page.fire(held, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'purpose')) === held, true);
    assert.equal(list.hidden, true);
    page.fire(held, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'purpose')) === null, true);
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'firmware');
  });

  it('offers the values that the document stores under a text property, in the cell and in the details panel', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'version');
    assert.equal(input.getAttribute('role'), 'combobox');
    assert.deepEqual(counted(page, '.table-floating'), [['1.0', '1']]);
    page.fire(input, 'keydown', 'Escape');
    page.fire(input, 'keydown', 'Escape');
    const area = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="suppliedBy"]');
    page.fire(area, 'focus');
    assert.deepEqual(counted(page, '#details-panel'), [['urn:ann', '1']]);
  });

  it('leaves Enter, the arrow keys and Escape to a field of several lines while its list is closed', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    const area = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="suppliedBy"]');
    area.value = '';
    page.fire(area, 'input');
    const list = page.find('#details-panel [data-role="combobox-list"]');
    assert.equal(list.hidden, false);
    page.fire(area, 'keydown', 'Escape');
    assert.equal(page.fire(area, 'keydown', 'ArrowDown'), false);
    assert.equal(list.hidden, true);
    area.value = 'urn:ann\n';
    page.fire(area, 'input');
    assert.equal(list.hidden, true);
    for (const key of ['Enter', 'ArrowDown', 'ArrowUp', 'Escape']) assert.equal(page.fire(area, 'keydown', key), false, key);
  });

  it('takes the arrow keys, Enter on a highlighted candidate and Escape while the list of a field of several lines is open, stores the candidate, and leaves Enter to the field when nothing is highlighted', () => {
    const page = editableWith(
      { type: 'Person', spdxId: 'urn:cat', name: 'Cat' },
      { type: 'software_Package', spdxId: 'urn:lib', name: 'library', suppliedBy: 'urn:bob' },
      { type: 'software_Package', spdxId: 'urn:tool', name: 'tool', suppliedBy: 'urn:cat' },
    );
    page.fire(page.row('firmware'), 'click');
    const area = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="suppliedBy"]');
    area.value = 'urn:';
    page.fire(area, 'input');
    assert.equal(page.find('#details-panel [data-role="combobox-list"]').hidden, false);
    assert.deepEqual(offered(page, '#details-panel'), ['urn:ann', 'urn:bob', 'urn:cat']);
    assert.equal(page.fire(area, 'keydown', 'Enter'), false);
    assert.equal(stored(page, 2, 'suppliedBy'), 'urn:ann');
    area.value = 'urn:b';
    page.fire(area, 'input');
    const list = page.find('#details-panel [data-role="combobox-list"]');
    assert.equal(page.fire(area, 'keydown', 'ArrowDown'), true);
    assert.equal(list.querySelector(OPTION)?.getAttribute('aria-selected'), 'true');
    assert.equal(page.fire(area, 'keydown', 'Enter'), true);
    assert.equal(area.value, 'urn:bob');
    assert.equal(list.hidden, true);
    assert.equal(stored(page, 2, 'suppliedBy'), 'urn:bob');
    const shown = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="suppliedBy"]');
    page.fire(shown, 'input');
    assert.equal(page.fire(shown, 'keydown', 'Escape'), true);
    assert.equal(page.find('#details-panel [data-role="combobox-list"]').hidden, true);
  });

  it('offers each class its own candidates for a key that two classes store', () => {
    const page = open(docOf([
      { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware', software_primaryPurpose: 'firmware' },
      { type: 'x_Custom', spdxId: 'urn:custom', name: 'custom', software_primaryPurpose: OUTSIDE_VOCABULARY },
    ]), { mode: 'edit' });
    page.fire(page.row('firmware'), 'click');
    page.fire(page.find('#details-panel [data-key="software_primaryPurpose"]'), 'focus');
    assert.ok(offered(page, '#details-panel').includes('install'));
    page.tab('other');
    page.fire(page.row('custom'), 'click');
    page.fire(page.find('#details-panel [data-key="software_primaryPurpose"]'), 'focus');
    assert.deepEqual(offered(page, '#details-panel'), ['firmware', OUTSIDE_VOCABULARY]);
  });

  it('offers the stored values the most frequent first, counts the vocabulary, lists a value outside it last, and offers the values stored in lists but no vocabulary for a list property held as text', () => {
    const page = editableWith(
      { type: 'software_Package', spdxId: 'urn:p2', name: 'second', software_packageVersion: '2.0', software_primaryPurpose: OUTSIDE_VOCABULARY, originatedBy: 'urn:bob', software_additionalPurpose: 'install' },
      { type: 'software_Package', spdxId: 'urn:p3', name: 'third', software_packageVersion: '2.0' },
      ...Array.from({ length: 12 }, (_, at) => ({ type: 'software_Package', spdxId: `urn:i${at}`, name: `installer ${at}`, software_primaryPurpose: 'install' })),
    );
    const version = begin(page, 'firmware', 'version');
    page.fire(version, 'focus');
    assert.deepEqual(counted(page, '.table-floating'), [['2.0', '2'], ['1.0', '1']]);
    page.fire(version, 'keydown', 'Escape');
    page.fire(version, 'keydown', 'Escape');
    const purpose = begin(page, 'firmware', 'purpose');
    page.fire(purpose, 'focus');
    assert.deepEqual(counted(page, '.table-floating'), [...PURPOSES.map((value) => [value, { firmware: '1', install: '12' }[value]]), [OUTSIDE_VOCABULARY, '1']]);
    page.fire(purpose, 'keydown', 'Escape');
    page.fire(purpose, 'keydown', 'Escape');
    page.fire(page.row('second'), 'click');
    assert.deepEqual(offered(page, listOf(page, 'originatedBy')), ['urn:ann', 'urn:bob']);
    assert.deepEqual(offered(page, listOf(page, 'software_additionalPurpose')), ['install']);
  });

  it('counts a reference once for each element that stores it, each value of a list, and the class of each element', () => {
    const page = editableWith(
      { type: 'software_Package', spdxId: 'urn:p2', name: 'second', suppliedBy: 'urn:ann', originatedBy: 'urn:bob' },
      { type: 'software_Package', spdxId: 'urn:p3', name: 'third', suppliedBy: 'urn:bob', originatedBy: ['urn:zed', 'urn:bob'] },
    );
    page.fire(page.row('second'), 'click');
    assert.deepEqual(counted(page, listOf(page, 'suppliedBy')), [['urn:ann', '2'], ['urn:bob', '1']]);
    assert.deepEqual(counted(page, listOf(page, 'originatedBy')), [['urn:bob', '2'], ['urn:ann', '1'], ['urn:zed', '1']]);
    assert.deepEqual(counted(page, listOf(page, 'type')), [['software_Package', '3'], ['Person', '2'], ['Relationship', '1'], ['software_File', '1']]);
  });

  it('offers no stored text that is empty, long, or of several lines, no value that is not text, and no value of a nested object', () => {
    const page = open(docOf([
      { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware', comment: 'mine', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'other', identifier: 'x', comment: 'a comment of a nested object' }] },
      { type: 'software_Package', spdxId: 'urn:p2', name: 'second', comment: 'one line' },
      { type: 'software_Package', spdxId: 'urn:p3', name: 'third', comment: 'two\nlines' },
      { type: 'software_Package', spdxId: 'urn:p4', name: 'fourth', comment: '' },
      { type: 'software_Package', spdxId: 'urn:p5', name: 'fifth', comment: 'x'.repeat(201) },
      { type: 'software_Package', spdxId: 'urn:p6', name: 'sixth', comment: 42 },
      { type: 'software_Package', spdxId: 'urn:p7', name: 'seventh', comment: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }] },
    ]), { mode: 'edit' });
    page.fire(page.row('firmware'), 'click');
    page.fire(page.find('#details-panel textarea[data-key="comment"]'), 'focus');
    assert.deepEqual(offered(page, '#details-panel'), ['mine', 'one line']);
  });

  it('shows the first hundred stored values and says how many more match the text', () => {
    const page = open(docOf(Array.from({ length: 107 }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `package ${at}`, software_packageVersion: `value-${at}` }))), { mode: 'edit' });
    const input = begin(page, 'package 0', 'version');
    const firstHundred = Array.from({ length: 107 }, (_, at) => `value-${at}`).sort().slice(0, 100);
    page.fire(input, 'focus');
    assert.deepEqual(offered(page, '.table-floating'), firstHundred);
    assert.equal(page.find('.table-floating [data-role="combobox-more"]').textContent, text('en', 'candidatesMore', { count: 7 }));
    typeText(page, input, 'value');
    assert.deepEqual(offered(page, '.table-floating'), firstHundred);
    assert.equal(page.find('.table-floating [data-role="combobox-more"]').textContent, text('en', 'candidatesMore', { count: 7 }));
    typeText(page, input, 'value-10');
    assert.deepEqual(offered(page, '.table-floating'), ['value-10', 'value-100', 'value-101', 'value-102', 'value-103', 'value-104', 'value-105', 'value-106']);
    assert.equal(page.root.querySelector('.table-floating [data-role="combobox-more"]'), null);
  });

  it('edits the type of a relationship with its vocabulary, counted in the document, and the source as a reference, and leaves the targets to the details panel', () => {
    const page = edit();
    page.tab('relationships');
    const cellOf = (column: string): HTMLElement => page.find(`.tabulator-tableholder ${cellSelector(column)}`);
    const input = openEditor(cellOf('relationshipType'));
    assert.ok(input);
    assert.equal(input.value, 'contains');
    page.fire(input, 'focus');
    assert.deepEqual(offered(page, '.table-floating'), RELATIONSHIP_TYPES);
    assert.deepEqual(counted(page, '.table-floating').filter(([, count]) => count !== undefined), [['contains', '1']]);
    input.value = 'dependsOn';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 4, 'relationshipType'), 'dependsOn');
    assert.equal(focusedBy(() => page.fire(cellOf('to'), 'dblclick')), 'to');
    assert.equal(editorIn(cellOf('to')), null);
    const from = openEditor(cellOf('from'));
    assert.ok(from);
    assert.equal(from.value, 'urn:fw');
    from.value = 'urn:ann';
    page.fire(from, 'keydown', 'Enter');
    assert.equal(stored(page, 4, 'from'), 'urn:ann');
  });

  it('edits the source and leaves the target to the details panel on the row of each target of a relationship', () => {
    const page = editableWith(rel('urn:r2', 'urn:fw', 'dependsOn', ['urn:ann', 'urn:bob']));
    page.tab('relationships');
    const cellOf = (column: string): HTMLElement => {
      const found = page.rows()[2]?.querySelector<HTMLElement>(cellSelector(column));
      assert.ok(found, column);
      return found;
    };
    assert.equal(cellOf('to').textContent, 'Bob');
    assert.equal(focusedBy(() => page.fire(cellOf('to'), 'dblclick')), 'to');
    assert.equal(editorIn(cellOf('to')), null);
    const from = openEditor(cellOf('from'));
    assert.ok(from);
    from.value = 'urn:bob';
    page.fire(from, 'keydown', 'Enter');
    assert.equal(stored(page, 5, 'from'), 'urn:bob');
  });

  it('edits the statement of an annotation and the identifier of a blank node in the Other tab, opens no editor for an empty summary, and offers the stored values for a class outside the schema', () => {
    const page = open(docOf([
      { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
      { type: 'Annotation', spdxId: 'urn:note', annotationType: 'review', subject: 'urn:ann', statement: 'reviewed' },
      { type: 'CreationInfo', '@id': '_:ci', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'] },
      { type: 'x_Custom', spdxId: 'urn:custom', name: 'custom', label: 'stored label' },
    ]), { mode: 'edit' });
    page.tab('other');
    const rowWith = (column: string, shown: string): HTMLElement => {
      const found = page.rows().find((row) => row.querySelector(cellSelector(column))?.textContent === shown);
      assert.ok(found, shown);
      return found;
    };
    const editorAt = (row: HTMLElement, column: string): HTMLInputElement | null => {
      const cell = row.querySelector(cellSelector(column));
      assert.ok(cell);
      return openEditor(cell);
    };
    const statement = editorAt(rowWith('summary', 'reviewed'), 'summary');
    assert.ok(statement);
    assert.equal(statement.value, 'reviewed');
    statement.value = 'approved';
    page.fire(statement, 'keydown', 'Enter');
    assert.equal(stored(page, 1, 'statement'), 'approved');
    assert.equal(editorAt(rowWith('name', 'Ann'), 'summary'), null);
    const blank = editorAt(rowWith('id', '_:ci'), 'id');
    assert.ok(blank);
    assert.equal(blank.value, '_:ci');
    page.fire(blank, 'focus');
    assert.equal(page.root.querySelector('[data-role="combobox-list"]'), null);
    blank.value = '_:info';
    page.fire(blank, 'keydown', 'Enter');
    assert.equal(stored(page, 2, '@id'), '_:info');
    page.fire(rowWith('name', 'custom'), 'click');
    page.fire(page.find('#details-panel [data-key="label"]'), 'focus');
    assert.deepEqual(offered(page, '#details-panel'), ['stored label']);
  });

  it('adds a property that the element lacks, with the vocabulary of an enum property even where no element stores it, and with no list for a free text property', () => {
    const page = edit();
    const home = begin(page, 'firmware', 'homePage');
    home.value = 'https://fw.example';
    page.fire(home, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'software_homePage'), 'https://fw.example');
    page.tab('files');
    const purpose = begin(page, 'boot.bin', 'purpose');
    assert.equal(purpose.value, '');
    page.fire(purpose, 'focus');
    assert.deepEqual(offered(page, '.table-floating'), PURPOSES);
    page.fire(purpose, 'keydown', 'Escape');
    page.fire(purpose, 'keydown', 'Enter');
    assert.equal(stored(page, 3, 'software_primaryPurpose'), undefined);
    const input = begin(page, 'boot.bin', 'contentType');
    assert.equal(input.value, '');
    page.fire(input, 'focus');
    assert.equal(page.root.querySelector('.table-floating [data-role="combobox-list"]'), null);
    input.value = 'application/octet-stream';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 3, 'contentType'), 'application/octet-stream');
    const bare = open(docOf([{ type: 'software_Package', spdxId: 'urn:p', name: 'plain' }]), { mode: 'edit' });
    const unstored = begin(bare, 'plain', 'purpose');
    bare.fire(unstored, 'focus');
    assert.deepEqual(offered(bare, '.table-floating'), PURPOSES);
  });

  it('edits a single reference as its identifier, with the stored references as candidates', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'supplier');
    assert.equal(input.value, 'urn:ann');
    page.fire(input, 'focus');
    assert.deepEqual(counted(page, '.table-floating'), [['urn:ann', '1']]);
    input.value = 'urn:bob';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'suppliedBy'), 'urn:bob');
    assert.equal(page.cell('firmware', 'supplier').textContent, 'Bob');
  });

  it('offers no candidates for an identifier, keeps one that would be empty or that another object has, and takes a new one', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    page.fire(page.find('#details-panel [data-key="spdxId"]'), 'focus');
    assert.equal(page.root.querySelector('#details-panel [data-role="combobox-list"]'), null);
    for (const refused of ['', 'urn:ann']) {
      const input = begin(page, 'firmware', 'id');
      page.fire(input, 'focus');
      assert.equal(page.root.querySelector('[data-role="combobox-list"]'), null);
      input.value = refused;
      page.fire(input, 'keydown', 'Enter');
      assert.equal(stored(page, 2, 'spdxId'), 'urn:fw');
      assert.equal(page.cell('firmware', 'id').textContent, 'urn:fw');
    }
    assert.equal(undoDisabled(page), true);
    const renamed = begin(page, 'firmware', 'id');
    renamed.value = 'urn:firmware';
    page.fire(renamed, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'spdxId'), 'urn:firmware');
  });

  it('selects the row and leaves a list, a cell with more values than it shows, and a text of several lines to the details panel, on the field of their property', () => {
    const page = edit();
    const inspectedBy = (name: string, column: string): string | undefined => {
      const key = focusedBy(() => page.fire(page.cell(name, column), 'dblclick'));
      assert.equal(editorIn(page.cell(name, column)), null, column);
      assert.equal(page.inspected(), name, column);
      return key;
    };
    assert.equal(inspectedBy('firmware', 'originator'), 'originatedBy');
    assert.equal(page.row('firmware').getAttribute('aria-selected'), 'true');
    assert.equal(inspectedBy('firmware', 'hashes'), 'verifiedUsing');
    page.tab('files');
    assert.equal(inspectedBy('boot.bin', 'copyright'), 'software_copyrightText');
  });

  it('takes the double click that the popup of a cell with more values than it shows received', () => {
    const page = edit();
    page.click(`${cellSelector('hashes')} button[data-role="cell-overflow"]`);
    page.fire(page.find('[data-role="cell-popup"]'), 'dblclick');
    assert.equal(page.root.querySelectorAll('[data-role="cell-popup"]').length, 0);
    assert.equal(page.row('firmware').getAttribute('aria-selected'), 'true');
    assert.ok(page.root.querySelector('#details-panel textarea[data-key="verifiedUsing"]'));
  });

  it('selects the row again when a chip of the cell took the clicks', () => {
    const page = edit();
    page.click(`${cellSelector('supplier')} button[data-role="chip"]`);
    assert.equal(page.inspected(), 'Ann');
    page.fire(page.cell('firmware', 'supplier'), 'dblclick');
    assert.ok(editorIn(page.cell('firmware', 'supplier')));
    assert.equal(page.inspected(), 'firmware');
  });

  it('opens no editor and keeps the details panel collapsed for a derived cell or a name, and opens no editor for the row menu', () => {
    const page = edit();
    page.fire(page.find('button[data-role="details-panel-collapse"]'), 'click');
    const collapsed = (): string | null => page.find('.shell').getAttribute('data-collapsed');
    assert.equal(collapsed(), 'on');
    for (const column of ['name', 'concluded', 'declared', 'purl', 'cpe', 'notice', 'files', 'dependencyCount', 'dependencies', 'vulnerabilities']) {
      page.fire(page.cell('firmware', column), 'dblclick');
      assert.equal(editorIn(page.cell('firmware', column)), null, column);
      assert.equal(collapsed(), 'on', column);
    }
    const derived = (tab: string, column: string): void => {
      page.tab(tab);
      const cell = page.find(`.tabulator-tableholder ${cellSelector(column)}`);
      page.fire(cell, 'dblclick');
      assert.equal(editorIn(cell), null, column);
      assert.equal(collapsed(), 'on', column);
    };
    for (const column of ['name', 'kind', 'package', 'declared']) derived('files', column);
    derived('relationships', 'class');
    page.tab('packages');
    const menu = page.row('firmware').querySelector<HTMLElement>('.tabulator-cell.menu-cell');
    assert.ok(menu);
    page.fire(menu, 'dblclick');
    assert.equal(page.root.querySelector('input[data-role="cell-editor"]'), null);
    assert.equal(page.page(), 'table');
  });

  it('opens no editor for the name or the used-by cell of a license', () => {
    const page = open(SAMPLE, { mode: 'edit' });
    page.tab('licenses');
    for (const column of ['name', 'usedBy']) {
      page.fire(page.cell('MIT', column), 'dblclick');
      assert.equal(editorIn(page.cell('MIT', column)), null, column);
    }
  });

  it('leaves a supplier stored as an inline object to the details panel and keeps it', () => {
    const supplier = { type: 'Organization', spdxId: 'urn:inline', name: 'Acme' };
    const page = open(docOf([{ type: 'software_Package', spdxId: 'urn:fw', name: 'firmware', suppliedBy: supplier }]), { mode: 'edit' });
    page.fire(page.find('button[data-role="details-panel-collapse"]'), 'click');
    page.fire(page.cell('firmware', 'supplier'), 'dblclick');
    assert.equal(editorIn(page.cell('firmware', 'supplier')), null);
    assert.equal(page.find('.shell').getAttribute('data-collapsed'), 'off');
    assert.equal(page.inspected(), 'firmware');
    assert.deepEqual({ ...(stored(page, 0, 'suppliedBy') as object) }, supplier);
  });

  it('only selects the row on a single click', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    assert.equal(page.row('firmware').getAttribute('aria-selected'), 'true');
    assert.equal(page.root.querySelector('input[data-role="cell-editor"]'), null);
  });

  it('offers the vocabulary of an enum property in a list drawn outside the cell, cancels the mousedown on an option so the field keeps the focus, and writes the chosen value', () => {
    const page = edit();
    const input = purposeEditor(page);
    assert.deepEqual(offered(page, '.table-floating'), PURPOSES);
    assert.equal(page.root.querySelector('.table-floating [data-role="combobox-more"]'), null);
    typeText(page, input, 'ins');
    assert.deepEqual(offered(page, '.table-floating'), ['install']);
    assert.equal(page.cell('firmware', 'purpose').querySelector('[data-role="combobox-list"]'), null);
    assert.equal(page.fire(page.find(`.table-floating ${OPTION}`), 'mousedown'), true);
    page.click(`.table-floating ${OPTION}`);
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'install');
    assert.equal(page.cell('firmware', 'purpose').textContent, 'install');
    assert.equal(page.root.querySelector('[data-role="combobox-list"]'), null);
    page.click('button[data-role="undo"]');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'firmware');
    assert.equal(undoDisabled(page), true);
  });

  it('names the list for a screen reader and says whether it is open', () => {
    const page = edit();
    const input = purposeEditor(page);
    assert.equal(page.find('#details-panel textarea[data-key="suppliedBy"]').getAttribute('aria-expanded'), 'false');
    assert.equal(input.getAttribute('role'), 'combobox');
    const list = page.find('.table-floating [data-role="combobox-list"]');
    assert.equal(list.getAttribute('role'), 'listbox');
    assert.equal(list.getAttribute('aria-label'), 'Suggestions');
    assert.equal(input.getAttribute('aria-expanded'), 'true');
    assert.equal(input.getAttribute('aria-controls'), list.id);
    page.fire(input, 'keydown', 'ArrowDown');
    assert.equal(input.getAttribute('aria-activedescendant'), page.find(`.table-floating ${OPTION}[aria-selected="true"]`).id);
    page.fire(input, 'keydown', 'Escape');
    assert.equal(input.getAttribute('aria-expanded'), 'false');
  });

  it('narrows by prefix then substring, case ignored, lists every value again for an emptied text, moves and wraps the highlight, and writes the highlighted value on Enter', () => {
    const page = edit();
    const input = purposeEditor(page);
    const list = page.find('.table-floating [data-role="combobox-list"]');
    const vocabulary = offered(page, '.table-floating');
    typeText(page, input, '   ');
    assert.deepEqual(offered(page, '.table-floating'), vocabulary);
    typeText(page, input, 'system');
    assert.deepEqual(offered(page, '.table-floating'), ['filesystemImage', 'operatingSystem']);
    typeText(page, input, 'at');
    assert.deepEqual(offered(page, '.table-floating'), ['application', 'configuration', 'data', 'documentation', 'operatingSystem', 'patch', 'platform', 'specification']);
    typeText(page, input, 'o');
    assert.deepEqual(offered(page, '.table-floating'), ['operatingSystem', 'other', 'application', 'bom', 'configuration', 'container', 'documentation', 'framework', 'model', 'module', 'platform', 'source', 'specification']);
    typeText(page, input, 'zzz');
    assert.equal(list.hidden, true);
    typeText(page, input, '');
    assert.deepEqual(offered(page, '.table-floating'), vocabulary);
    typeText(page, input, 'FI');
    assert.deepEqual(offered(page, '.table-floating'), ['file', 'filesystemImage', 'firmware', 'configuration', 'specification']);
    const highlighted = (): string | null => page.find(`.table-floating ${OPTION}[aria-selected="true"]`).textContent;
    page.fire(input, 'keydown', 'ArrowDown');
    assert.equal(highlighted(), 'file');
    page.fire(input, 'keydown', 'ArrowUp');
    assert.equal(highlighted(), 'specification');
    page.fire(input, 'keydown', 'ArrowDown');
    assert.equal(highlighted(), 'file');
    page.fire(input, 'keydown', 'ArrowDown');
    assert.equal(highlighted(), 'filesystemImage');
    page.fire(input, 'keydown', 'ArrowUp');
    assert.equal(highlighted(), 'file');
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'file');
  });

  it('writes the typed text on Enter when no candidate is highlighted, off the list or narrowing it to one, and the highlighted candidate after the arrow keys', () => {
    const page = edit();
    const enter = (text: string, keys: string[] = []): unknown => {
      const input = purposeEditor(page);
      typeText(page, input, text);
      for (const key of keys) page.fire(input, 'keydown', key);
      page.fire(input, 'keydown', 'Enter');
      return stored(page, 2, 'software_primaryPurpose');
    };
    assert.equal(enter(OUTSIDE_VOCABULARY), OUTSIDE_VOCABULARY);
    assert.equal(enter('ins'), 'ins');
    assert.equal(enter('ins', ['ArrowDown']), 'install');
    assert.equal(enter('o', ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowDown']), 'operatingSystem');
  });

  it('puts the stored values that start with the text first, whatever their case and the case of the text', () => {
    const page = editableWith(
      { type: 'software_Package', spdxId: 'urn:p2', name: 'second', software_packageVersion: 'RC1' },
      { type: 'software_Package', spdxId: 'urn:p3', name: 'third', software_packageVersion: 'rc2' },
      { type: 'software_Package', spdxId: 'urn:p4', name: 'fourth', software_packageVersion: 'preRC' },
    );
    const input = begin(page, 'firmware', 'version');
    for (const text of ['rc', 'Rc']) {
      typeText(page, input, text);
      assert.deepEqual(offered(page, '.table-floating'), ['RC1', 'rc2', 'preRC'], text);
    }
  });

  it('offers the same vocabulary in the details panel, keeps it open on a scroll, closes it on Enter and on a lost focus, and opens it again on an arrow key with nothing highlighted', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    const field = (): HTMLInputElement => purposeField(page);
    assert.equal(field().getAttribute('role'), 'combobox');
    assert.equal(field().value, 'firmware');
    page.fire(field(), 'focus');
    assert.ok(offered(page, '#details-panel').includes('install'));
    const list = page.find('#details-panel [data-role="combobox-list"]');
    page.fire(field(), 'blur');
    assert.equal(list.hidden, true);
    page.fire(field(), 'focus');
    assert.equal(list.hidden, false);
    page.fire(page.document, 'scroll');
    assert.equal(list.hidden, false);
    typeText(page, field(), 'ins');
    page.fire(field(), 'keydown', 'ArrowDown');
    page.fire(field(), 'keydown', 'Enter');
    assert.equal(list.hidden, true);
    page.fire(field(), 'keydown', 'ArrowDown');
    assert.equal(page.find('#details-panel [data-role="combobox-list"]').hidden, false);
    assert.equal(page.root.querySelector(`#details-panel ${OPTION}[aria-selected="true"]`), null);
    page.fire(field(), 'keydown', 'Escape');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'install');
    assert.equal(field().value, 'install');
  });

  it('keeps a clicked candidate that is already stored in the details panel field', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    typeText(page, purposeField(page), 'firm');
    page.click(`#details-panel ${OPTION}`);
    assert.equal(purposeField(page).value, 'firmware');
  });

  it('takes text outside the vocabulary in the details panel, and restores the stored value on Escape', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    const field = (): HTMLInputElement => purposeField(page);
    field().value = OUTSIDE_VOCABULARY;
    page.fire(field(), 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), OUTSIDE_VOCABULARY);
    assert.ok([...page.root.querySelectorAll('#validation [data-role="issue"]')].some((issue) => issue.textContent?.includes('software_primaryPurpose')));
    field().value = 'abandoned';
    page.fire(field(), 'keydown', 'Escape');
    page.fire(field(), 'keydown', 'Escape');
    assert.equal(field().value, OUTSIDE_VOCABULARY);
    page.fire(field(), 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), OUTSIDE_VOCABULARY);
  });

  it('keeps the vocabulary closed and the value unchanged in View', () => {
    const page = open(EDITABLE);
    page.fire(page.row('firmware'), 'click');
    const field = purposeField(page);
    assert.equal(field.hasAttribute('readonly'), true);
    page.fire(field, 'focus');
    assert.equal(page.root.querySelector('[data-role="combobox-list"]'), null);
    field.value = 'install';
    page.fire(field, 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'firmware');
  });

  const NOT_A_NUMBER = text('en', 'cellPasteNumber');
  for (const [typed, message] of [
    ...['12345678901234567890', '1e-400', '0.30000000000000001'].map((number) => [number, text('en', 'numberNotUpdated', { number })] as const),
    ['0x10', NOT_A_NUMBER],
    ['abc', NOT_A_NUMBER],
  ]) {
    it(`keeps a number cell as it was for ${typed} and says why`, () => {
      const scored = docOf([...EDITABLE_GRAPH.slice(0, 4), { ...rel('urn:r1', 'urn:fw', 'contains', ['urn:file']), security_score: 7.5 }]);
      const page = open(scored, { mode: 'edit', layout: resolveLayout({ version: 1, tables: { relationships: { columns: { from: {}, score: {} } } } }) });
      page.tab('relationships');
      const input = openEditor(page.find(`.tabulator-tableholder ${cellSelector('property:security_score')}`));
      assert.ok(input);
      input.value = typed;
      page.fire(input, 'keydown', 'Enter');
      assert.equal(stored(page, 4, 'security_score'), 7.5);
      assert.equal(undoDisabled(page), true);
      assert.equal(page.find('[data-role="clip-status"]').textContent, message);
    });
  }

  it('says nothing when an integer cell that holds a fraction is left untouched', () => {
    const doc = docOf([{ type: 'dataset_DatasetPackage', spdxId: 'urn:d', name: 'ds', dataset_datasetType: ['text'], dataset_datasetSize: 1.5 }]);
    const page = open(doc, { mode: 'edit', layout: resolveLayout({ version: 1, tables: { other: { columns: { name: {}, datasetSize: {} } } } }) });
    page.tab('other');
    const input = openEditor(page.find(`.tabulator-tableholder ${cellSelector('property:dataset_datasetSize')}`));
    assert.ok(input);
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 0, 'dataset_datasetSize'), 1.5);
    assert.equal(page.find('[data-role="clip-status"]').textContent, '');
  });

  it('opens no editor in View and shows the notice', () => {
    const page = open(EDITABLE);
    page.fire(page.cell('firmware', 'version'), 'dblclick');
    assert.equal(editorIn(page.cell('firmware', 'version')), null);
    assert.equal(page.find('[data-role="view-notice"]').hidden, false);
    assert.equal(stored(page, 2, 'software_packageVersion'), '1.0');
  });
});

describe('a property that is true or false, in the details', () => {
  const LICENSE = docOf([{ type: 'expandedlicensing_CustomLicense', spdxId: 'urn:own', name: 'own', simplelicensing_licenseText: 'text', expandedlicensing_isOsiApproved: false }]);
  const box = (page: ReturnType<typeof open>): HTMLInputElement => {
    page.tab('licenses');
    page.fire(page.row('own'), 'click');
    return page.find<HTMLInputElement>('#details-panel input[type="checkbox"][data-key="expandedlicensing_isOsiApproved"]');
  };

  it('is a checkbox that stores its state in Edit, as one step of undo', () => {
    const page = open(LICENSE, { mode: 'edit' });
    const field = box(page);
    assert.equal(field.checked, false);
    field.checked = true;
    page.fire(field, 'change');
    assert.equal(stored(page, 0, 'expandedlicensing_isOsiApproved'), true);
    page.click('button[data-role="undo"]');
    assert.equal(stored(page, 0, 'expandedlicensing_isOsiApproved'), false);
    assert.equal(undoDisabled(page), true);
  });

  it('refuses a click in View and shows the notice', () => {
    const page = open(LICENSE);
    const field = box(page);
    assert.equal(page.find('[data-role="view-notice"]').hidden, true);
    assert.equal(page.fire(field, 'click'), true);
    assert.equal(page.find('[data-role="view-notice"]').hidden, false);
    assert.equal(stored(page, 0, 'expandedlicensing_isOsiApproved'), false);
  });
});
