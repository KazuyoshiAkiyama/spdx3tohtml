import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cellEditor } from '../src/model/cell-edit.ts';
import { primaryType } from '../src/model/classify.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { mount } from '../src/app/mount.ts';
import { fixture } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { checkModelConformance, loadValidator, validateDocument } from './support/validation.ts';
import { freshRoot, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';

const SBOM = fixture('vex/sbom.spdx.json');
const held = parseDocument(SBOM);

function indexOf(type: string): number {
  const at = graphOf(held).findIndex((obj) => primaryType(obj) === type);
  assert.notEqual(at, -1, type);
  return at;
}

const SECURITY = [...new Set(graphOf(held).map(primaryType))].filter((type) => type.startsWith('security_'));

function open(type: string, mode: 'edit' | 'view' = 'edit', source = held) {
  const document = globalThis.document;
  const owner = document.defaultView as Window & typeof globalThis;
  const root = freshRoot();
  let select: (index: number, origin: 'node') => void = () => {};
  const mounted = mount({
    root,
    document: source,
    parts: pageParts(),
    page: 'graph',
    mode,
    lang: 'en',
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: (_host, _elements, _layout, onSelect) => {
      select = onSelect;
      return fakeGraph();
    },
  });
  select(graphOf(source).findIndex((obj) => primaryType(obj) === type), 'node');
  const detailsPanel = root.querySelector<HTMLElement>('#details-panel');
  assert.ok(detailsPanel);
  return {
    root,
    detailsPanel,
    saved: () => JSON.stringify(mounted.getDocument().root),
    press: (key: string) => void document.dispatchEvent(Object.assign(new owner.Event('keydown', { bubbles: true, cancelable: true }), { key })),
    commit(key: string, value: string) {
      const field = root.querySelector<HTMLTextAreaElement>(`#details-panel textarea[data-key="${key}"]`);
      assert.ok(field, key);
      field.value = value;
      field.dispatchEvent(new owner.Event('change', { bubbles: true }));
    },
  };
}

const CONTROLS = ['.add-property', '[data-role="delete-object"]', '[data-role="class-properties"]', '.property button:not([data-role="copy-property"])'];

describe('an element of the Security profile in Edit mode', () => {
  const before = JSON.stringify(held.root);

  it('covers a vulnerability, a VEX statement, and a score in the fixture', () => {
    for (const type of ['security_Vulnerability', 'security_VexAffectedVulnAssessmentRelationship', 'security_CvssV3VulnAssessmentRelationship']) assert.ok(SECURITY.includes(type), type);
  });

  for (const type of SECURITY) {
    it(`shows ${type} in the details panel with locked fields, no control that changes it, and the reason`, () => {
      const { root, detailsPanel } = open(type);
      const fields = [...detailsPanel.querySelectorAll('textarea, input')];
      assert.ok(fields.length > 0);
      for (const field of fields) assert.equal(field.hasAttribute('readonly'), true, field.getAttribute('data-key') ?? '');
      for (const selector of CONTROLS) assert.equal(detailsPanel.querySelector(selector), null, selector);
      assert.match(detailsPanel.querySelector('[data-role="read-only"]')?.textContent ?? '', /Security profile/);
      assert.equal(root.querySelector('[data-role="popup-edit"]'), null);
    });

    it(`keeps ${type} when Delete is pressed or a value is written into a field`, () => {
      const page = open(type);
      page.press('Delete');
      assert.equal(page.saved(), before);
      page.commit('spdxId', 'urn:changed');
      assert.equal(page.saved(), before);
    });

    it(`opens no cell editor for ${type}`, () => {
      const index = indexOf(type);
      for (const key of ['name', 'comment', 'spdxId', 'relationshipType', 'security_score']) assert.deepEqual(cellEditor(held, { index, key }), { kind: 'detailsPanel' }, key);
    });
  }

  it('does not come from a change of the type of another element', () => {
    const page = open('software_Package');
    page.commit('type', 'security_Vulnerability');
    assert.equal(page.saved(), before);
  });

  it('stays as it is when it stands inline in a property of another element, and the rest of that element can change', () => {
    const inline = { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'V-1' };
    const source = parseDocument(JSON.stringify({ '@context': 'c', '@graph': [{ type: 'software_Sbom', spdxId: 'urn:s', name: 's', element: [inline, 'urn:p'] }] }));
    const page = open('software_Sbom', 'edit', source);
    const original = page.saved();
    page.commit('element', JSON.stringify([{ ...inline, name: 'changed' }, 'urn:p']));
    page.commit('element', '["urn:p"]');
    page.root.querySelector<HTMLElement>('#details-panel button[data-key="element"]')?.click();
    assert.equal(page.saved(), original);
    page.commit('element', JSON.stringify([inline, 'urn:q']));
    assert.match(page.saved(), /"V-1".*"urn:q"/);
  });

  it('does not come from a Security class beside another class', () => {
    const source = parseDocument(JSON.stringify({ '@context': 'c', '@graph': [{ type: ['ai_AIPackage'], spdxId: 'urn:a' }] }));
    const page = open('ai_AIPackage', 'edit', source);
    const original = page.saved();
    page.commit('type', '["ai_AIPackage", "security_Vulnerability"]');
    assert.equal(page.saved(), original);
  });

  for (const type of SECURITY.filter((held) => held !== 'security_Vulnerability')) {
    it(`does not come from the element dialog as ${type}`, () => {
      const { root, saved } = open('software_Package');
      const dialog = root.querySelector('button[data-role="create-element"]')?.closest('dialog');
      const field = dialog?.querySelector<HTMLInputElement>('input[list]');
      assert.ok(dialog && field);
      field.value = ` ${type} `;
      dialog.querySelector<HTMLElement>('button[data-role="create-element"]')?.click();
      assert.equal(saved(), before);
      assert.match(dialog.querySelector('.warn')?.textContent ?? '', /Security profile/);
    });
  }

  it('comes from the element dialog as a vulnerability, which is read-only from then on', () => {
    const { root, saved, detailsPanel, press } = open('software_Package');
    const dialog = root.querySelector('button[data-role="create-element"]')?.closest('dialog');
    const [field, name] = dialog?.querySelectorAll<HTMLInputElement>('input') ?? [];
    assert.ok(dialog && field && name);
    field.value = 'security_Vulnerability';
    name.value = 'CVE-2026-0001';
    dialog.querySelector<HTMLElement>('button[data-role="create-element"]')?.click();
    const doc = parseDocument(saved());
    const made = graphOf(doc).filter((obj) => obj['name'] === 'CVE-2026-0001');
    assert.deepEqual(made.map((obj) => obj['type']), ['security_Vulnerability']);
    assert.deepEqual(validateDocument(doc), []);
    assert.deepEqual(checkModelConformance(doc), []);
    assert.match(detailsPanel.querySelector('[data-role="read-only"]')?.textContent ?? '', /Security profile/);
    const after = saved();
    press('Delete');
    assert.equal(saved(), after);
  });

  it('does not come from the element dialog as a vulnerability with a blank name', () => {
    const { root, saved } = open('software_Package');
    const dialog = root.querySelector('button[data-role="create-element"]')?.closest('dialog');
    const [field, name] = dialog?.querySelectorAll<HTMLInputElement>('input') ?? [];
    assert.ok(dialog && field && name);
    field.value = 'security_Vulnerability';
    name.value = '  ';
    dialog.querySelector<HTMLElement>('button[data-role="create-element"]')?.click();
    assert.equal(saved(), before);
    assert.equal(dialog.querySelector('.warn')?.textContent, 'name is empty');
  });
});

describe('an element of the Security profile in View mode', () => {
  it('shows no control that would offer a change', () => {
    const { root, detailsPanel } = open('security_Vulnerability', 'view');
    for (const selector of CONTROLS) assert.equal(detailsPanel.querySelector(selector), null, selector);
    assert.equal(root.querySelector('[data-role="popup-edit"]'), null);
  });
});

describe('an element of another profile', () => {
  it('stays editable in the same page', () => {
    const page = open('software_Package');
    for (const selector of CONTROLS) assert.notEqual(page.detailsPanel.querySelector(selector), null, selector);
    assert.equal(page.detailsPanel.querySelector('[data-role="read-only"]'), null);
    page.commit('name', 'renamed');
    assert.match(page.saved(), /"renamed"/);
    assert.notEqual(open('software_Package', 'view').root.querySelector('[data-role="popup-edit"]'), null);
  });
});
