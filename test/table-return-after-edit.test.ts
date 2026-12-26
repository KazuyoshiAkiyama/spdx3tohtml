import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { GraphSelectOrigin } from '../src/app/graph-binding.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { openableDialogs } from './support/page.ts';
import { docOf, open, rel } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

// old.c stands before firmware, so its delete moves firmware and library one place up.
const SOURCE = docOf([
  { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'document', rootElement: ['urn:fw'] },
  { type: 'software_File', spdxId: 'urn:old', name: 'old.c' },
  { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware' },
  { type: 'software_Package', spdxId: 'urn:lib', name: 'library' },
  { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', name: 'MIT', simplelicensing_licenseExpression: 'MIT' },
  rel('urn:r1', 'urn:fw', 'dependsOn', ['urn:lib']),
  rel('urn:r2', 'urn:lib', 'hasDeclaredLicense', ['urn:mit']),
  rel('urn:r3', 'urn:old', 'hasDeclaredLicense', ['urn:mit']),
]);

it('Back to the table after a delete in the opened graph shows the table, its tab and its scope, and selects nothing', () => {
  let shown: GraphElements = { nodes: [], edges: [] };
  let pick: (index: number | null, origin: GraphSelectOrigin) => void = () => undefined;
  const { cell, fire, find, tab, click, row, root, inspected, page, names } = open(SOURCE, {
    mode: 'edit',
    loadValidator,
    attachGraph: (_container, elements, _layout, select) => {
      shown = elements;
      pick = select;
      return fakeGraph({
        update(next) {
          shown = next;
        },
      });
    },
  });
  openableDialogs(root);
  const graphScope = (): string | null => root.querySelector('#graph-view [data-role="scope-chip"]')?.textContent ?? null;

  fire(row('firmware'), 'contextmenu');
  click('button[data-role="menu-scope"]');
  fire(row('firmware'), 'click');
  tab('licenses');
  const link = cell('MIT', 'name').querySelector('button[data-role="package-graph"]');
  assert.ok(link);
  fire(link, 'click');
  assert.equal(graphScope(), 'Scope: MIT×');

  const old = shown.nodes.find((node) => node.data.label === 'old.c');
  assert.ok(old);
  pick(old.data.index, 'node');
  click('button[data-role="delete-object"]');
  click('button[data-role="confirm-yes"]');
  assert.equal(shown.nodes.some((node) => node.data.label === 'old.c'), false);

  click('#graph-view button[data-role="graph-return"]');
  assert.equal(page(), 'table');
  assert.equal(find('button[data-tab="licenses"]').getAttribute('aria-selected'), 'true');
  assert.deepEqual(names(), ['MIT']);
  assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Scope: firmware×');
  assert.equal(inspected(), '');

  click('button[data-role="graph-view"]');
  assert.equal(graphScope(), 'Scope: firmware×');
  assert.equal(root.querySelector('#graph-view button[data-role="graph-return"]'), null);
});
