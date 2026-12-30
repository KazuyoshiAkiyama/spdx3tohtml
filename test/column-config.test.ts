import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { loadAssets } from '../src/assets.ts';
import { CORE_SCHEMA, load } from 'js-yaml';
import { COLUMN_NAMES, DEFAULT_LAYOUT, resolveLayout } from '../src/config/columns.ts';
import type { ColumnConfig } from '../src/config/schema.ts';
import { classProperties, SUPPORTED_CLASSES } from '../src/model/catalog.ts';
import { COLUMN_PROPERTY, type TableLayout } from '../src/model/tables.ts';
import { GRID_TABS, tabOfClass } from '../src/model/tabs.ts';
import { DATA_END, dataStart, IMAGE_ID } from '../src/html/documents.ts';
import { pageStart, pageTail } from '../src/html/page.ts';
import { run } from '../src/cli/run.ts';
import { defaultConfigText, repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';
import { runCli, type Outcome } from './support/cli.ts';

const assets = { ...loadAssets(repoPath('dist')), css: 'body{}', js: 'globalThis.X = 1;', graph: '', validator: '' };

const INPUT = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [{ type: 'software_Package', spdxId: 'urn:p', name: 'pkg' }],
});

async function convert(args: string[], config?: string): Promise<Outcome> {
  const cwd = tempDir('spdx3-config-');
  await writeFile(join(cwd, 'in.json'), INPUT);
  if (config !== undefined) await writeFile(join(cwd, 'columns.yaml'), config);
  return runCli(['in.json', '-o', '-', ...args], assets, { cwd });
}

function embedded(html: string): ColumnConfig | null {
  const found = /<script type="application\/json" id="column-config">([\s\S]*?)<\/script>/.exec(html);
  return found?.[1] === undefined ? null : (JSON.parse(found[1]) as ColumnConfig);
}

async function given(yaml: string): Promise<ColumnConfig> {
  const outcome = await convert(['--config', 'columns.yaml'], yaml);
  assert.equal(outcome.code, 0, outcome.err);
  const config = embedded(outcome.out);
  assert.ok(config);
  return config;
}

const PACKAGES = (columns: string): string => `version: 1\ntables:\n  packages:\n    columns:\n${columns}`;

describe('--config', () => {
  it('writes the page with the file embedded after the notices, and a page without the option has no such tag', async () => {
    const plain = await convert([]);
    assert.equal(plain.code, 0);
    assert.equal(plain.out.includes('column-config'), false);
    const written = await convert(['--config', 'columns.yaml'], PACKAGES('      name: {level: required, width: 120}\n      cpe: {help: "Where it is"}\n'));
    assert.equal(written.code, 0, written.err);
    assert.deepEqual(embedded(written.out), { version: 1, tables: { packages: { columns: { name: { level: 'required', width: 120 }, cpe: { help: 'Where it is' } } } } });
    const at = (tag: string): number => written.out.indexOf(tag);
    assert.ok(at('id="license-notices"') < at('id="column-config"') && at('id="column-config"') < at('id="graph-script"'));
  });

  it('gives the page the layout of the file, with the cell kind of each property column and no level where the file gives none, even for a property the schema requires', async () => {
    const other = '  other:\n    columns:\n      name: {}\n      subject: {}\n      rootElement: {}\n      statement: {}\n      annotationType: {}\n';
    const layout = resolveLayout(await given(PACKAGES('      spdxId: {level: optional}\n      builtTime: {}\n      name: {width: 99}\n      limitation: {}\n      contentIdentifier: {}\n      energyConsumption: {}\n') + other));
    assert.deepEqual(layout.packages.columns.map((column) => [column.id, column.kind, column.level, column.width]), [
      ['id', 'text', 'optional', undefined], ['property:builtTime', 'text', undefined, undefined], ['name', 'link', undefined, 99],
      ['property:ai_limitation', 'text', undefined, undefined], ['property:software_contentIdentifier', 'overflow', undefined, undefined], ['property:ai_energyConsumption', 'text', undefined, undefined],
    ]);
    assert.deepEqual(layout.other.columns.map((column) => [column.id, column.kind, column.level]), [
      ['name', 'text', undefined], ['property:subject', 'chips', undefined], ['property:rootElement', 'chips', undefined], ['property:statement', 'text', undefined], ['property:annotationType', 'text', undefined],
    ]);
    assert.equal(layout.files, DEFAULT_LAYOUT.files);
  });

  it('accepts every property of every class on the table that shows its elements', async () => {
    const tables = Object.fromEntries(GRID_TABS.map((tab) => {
      const catalogKeys = [...new Set(SUPPORTED_CLASSES.filter((type) => tabOfClass(type) === tab).flatMap((type) => classProperties(type).map((field) => field.key)))];
      const bare = (key: string): string => key.replace(/^[a-z]+_/, '');
      const configName = (key: string): string => {
        const column = [...COLUMN_NAMES[tab]].find(([, id]) => COLUMN_PROPERTY[id] === key);
        if (column) return column[0];
        if (catalogKeys.some((other) => other !== key && bare(other) === bare(key))) return key;
        return bare(key);
      };
      const names = catalogKeys.map(configName);
      assert.ok(names.length > 5, tab);
      return [tab, { columns: Object.fromEntries(names.map((name) => [name, {}])) }];
    }));
    await given(JSON.stringify({ version: 1, tables }));
  });

  it('keeps the order of the file', async () => {
    const config = await given(PACKAGES('      spdxId: {}\n      name: {}\n      cpe: {}\n'));
    assert.deepEqual(Object.keys(config.tables.packages?.columns ?? {}), ['spdxId', 'name', 'cpe']);
  });

  it('reads yes as text and rejects on as a level, as the YAML 1.2 core schema does', async () => {
    const text = await convert(['--config', 'columns.yaml'], PACKAGES('      name: {help: yes}\n'));
    assert.equal(embedded(text.out)?.tables.packages?.columns['name']?.help, 'yes');
    const level = await convert(['--config', 'columns.yaml'], PACKAGES('      name: {level: on}\n'));
    assert.equal(level.code, 2);
    assert.match(level.err, /^Config tables\.packages\.columns\.name\.level: must be one of required, recommended, optional$/m);
  });

  it('refuses an unreadable file with exit 2', async () => {
    const missing = await convert(['--config', 'nope.yaml']);
    assert.equal(missing.code, 2);
    assert.match(missing.err, /Cannot read the config file/);
    assert.equal(missing.out, '');
  });

  const accepted: [label: string, yaml: string, widths: (number | undefined)[]][] = [
    ['a width equal to its minWidth', PACKAGES('      name: {width: 100, minWidth: 100}\n'), [100, 100, undefined]],
    ['a width equal to its maxWidth', PACKAGES('      name: {width: 200, maxWidth: 200}\n'), [200, undefined, 200]],
    ['a minWidth equal to the maxWidth', PACKAGES('      name: {minWidth: 120, maxWidth: 120}\n'), [undefined, 120, 120]],
    ['a minWidth without a width', PACKAGES('      name: {minWidth: 500}\n'), [undefined, 500, undefined]],
    ['a maxWidth without a width', PACKAGES('      name: {maxWidth: 40}\n'), [undefined, undefined, 40]],
    ['widths that are not whole numbers', PACKAGES('      name: {width: 123.5, minWidth: 10.25, maxWidth: 999.75}\n'), [123.5, 10.25, 999.75]],
    ['a table that is not pinned', 'version: 1\ntables:\n  packages:\n    pinned: false\n    columns:\n      name: {}\n', [undefined, undefined, undefined]],
  ];
  for (const [label, yaml, widths] of accepted) {
    it(`accepts ${label}, embeds it as written, and gives the column those widths`, async () => {
      const config = await given(yaml);
      assert.deepEqual(config, load(yaml, { schema: CORE_SCHEMA }));
      const [column] = resolveLayout(config).packages.columns;
      assert.deepEqual([column?.width, column?.minWidth, column?.maxWidth], widths);
    });
  }

  const rejected: [label: string, yaml: string, message: RegExp][] = [
    ['an unknown table', 'version: 1\ntables:\n  package:\n    columns:\n      name: {}\n', /^Config tables\.package: unknown table\. Known tables: packages, vulnerabilities, files, licenses, relationships, other$/m],
    ['the document tab, which has no columns', 'version: 1\ntables:\n  document:\n    columns:\n      name: {}\n', /^Config tables\.document: unknown table/m],
    ['a name with several close columns, and suggests at most three', PACKAGES('      sourceInf: {}\n'), /^Config tables\.packages\.columns\.sourceInf: unknown column\. Did you mean [^,?]+(, [^,?]+){0,2}\? Built-in columns: /m],
    ['a name with four close properties, and suggests the three closest', 'version: 1\ntables:\n  other:\n    columns:\n      buildTime: {}\n', /^Config tables\.other\.columns\.buildTime: unknown column\. Did you mean builtTime, buildType, buildEndTime\? Built-in columns: /m],
    ['an unknown column', PACKAGES('      nmae: {}\n'), /^Config tables\.packages\.columns\.nmae: unknown column\. Did you mean name\? Built-in columns: name, vex, spdxId, type, packageVersion, .*, dependencies, vulnerabilities\. Any SPDX 3\.0\.1 property of the elements in this table is also accepted$/m],
    ['builtDate, which is not an SPDX name, and suggests builtTime', PACKAGES('      builtDate: {}\n'), /^Config tables\.packages\.columns\.builtDate: unknown column\. Did you mean builtTime\? Built-in columns: name, vex, /m],
    ['releaseDate, which is not an SPDX name, and suggests releaseTime', PACKAGES('      releaseDate: {}\n'), /^Config tables\.packages\.columns\.releaseDate: unknown column\. Did you mean releaseTime\? Built-in columns: /m],
    ['a name that is far from every column and property, and suggests nothing', PACKAGES('      zzzzzzzzzz: {}\n'), /^Config tables\.packages\.columns\.zzzzzzzzzz: unknown column\. Built-in columns: name, vex, /m],
    ['a short name that is far from every column and property, and suggests nothing', PACKAGES('      foo: {}\n'), /^Config tables\.packages\.columns\.foo: unknown column\. Built-in columns: name, vex, /m],
    ['a property that no element of the table can carry, and names the table that can', PACKAGES('      isOsiApproved: {}\n'), /^Config tables\.packages\.columns\.isOsiApproved: unknown column\. isOsiApproved is an SPDX property, but no element of the packages table can have it\. Write it under tables\.licenses\.columns instead\. Built-in columns: /m],
    ['a property of the elements of another table of several', 'version: 1\ntables:\n  licenses:\n    columns:\n      builtTime: {}\n', /^Config tables\.licenses\.columns\.builtTime: unknown column\. builtTime is an SPDX property, but no element of the licenses table can have it\. Write it under tables\.packages\.columns or tables\.vulnerabilities\.columns or tables\.files\.columns or tables\.other\.columns instead\. /m],
    ['a property of a vulnerability, which left the other table with its element', 'version: 1\ntables:\n  other:\n    columns:\n      name: {}\n      publishedTime: {}\n', /^Config tables\.other\.columns\.publishedTime: .* Write it under tables\.vulnerabilities\.columns or tables\.relationships\.columns instead\. /m],
    ['a property with its profile prefix when the name without it is unambiguous', PACKAGES('      software_attributionText: {}\n'), /^Config tables\.packages\.columns\.software_attributionText: write attributionText, without the profile prefix\. The prefix is only accepted when two properties of this table have the same name without it$/m],
    ['the property of a known column under its prefixed name', PACKAGES('      software_packageVersion: {}\n'), /^Config tables\.packages\.columns\.software_packageVersion: software_packageVersion is the property of the built-in column packageVersion\. Write packageVersion$/m],
    ['two spellings of one property', PACKAGES('      attributionText: {}\n      software_attributionText: {}\n'), /^Config tables\.packages\.columns\.software_attributionText: write attributionText, without the profile prefix\./m],
    ['an internal column identifier', PACKAGES('      version: {}\n'), /^Config tables\.packages\.columns\.version: unknown column\./m],
    ['the internal identifier of the type of a relationship', 'version: 1\ntables:\n  relationships:\n    columns:\n      class: {}\n', /^Config tables\.relationships\.columns\.class: unknown column\. Built-in columns: from, relationshipType, to, scope, type, comment, spdxId\. Any SPDX 3\.0\.1 property of the elements in this table is also accepted$/m],
    ['an unknown setting', PACKAGES('      name: {colour: red}\n'), /^Config tables\.packages\.columns\.name\.colour: unknown setting\. Known settings: level, width, minWidth, maxWidth, align, help, monospace, wrap$/m],
    ['an unknown key of a table', 'version: 1\ntables:\n  packages:\n    columns:\n      name: {}\n    sort: name\n', /^Config tables\.packages\.sort: unknown key\. Known keys: pinned, columns$/m],
    ['an unknown key of the file', 'version: 1\ntables: {}\nextra: 1\n', /^Config extra: unknown key\. Known keys: version, tables$/m],
    ['hidable, which is a feature of the page and never a setting', PACKAGES('      name: {hidable: true}\n'), /^Config tables\.packages\.columns\.name\.hidable: unknown setting\. Known settings: /m],
    ['a pin on a column', PACKAGES('      name: {pinned: true}\n'), /^Config tables\.packages\.columns\.name\.pinned: unknown setting/m],
    ['pinned as text', 'version: 1\ntables:\n  packages:\n    pinned: sometimes\n    columns:\n      name: {}\n', /^Config tables\.packages\.pinned: must be a boolean$/m],
    ['pinned as a number', 'version: 1\ntables:\n  packages:\n    pinned: 1\n    columns:\n      name: {}\n', /^Config tables\.packages\.pinned: must be a boolean$/m],
    ['monospace as text', PACKAGES('      name: {monospace: "yes"}\n'), /^Config tables\.packages\.columns\.name\.monospace: must be a boolean$/m],
    ['wrap as a number', PACKAGES('      name: {wrap: 1}\n'), /^Config tables\.packages\.columns\.name\.wrap: must be a boolean$/m],
    ['a minWidth that is text', PACKAGES('      name: {minWidth: narrow}\n'), /^Config tables\.packages\.columns\.name\.minWidth: must be a number$/m],
    ['a maxWidth that is text', PACKAGES('      name: {maxWidth: wide}\n'), /^Config tables\.packages\.columns\.name\.maxWidth: must be a number$/m],
    ['a zero minWidth', PACKAGES('      name: {minWidth: 0}\n'), /^Config tables\.packages\.columns\.name\.minWidth: must be greater than 0$/m],
    ['a negative minWidth', PACKAGES('      name: {minWidth: -1}\n'), /^Config tables\.packages\.columns\.name\.minWidth: must be greater than 0$/m],
    ['a zero maxWidth', PACKAGES('      name: {maxWidth: 0}\n'), /^Config tables\.packages\.columns\.name\.maxWidth: must be greater than 0$/m],
    ['a negative maxWidth', PACKAGES('      name: {maxWidth: -9}\n'), /^Config tables\.packages\.columns\.name\.maxWidth: must be greater than 0$/m],
    ['a minWidth above the maxWidth', PACKAGES('      name: {minWidth: 300, maxWidth: 200}\n'), /^Config tables\.packages\.columns\.name\.minWidth: must not be greater than maxWidth \(200\)$/m],
    ['a width below the minWidth', PACKAGES('      name: {width: 80, minWidth: 100}\n'), /^Config tables\.packages\.columns\.name\.width: must not be less than minWidth \(100\)$/m],
    ['a width above the maxWidth', PACKAGES('      name: {width: 400, maxWidth: 300}\n'), /^Config tables\.packages\.columns\.name\.width: must not be greater than maxWidth \(300\)$/m],
    ['an invalid level', PACKAGES('      name: {level: mandatory}\n'), /^Config tables\.packages\.columns\.name\.level: must be one of required, recommended, optional$/m],
    ['the name of the unlevelled state as a level', PACKAGES('      name: {level: normal}\n'), /columns\.name\.level: must be one of/],
    ['an invalid align', PACKAGES('      name: {align: middle}\n'), /^Config tables\.packages\.columns\.name\.align: must be one of left, center, right$/m],
    ['a zero width', PACKAGES('      name: {width: 0}\n'), /^Config tables\.packages\.columns\.name\.width: must be greater than 0$/m],
    ['a negative width', PACKAGES('      name: {width: -5}\n'), /columns\.name\.width: must be greater than 0/],
    ['a width that is text', PACKAGES('      name: {width: wide}\n'), /^Config tables\.packages\.columns\.name\.width: must be a number$/m],
    ['columns as a list', 'version: 1\ntables:\n  packages:\n    columns: [name]\n', /^Config tables\.packages\.columns: must be a mapping$/m],
    ['settings as text', PACKAGES('      name: required\n'), /^Config tables\.packages\.columns\.name: must be a mapping$/m],
    ['help as a number', PACKAGES('      name: {help: 5}\n'), /^Config tables\.packages\.columns\.name\.help: must be a string$/m],
    ['a missing version', 'tables:\n  packages:\n    columns:\n      name: {}\n', /^Config version: is required$/m],
    ['an unsupported version', 'version: 2\ntables:\n  packages:\n    columns:\n      name: {}\n', /^Config version: must be 1$/m],
    ['a version that is text', 'version: "1"\ntables: {}\n', /^Config version: must be 1$/m],
    ['missing tables', 'version: 1\n', /^Config tables: is required$/m],
    ['empty columns', 'version: 1\ntables:\n  packages:\n    columns: {}\n', /^Config tables\.packages\.columns: must list at least one column$/m],
    ['a table without columns', 'version: 1\ntables:\n  packages: {}\n', /^Config tables\.packages\.columns: is required$/m],
    ['a duplicate key', PACKAGES('      name: {level: required}\n      name: {width: 10}\n'), /^Config is not valid YAML: duplicated mapping key/m],
    ['malformed YAML', 'version: 1\ntables: [\n', /^Config is not valid YAML: /m],
    ['an empty file', '', /^Config is not valid YAML: /m],
    ['a file that is not a mapping', '- version\n', /^Config: must be a mapping$/m],
  ];
  for (const [label, yaml, message] of rejected) {
    it(`refuses ${label} with exit 2 and a message, and writes no page`, async () => {
      const outcome = await convert(['--config', 'columns.yaml'], yaml);
      assert.equal(outcome.code, 2, outcome.err);
      assert.match(outcome.err, message);
      assert.equal(outcome.out, '');
    });
  }

  it('keeps every setting on the column that sets it, a property column included', async () => {
    const layout = resolveLayout(await given(PACKAGES('      name: {width: 150, minWidth: 100, maxWidth: 200, monospace: true, wrap: true}\n      cpe: {monospace: false, wrap: false}\n      notice: {}\n      attributionText: {level: optional, width: 300, minWidth: 100, maxWidth: 400, align: right, help: Notices, monospace: true, wrap: true}\n')));
    assert.deepEqual(layout.packages.columns, [
      { id: 'name', kind: 'link', width: 150, minWidth: 100, maxWidth: 200, monospace: true, wrap: true },
      { id: 'cpe', kind: 'text', monospace: false, wrap: false },
      { id: 'notice', kind: 'overflow' },
      { id: 'property:software_attributionText', kind: 'overflow', level: 'optional', width: 300, minWidth: 100, maxWidth: 400, align: 'right', help: 'Notices', monospace: true, wrap: true },
    ]);
  });
});

describe('--print-default-config', () => {
  it('prints the commented reference, which is a configuration, and exits 0, without an input', async () => {
    const stdout = new PassThrough();
    let out = '';
    stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
    assert.equal(await run(['--print-default-config'], { stdin: [], stdout, stderr: new PassThrough(), cwd: '/', stdinIsTTY: true }, assets), 0);
    assert.equal(out, defaultConfigText());
  });

  it('prints a file that --config accepts and that gives the default layout', async () => {
    const config = await given(defaultConfigText());
    const EMPTY = { pinned: true, columns: [] };
    const nothing: TableLayout = { packages: EMPTY, vulnerabilities: EMPTY, files: EMPTY, licenses: EMPTY, relationships: EMPTY, other: EMPTY };
    assert.deepEqual(resolveLayout(config, nothing), DEFAULT_LAYOUT);
  });
});

describe('the page template', () => {
  it('is the same as before for a page without a column configuration', () => {
    const input = { title: 'T', css: 'c{}', js: 'j();', graph: 'g();', validator: 'v();', notices: '{"n":1}' };
    const html = `${pageStart(input, 'KERNEL')}${dataStart(IMAGE_ID.main)}IMAGE${DATA_END}${pageTail(input)}`;
    assert.equal(html, `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>T</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<script>addEventListener('load', () => { if (!document.getElementById('page-end')) document.body.textContent = 'Cannot read the input. The file is damaged or cut off. Get it again'; });</script>
<style>c{}</style>
</head>
<body>
<div id="app"><p role="status">Loading the document…</p></div>
<script id="app-script">j();</script>
<script type="text/plain" id="kernel">KERNEL</script>
<script type="text/plain" id="image">IMAGE</script>

<script type="application/json" id="license-notices">{"n":1}</script>
<script type="text/plain" id="graph-script">g();</script>
<script type="text/plain" id="validator-script">v();</script>
<i id="page-end" hidden></i>
</body>
</html>
`);
  });
});
