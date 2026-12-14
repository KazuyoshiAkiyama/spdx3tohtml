import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { load, CORE_SCHEMA } from 'js-yaml';
import { COLUMN_NAMES, ConfigError, DEFAULT_LAYOUT, resolveLayout, type ColumnConfig } from '../src/config/columns.ts';
import { mount } from '../src/app/mount.ts';
import { parseDocument } from '../src/model/document.ts';
import { GRID_TABS, type GridTab, type TableLayout } from '../src/model/tables.ts';
import { renderConfigValidator, renderDefaultConfig } from '../scripts/columns-source.mjs';
import { noticesJson, repoPath } from './fixture.ts';

type Frozen = readonly [id: string, kind: string, level: string | undefined, width: number | undefined];

const FROZEN: Readonly<Record<GridTab, readonly Frozen[]>> = {
  packages: [
    ['name', 'jump', 'required', 200], ['vex', 'statuses', undefined, 200], ['id', 'text', 'required', 260], ['type', 'text', 'optional', 220],
    ['version', 'text', 'required', 210], ['supplier', 'chips', 'required', undefined], ['originator', 'chips', 'recommended', undefined],
    ['download', 'text', 'recommended', 260], ['hashes', 'overflow', 'recommended', 190], ['homePage', 'text', 'recommended', 240],
    ['concluded', 'chips', 'required', 200], ['declared', 'chips', 'required', 200], ['copyright', 'text', 'required', 260],
    ['purl', 'text', 'recommended', 240], ['cpe', 'text', undefined, 240], ['notice', 'overflow', undefined, 260],
    ['purpose', 'text', 'optional', 210], ['files', 'number', undefined, 72], ['dependencyCount', 'number', undefined, 110],
    ['dependencies', 'chips', undefined, 260], ['vulnerabilities', 'findings', undefined, 340],
  ],
  vulnerabilities: [
    ['vulnerability', 'text', undefined, 180], ['status', 'statuses', undefined, 180], ['conflict', 'overflow', undefined, 200],
    ['product', 'jump', undefined, 240], ['justification', 'text', undefined, 220], ['details', 'overflow', undefined, 260],
    ['assessments', 'overflow', undefined, 260], ['source', 'text', undefined, 170], ['id', 'text', undefined, 260],
  ],
  files: [
    ['name', 'jump', 'required', 200], ['kind', 'text', undefined, 90], ['purpose', 'text', 'optional', 210],
    ['package', 'chips', undefined, undefined], ['fromFile', 'chips', 'optional', 220], ['contentType', 'text', 'optional', 130],
    ['hashes', 'overflow', 'optional', 190], ['concluded', 'chips', 'optional', 200], ['declared', 'chips', 'optional', 200],
    ['copyright', 'text', 'optional', 260], ['id', 'text', 'required', 260],
  ],
  licenses: [
    ['name', 'jump', undefined, 200], ['kind', 'text', undefined, 90], ['text', 'text', 'required', 110],
    ['usedBy', 'number', undefined, 90], ['id', 'text', 'required', 260],
  ],
  relationships: [
    ['from', 'chips', 'required', 220], ['relationshipType', 'text', 'required', 180], ['to', 'chips', 'optional', 220],
    ['scope', 'text', 'optional', 100], ['class', 'text', 'optional', 220], ['comment', 'text', 'optional', 260],
    ['id', 'text', 'required', 260],
  ],
  other: [
    ['name', 'text', 'optional', 200], ['type', 'text', 'optional', 220], ['purpose', 'text', 'optional', 210],
    ['profile', 'text', undefined, 140], ['summary', 'text', undefined, 320], ['id', 'text', 'required', 260],
  ],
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
    parts: { title: 't', css: '', js: '', notices: noticesJson(), ...(columns === undefined ? {} : { columns }) },
    host: {
      location: { protocol: 'file:', pathname: '/work/report.html', reload() {} },
      open() {},
      pick: async () => ({ name: 'report.html', write: async (content: string) => void picks.push(content) }),
    },
    searchDelay: 0,
    confirm: () => false,
    attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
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
  it('is the table of every tab before the layout became configurable', () => {
    for (const tab of GRID_TABS) {
      assert.deepEqual(DEFAULT_LAYOUT[tab].columns.map((column) => [column.id, column.kind, column.level, column.width]), FROZEN[tab].map((row) => [...row]), tab);
      assert.ok(DEFAULT_LAYOUT[tab].columns.every((column) => column.align === undefined && column.help === undefined), tab);
    }
  });

  it('pins the first column of every table, sets monospace on the identifiers, and wraps nothing', () => {
    const mono = ['id', 'hashes', 'purl', 'cpe'];
    for (const tab of GRID_TABS) {
      const { pinned, columns } = DEFAULT_LAYOUT[tab];
      assert.equal(pinned, true, tab);
      assert.deepEqual(columns.filter((column) => column.monospace === true).map((column) => column.id), columns.map((column) => column.id).filter((id) => mono.includes(id)), tab);
      assert.ok(columns.every((column) => column.wrap === undefined && column.minWidth === undefined && column.maxWidth === undefined), tab);
    }
  });

  it('is the content of config/default.yaml, in the generated module', () => {
    const yaml = readFileSync(repoPath('config', 'default.yaml'), 'utf8');
    assert.equal(readFileSync(repoPath('src', 'config', 'default-config.generated.ts'), 'utf8'), renderDefaultConfig(yaml), 'run npm run generate-columns');
    assert.equal(readFileSync(repoPath('src', 'config', 'validate-config.generated.js'), 'utf8'), renderConfigValidator(), 'run npm run generate-columns');
    const config = load(yaml, { schema: CORE_SCHEMA }) as ColumnConfig;
    assert.deepEqual(resolveLayout(config, DEFAULT_LAYOUT), DEFAULT_LAYOUT);
  });

  it('draws every tab with the columns of the default, in order', () => {
    for (const tab of GRID_TABS) assert.deepEqual(heads(open(undefined, tab)), FROZEN[tab].map(([id]) => id), tab);
  });
});

describe('column names of a configuration file', () => {
  it('are unique in each tab', () => {
    for (const tab of GRID_TABS) assert.equal(new Set(COLUMN_NAMES[tab].keys()).size, COLUMN_NAMES[tab].size, tab);
  });

  it('name the type property of a relationship type, and never an internal identifier', () => {
    assert.equal(COLUMN_NAMES.relationships.get('type'), 'class');
    assert.equal(COLUMN_NAMES.packages.get('type'), 'type');
    for (const internal of ['version', 'id', 'class', 'purl', 'download']) {
      assert.throws(() => resolveLayout({ version: 1, tables: { packages: { columns: { [internal]: {} } } } }), (error: unknown) => error instanceof ConfigError && /tables\.packages\.columns\.[a-z]+: unknown column\. Known columns: name, vex, spdxId/.test(error.message), internal);
    }
  });
});

describe('resolving a configuration over the default', () => {
  it('replaces a mentioned tab as a whole and leaves every other tab as the default', () => {
    const layout = resolveLayout({ version: 1, tables: { files: { columns: { spdxId: {}, name: { level: 'required' } } } } });
    assert.deepEqual(layout.files.columns.map((column) => column.id), ['id', 'name']);
    for (const tab of GRID_TABS.filter((id) => id !== 'files')) assert.equal(layout[tab], DEFAULT_LAYOUT[tab], tab);
  });

  it('takes order, level, width, align, and help from the file, and gives no level to a column without one', () => {
    const layout = resolveLayout({
      version: 1,
      tables: { packages: { columns: { packageVersion: { level: 'optional', width: 90, align: 'center', help: 'Release' }, name: {} } } },
    });
    assert.deepEqual(layout.packages.columns, [
      { id: 'version', kind: 'text', level: 'optional', width: 90, align: 'center', help: 'Release' },
      { id: 'name', kind: 'jump' },
    ]);
  });
});

describe('a table page with a layout', () => {
  it('lists the columns in the order of the file and leaves out the others', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { packageVersion: {}, name: {}, spdxId: {} } } } }));
    assert.deepEqual(heads(root), ['version', 'name', 'id']);
  });

  it('colors a column by its level and leaves a column without one uncolored', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { name: { level: 'recommended' }, cpe: {} } } } }));
    assert.equal(head(root, 'name').closest('th')?.getAttribute('data-level'), 'recommended');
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

  it('draws the other tabs as before', () => {
    const root = open(resolveLayout({ version: 1, tables: { packages: { columns: { name: {} } } } }), 'files');
    assert.deepEqual(heads(root), FROZEN.files.map(([id]) => id));
  });
});

describe('Save as from a page with a column configuration', () => {
  const saved = async (columns: string | undefined): Promise<string> => {
    const picks: string[] = [];
    const root = open(undefined, 'packages', columns, picks);
    root.querySelector<HTMLElement>('header button[data-role="save-as"]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 50));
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
