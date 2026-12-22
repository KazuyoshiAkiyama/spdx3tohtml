import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { elementId, graphOf, parseDocument, serializeDocument } from '../src/model/document.ts';
import { mount } from '../src/app/mount.ts';
import { noticesJson } from './fixture.ts';

const SAMPLE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'CreationInfo', '@id': '_:ci', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'] },
    { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:ci', name: 'sample', rootElement: ['urn:fw'], element: ['urn:fw', 'urn:lib'] },
    { type: 'Person', spdxId: 'urn:ann', creationInfo: '_:ci', name: 'Ann' },
    { type: 'software_Package', spdxId: 'urn:fw', creationInfo: '_:ci', name: 'firmware', software_packageVersion: '1.0', verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'a'.repeat(64) }] },
    { type: 'software_Package', spdxId: 'urn:lib', creationInfo: '_:ci', name: 'library' },
  ],
});

function open() {
  const document = globalThis.document;
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const mounted = mount({
    root,
    document: parseDocument(SAMPLE),
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson() },
    page: 'table',
    searchDelay: 0,
    confirm: () => true,
    attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
  });
  for (const dialog of root.querySelectorAll('dialog')) {
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => dialog.removeAttribute('open');
  }
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const fire = (target: Element, type: string): void => void target.dispatchEvent(new view.Event(type, { bubbles: true, cancelable: true }));
  const click = (selector: string): void => fire(find(selector), 'click');
  const choose = (name: string): void => {
    const row = [...root.querySelectorAll<HTMLElement>('tbody tr')].find((item) => item.querySelector('td[data-column="name"]')?.textContent === name);
    assert.ok(row, name);
    fire(row, 'click');
  };
  const change = (key: string, value: string): void => {
    const field = find<HTMLTextAreaElement>(`#inspector textarea[data-key="${key}"]`);
    field.value = value;
    fire(field, 'change');
  };
  const saved = (): string => serializeDocument(mounted.getDocument());
  const element = (id: string): Record<string, unknown> | undefined => graphOf(mounted.getDocument()).find((obj) => elementId(obj) === id);
  const disabled = (role: 'undo' | 'redo'): boolean => find<HTMLButtonElement>(`header button[data-role="${role}"]`).disabled;
  click('button[data-role="mode-edit"]');
  return { root, find, fire, click, choose, change, saved, element, disabled };
}

describe('a JSON field of the inspector', () => {
  for (const [key, bad] of [['verifiedUsing', '{bad'], ['verifiedUsing', '[1,']] as const) {
    it(`leaves the document as it was for ${bad} and says the text is not JSON`, () => {
      const page = open();
      page.choose('firmware');
      const before = page.saved();
      page.change(key, bad);
      assert.equal(page.saved(), before);
      assert.equal(page.disabled('undo'), true);
      assert.match(page.find('#inspector').textContent ?? '', /This property was not updated because the text is not JSON/);
    });
  }

  const addAsJson = (page: ReturnType<typeof open>, key: string, value: string): void => {
    page.find<HTMLInputElement>('#inspector form.add-property input').value = key;
    page.find<HTMLTextAreaElement>('#inspector form.add-property textarea').value = value;
    page.find<HTMLInputElement>('#inspector form.add-property input[type="checkbox"]').checked = true;
    page.fire(page.find('#inspector form.add-property'), 'submit');
  };
  const NOT_UPDATED = /This property was not updated because the number (\S+) cannot be stored exactly/;

  it('adds no property as JSON with a number it cannot store exactly, and names the number', () => {
    const page = open();
    page.choose('library');
    addAsJson(page, 'x_n', '[0.98765432109876543210]');
    assert.equal(page.element('urn:lib')?.['x_n'], undefined);
    assert.match(page.find('#inspector').textContent ?? '', /This property was not added because the number 0\.98765432109876543210 cannot be stored exactly/);
  });

  for (const typed of ['1e-400', '1e400']) {
    it(`keeps the number field as it was for ${typed} and names the number`, () => {
      const page = open();
      page.choose('library');
      addAsJson(page, 'x_n', '1.50');
      assert.equal(page.element('urn:lib')?.['x_n'], 1.5);
      const field = page.find<HTMLInputElement>('#inspector input[data-key="x_n"]');
      field.value = typed;
      page.fire(field, 'change');
      assert.equal(page.element('urn:lib')?.['x_n'], 1.5);
      assert.equal(NOT_UPDATED.exec(page.find('#inspector').textContent ?? '')?.[1], typed);
    });
  }

  it('keeps the number field as it was for text that is not a number, says so, and drops the message when the field is emptied', () => {
    const page = open();
    page.choose('library');
    addAsJson(page, 'x_n', '1.50');
    const field = page.find<HTMLInputElement>('#inspector input[data-key="x_n"]');
    field.value = '0x10';
    page.fire(field, 'change');
    assert.equal(page.element('urn:lib')?.['x_n'], 1.5);
    assert.match(page.find('#inspector').textContent ?? '', /This property was not updated because the text is not a number/);
    field.value = '';
    page.fire(field, 'change');
    assert.doesNotMatch(page.find('#inspector').textContent ?? '', /not updated/);
  });

  it('keeps a JSON field as it was for a number it cannot store exactly and names the number', () => {
    const page = open();
    page.choose('firmware');
    const before = page.saved();
    page.change('verifiedUsing', '[1, 12345678901234567890]');
    assert.equal(page.saved(), before);
    assert.equal(NOT_UPDATED.exec(page.find('#inspector').textContent ?? '')?.[1], '12345678901234567890');
  });

  it('stores valid JSON as one step of undo, and clears the message', () => {
    const page = open();
    page.choose('firmware');
    const before = page.saved();
    page.change('verifiedUsing', '{bad');
    const hash = [{ type: 'Hash', algorithm: 'sha256', hashValue: 'b'.repeat(64) }];
    page.change('verifiedUsing', JSON.stringify(hash));
    assert.deepEqual(JSON.parse(JSON.stringify(page.element('urn:fw')?.['verifiedUsing'])), hash);
    assert.doesNotMatch(page.find('#inspector').textContent ?? '', /not JSON/);
    page.click('header button[data-role="undo"]');
    assert.equal(page.saved(), before);
    assert.equal(page.disabled('undo'), true);
  });
});

describe('undo and redo of edits in the inspector', () => {
  it('undoes and redoes a field edit', () => {
    const page = open();
    page.choose('firmware');
    const before = page.saved();
    page.change('name', 'renamed');
    const after = page.saved();
    page.click('header button[data-role="undo"]');
    assert.equal(page.saved(), before);
    assert.equal(page.find<HTMLTextAreaElement>('#inspector textarea[data-key="name"]').value, 'firmware');
    page.click('header button[data-role="redo"]');
    assert.equal(page.saved(), after);
    assert.equal(page.element('urn:fw')?.['name'], 'renamed');
  });

  it('undoes and redoes an added property', () => {
    const page = open();
    page.choose('library');
    const before = page.saved();
    const form = page.find<HTMLFormElement>('#inspector form.add-property');
    page.find<HTMLInputElement>('#inspector form.add-property input').value = 'comment';
    page.find<HTMLTextAreaElement>('#inspector form.add-property textarea').value = 'a note';
    page.fire(form, 'submit');
    assert.equal(page.element('urn:lib')?.['comment'], 'a note');
    page.click('header button[data-role="undo"]');
    assert.equal(page.saved(), before);
    page.click('header button[data-role="redo"]');
    assert.equal(page.element('urn:lib')?.['comment'], 'a note');
  });

  it('undoes and redoes a Relate as one step', () => {
    const page = open();
    page.choose('library');
    const before = page.saved();
    page.click('button[data-role="bulk"]');
    const target = [...page.find<HTMLSelectElement>('select[data-role="bulk-target"]').options].find((option) => option.title === 'urn:fw');
    assert.ok(target);
    target.selected = true;
    page.click('button[data-role="bulk-apply"]');
    const related = graphOf(parseDocument(page.saved())).filter((obj) => obj['type'] === 'Relationship').map((obj) => [obj['from'], obj['to']]);
    assert.deepEqual(related, [['urn:lib', ['urn:fw']]]);
    const after = page.saved();
    page.click('header button[data-role="undo"]');
    assert.equal(page.saved(), before);
    page.click('header button[data-role="redo"]');
    assert.equal(page.saved(), after);
  });

  it('drops the redo of an undone edit when a new edit follows', () => {
    const page = open();
    page.choose('firmware');
    page.change('name', 'first');
    page.click('header button[data-role="undo"]');
    assert.equal(page.disabled('redo'), false);
    page.change('software_packageVersion', '2.0');
    assert.equal(page.disabled('redo'), true);
    page.click('header button[data-role="redo"]');
    assert.equal(page.element('urn:fw')?.['name'], 'firmware');
    assert.equal(page.element('urn:fw')?.['software_packageVersion'], '2.0');
  });
});
