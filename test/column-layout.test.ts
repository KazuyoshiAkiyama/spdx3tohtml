import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { load, CORE_SCHEMA } from 'js-yaml';
import { DEFAULT_LAYOUT, resolveLayout } from '../src/config/columns.ts';
import type { ColumnConfig } from '../src/config/schema.ts';
import { mount } from '../src/app/mount.ts';
import { parseDocument } from '../src/model/document.ts';
import { type TableLayout } from '../src/model/tables.ts';
import { GRID_TABS, type GridTab } from '../src/model/tabs.ts';
import { renderConfigValidator, renderDefaultConfig } from '../scripts/columns-source.mjs';
import { compressionsSettled, noticesJson, repoPath } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';

const FROZEN: Readonly<Record<GridTab, readonly string[]>> = {
  packages: ['name', 'id', 'type', 'version', 'supplier', 'originator', 'download', 'hashes', 'homePage', 'concluded', 'declared', 'copyright', 'purl', 'cpe', 'notice', 'purpose', 'files', 'dependencyCount', 'dependencies', 'vulnerabilities'],
  vulnerabilities: ['vulnerability', 'status', 'conflict', 'product', 'justification', 'details', 'assessments', 'source', 'id'],
  files: ['name', 'kind', 'purpose', 'package', 'fromFile', 'contentType', 'hashes', 'concluded', 'declared', 'copyright', 'id'],
  licenses: ['name', 'kind', 'text', 'usedBy', 'id'],
  relationships: ['from', 'relationshipType', 'to', 'scope', 'class', 'comment', 'id'],
  other: ['name', 'type', 'purpose', 'profile', 'summary', 'id'],
};

const sample = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:p'] },
    { type: 'software_Package', spdxId: 'urn:p', name: 'pkg', software_packageVersion: '1.0' },
    { type: 'software_File', spdxId: 'urn:f', name: 'boot.bin' },
  ],
});

function open(layout: TableLayout | undefined, tab: GridTab = 'packages', columns?: string, picks: string[] = []): Element {
  const doc = globalThis.document;
  doc.documentElement.lang = 'en';
  doc.body.replaceChildren();
  const root = doc.createElement('div');
  doc.body.append(root);
  mount({
    root,
    document: parseDocument(sample),
    parts: { title: 't', css: '', js: '', graph: '', notices: noticesJson(), ...(columns === undefined ? {} : { columns }) },
    host: {
      location: { protocol: 'file:', pathname: '/work/report.html', reload() {} },
      open() {},
      pick: async () => ({ name: 'report.html', write: async (content: Blob) => void picks.push(await content.text()) }),
    },
    searchDelay: 0,
    confirm: () => false,
    attachGraph: () => fakeGraph(),
    ...(layout === undefined ? {} : { layout }),
  });
  const saved = root.querySelector<HTMLDialogElement>('dialog[data-role="saved-dialog"]');
  if (saved) {
    saved.showModal = () => saved.setAttribute('open', '');
    saved.close = () => saved.removeAttribute('open');
  }
  root.querySelector<HTMLElement>(`button[data-role="tab"][data-tab="${tab}"]`)?.click();
  return root;
}

const heads = (root: Element): string[] => [...root.querySelectorAll('thead button[data-column]')].map((button) => button.getAttribute('data-column') ?? '');
const head = (root: Element, column: string): Element => {
  const found = root.querySelector(`thead button[data-column="${column}"]`);
  assert.ok(found, column);
  return found;
};

describe('the default column layout', () => {
  it('is the content of config/default.yaml, in the generated module', () => {
    const yaml = readFileSync(repoPath('config', 'default.yaml'), 'utf8');
    assert.equal(readFileSync(repoPath('src', 'config', 'default-config.generated.ts'), 'utf8'), renderDefaultConfig(yaml), 'run npm run generate-columns');
    assert.equal(readFileSync(repoPath('src', 'config', 'validate-config.generated.js'), 'utf8'), renderConfigValidator(), 'run npm run generate-columns');
    const config = load(yaml, { schema: CORE_SCHEMA }) as ColumnConfig;
    assert.deepEqual(resolveLayout(config, DEFAULT_LAYOUT), DEFAULT_LAYOUT);
  });

  it('draws every tab with the columns of the default, in order', () => {
    for (const tab of GRID_TABS) assert.deepEqual(heads(open(undefined, tab)), FROZEN[tab], tab);
  });
});

describe('a table page with a layout', () => {
  it('lists the columns in the order of the file, a property column among the known ones, and leaves out the others', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { packageVersion: {}, builtTime: {}, name: {}, spdxId: {} } } } }));
    assert.deepEqual(heads(root), ['version', 'property:builtTime', 'name', 'id']);
    const written = 'name attributionText builtTime limitation spdxId';
    const between = open(resolveLayout({ version: 1, tables: { packages: { columns: Object.fromEntries(written.split(' ').map((name) => [name, {}])) } } }));
    assert.deepEqual(heads(between), ['name', 'property:software_attributionText', 'property:builtTime', 'property:ai_limitation', 'id']);
  });

  it('colors a column by its level, a property column included, and leaves a column without one uncolored', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { name: { level: 'recommended' }, cpe: {}, builtTime: { level: 'optional' } } } } }));
    assert.equal(head(root, 'name').closest('th')?.getAttribute('data-level'), 'recommended');
    assert.equal(head(root, 'property:builtTime').closest('th')?.getAttribute('data-level'), 'optional');
    assert.equal(head(root, 'cpe').closest('th')?.hasAttribute('data-level'), false);
  });

  it('shows the help under the label and the level in the tooltip', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { name: { level: 'required', help: 'What it is called' }, cpe: { help: 'Only help' }, spdxId: {} } } } }));
    assert.equal(head(root, 'name').getAttribute('title'), 'Name · Required\nWhat it is called');
    assert.equal(head(root, 'cpe').getAttribute('title'), 'CPE\nOnly help');
    assert.equal(head(root, 'id').getAttribute('title'), 'ID');
  });

  it('aligns the cells of a column that sets align, numbers included', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { name: {}, files: { align: 'left' }, cpe: { align: 'center' } } } } }));
    const style = (column: string): string | undefined => root.querySelector<HTMLElement>(`tbody td[data-column="${column}"]`)?.style.textAlign;
    assert.equal(style('files'), 'left');
    assert.equal(style('cpe'), 'center');
    assert.equal(style('name'), '');
    assert.equal(root.querySelector<HTMLElement>('tbody td[data-column="files"] .cell-number')?.style.textAlign, 'left');
  });

  it('draws the cells of a monospace column in the monospace style and no other', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { name: {}, spdxId: { monospace: true }, cpe: { monospace: false } } } } }));
    const mono = (column: string): boolean => root.querySelector(`tbody td[data-column="${column}"]`)?.classList.contains('cell-mono') ?? false;
    assert.deepEqual(['name', 'id', 'cpe'].map(mono), [false, true, false]);
  });

  it('lets the cells of a wrap column wrap and keeps every other column truncated', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { name: {}, copyrightText: { wrap: true }, cpe: {} } } } }));
    const wraps = (column: string): boolean => root.querySelector(`tbody td[data-column="${column}"]`)?.classList.contains('cell-wrap') ?? false;
    assert.deepEqual(['name', 'copyright', 'cpe'].map(wraps), [false, true, false]);
  });

  it('offers the listed columns in the Columns picker, and the first one cannot be hidden', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { spdxId: {}, name: {}, cpe: {} } } } }));
    root.querySelector<HTMLElement>('[data-role="columns-open"]')?.click();
    assert.deepEqual([...root.querySelectorAll('input[data-role="column-toggle"]')].map((check) => check.getAttribute('data-column')), ['name', 'cpe']);
  });

  it('pins the first column unless the table says pinned: false, and keeps pinned: false with a property column', () => {
    const pinned = (layout: TableLayout | undefined): string | null | undefined => open(layout).querySelector('table')?.getAttribute('data-pinned');
    assert.equal(pinned(undefined), 'true');
    assert.equal(pinned(resolveLayout({ version: 1, tables: { packages: { columns: { name: {} } } } })), 'true');
    assert.equal(pinned(resolveLayout({ version: 1, tables: { packages: { pinned: false, columns: { name: {} } } } })), 'false');
    assert.equal(pinned(resolveLayout({ version: 1, tables: { packages: { pinned: false, columns: { name: {}, attributionText: {} } } } })), 'false');
  });

  it('draws the other tabs as before', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { name: {} } } } }), 'files');
    assert.deepEqual(heads(root), FROZEN.files);
  });
});

describe('Save as from a page with a column configuration', () => {
  const saved = async (columns: string | undefined): Promise<string> => {
    const picks: string[] = [];
    const root = open(undefined, 'packages', columns, picks);
    root.querySelector<HTMLElement>('header button[data-role="save-as"]')?.click();
    await compressionsSettled();
    assert.equal(picks.length, 1);
    return picks[0] ?? '';
  };

  it('writes the same configuration into the page', async () => {
    const columns = '{"version":1,"tables":{"packages":{"columns":{"name":{},"cpe":{"help":"</script>"}}}}}';
    const page = await saved(columns);
    const tag = /<script type="application\/json" id="column-config">([\s\S]*?)<\/script>/.exec(page)?.[1];
    assert.equal(JSON.stringify(JSON.parse(tag ?? 'null')), JSON.stringify(JSON.parse(columns)));
  });

  it('writes no configuration when the page had none', async () => {
    assert.equal((await saved(undefined)).includes('column-config'), false);
  });
});
