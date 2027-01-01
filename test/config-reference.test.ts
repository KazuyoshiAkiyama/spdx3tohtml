import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parseColumnConfig } from '../src/config/yaml.ts';
import { COLUMN_NAMES, DEFAULT_LAYOUT, resolveColumnName, resolveLayout } from '../src/config/columns.ts';
import { COLUMN_CONFIG_SCHEMA } from '../src/config/schema.ts';
import type { TableLayout } from '../src/model/tables.ts';
import { GRID_TABS, type GridTab } from '../src/model/tabs.ts';
import { renderConfigReference, renderLayoutGolden } from '../scripts/columns-source.mjs';
import { assertGolden, UPDATE_GOLDENS } from './golden.ts';
import { repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';

const REFERENCE = repoPath('docs', 'command', 'config-reference.yaml');
const LAYOUT_GOLDEN = repoPath('test', 'golden', 'default-layout.json');
const defaults = (): string => readFileSync(repoPath('config', 'default.yaml'), 'utf8');
const reference = (): string => readFileSync(REFERENCE, 'utf8');
const EMPTY = { pinned: true, columns: [] };
const NOTHING: TableLayout = { packages: EMPTY, vulnerabilities: EMPTY, files: EMPTY, licenses: EMPTY, relationships: EMPTY, other: EMPTY };

interface Example {
  tab: GridTab;
  name: string;
  line: number;
}

function examples(text: string): Example[] {
  let tab: GridTab | undefined;
  return text.split('\n').flatMap((line, at) => {
    const heading = /^ {2}([a-z]+):$/.exec(line)?.[1];
    if (heading !== undefined && GRID_TABS.some((known) => known === heading)) tab = heading as GridTab;
    const example = /^ +# ([A-Za-z_]+): \{.*\}$/.exec(line)?.[1];
    return example === undefined || tab === undefined ? [] : [{ tab, name: example, line: at }];
  });
}

describe('the golden files of the default configuration', () => {
  it('hold the reference that the generator writes now', async () => {
    assertGolden(await renderConfigReference(defaults()), REFERENCE, 'The commented reference');
  });

  it('hold the layout that the default configuration resolves to now', () => {
    assertGolden(renderLayoutGolden(DEFAULT_LAYOUT), LAYOUT_GOLDEN, 'The resolved default layout');
  });

  it('are never written by a comparison, and a difference names the command that updates them and shows the changed lines', () => {
    const dir = tempDir('golden-');
    const path = join(dir, 'golden.txt');
    writeFileSync(path, 'a\nb: 200\nc\n');
    assert.throws(() => assertGolden('a\nb: 210\nc\n', path, 'The sample'), (error: unknown) => {
      const message = error instanceof Error ? error.message : '';
      return message.includes(`run ${UPDATE_GOLDENS}`) && message.includes('- 2: b: 200\n+ 2: b: 210') && message.includes('The sample differs from the golden file');
    });
    assert.equal(readFileSync(path, 'utf8'), 'a\nb: 200\nc\n');
    assertGolden('a\nb: 200\nc\n', path, 'The sample');
  });

  it('names another command that updates a golden file when the caller gives one', () => {
    const dir = tempDir('golden-');
    const path = join(dir, 'golden.txt');
    writeFileSync(path, 'a\n');
    assert.throws(() => assertGolden('b\n', path, 'The help', { changed: 'The help text', command: 'node dist/cli.js --help > golden.txt' }), (error: unknown) => {
      const message = error instanceof Error ? error.message : '';
      return message.includes('The help text changed. If that is intended, run node dist/cli.js --help > golden.txt') && !message.includes(UPDATE_GOLDENS);
    });
  });
});

describe('the commented reference', () => {
  it('is what --print-default-config of the built command prints', () => {
    const printed = spawnSync(process.execPath, [repoPath('dist', 'cli.js'), '--print-default-config'], { encoding: 'utf8' });
    assert.equal(printed.status, 0);
    assert.equal(printed.stdout, reference());
  });

  it('is a valid configuration that resolves to exactly the default layout', () => {
    assert.deepEqual(resolveLayout(parseColumnConfig(reference()), NOTHING), DEFAULT_LAYOUT);
  });

  it('names every table, every setting of the schema, and every known column of every table', () => {
    const text = reference();
    const { properties, $defs } = COLUMN_CONFIG_SCHEMA;
    for (const key of [...Object.keys(properties), ...Object.keys($defs.table.properties), ...Object.keys($defs.settings.properties)]) {
      assert.ok(new RegExp(`^# (tables\\.<table>\\.)?${key}: `, 'm').test(text), `the header does not describe ${key}`);
    }
    const listed = examples(text);
    for (const tab of GRID_TABS) {
      const shown = Object.keys(parseColumnConfig(text).tables[tab]?.columns ?? {});
      const commented = listed.filter((example) => example.tab === tab).map((example) => example.name);
      for (const name of COLUMN_NAMES[tab].keys()) assert.ok(shown.includes(name) || commented.includes(name), `${tab}.${name} is not in the reference`);
    }
  });

  it('gives each table an example of a property column that is not a known column', () => {
    for (const tab of GRID_TABS) {
      const own = examples(reference()).filter((example) => example.tab === tab && !COLUMN_NAMES[tab].has(example.name));
      assert.equal(own.length, 1, tab);
    }
  });

  it('resolves every commented-out line once it is uncommented', () => {
    const lines = reference().split('\n');
    const found = examples(reference());
    assert.ok(found.length >= GRID_TABS.length);
    for (const { tab, name, line } of found) {
      const open = lines.map((text, at) => (at === line ? text.replace('# ', '') : text)).join('\n');
      const layout = resolveLayout(parseColumnConfig(open), NOTHING);
      assert.ok(layout[tab].columns.some((column) => column.id === resolveColumnName(tab, name, tab).id), `${tab}.${name}`);
    }
  });
});
