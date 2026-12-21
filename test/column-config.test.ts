import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { CORE_SCHEMA, load } from 'js-yaml';
import { COLUMN_NAMES, DEFAULT_LAYOUT, resolveColumnName, resolveLayout, type ColumnConfig } from '../src/config/columns.ts';
import { classFields, IN_SCOPE_CLASSES } from '../src/model/catalog.ts';
import { COLUMN_PROPERTY, GRID_TABS, tabOfClass, type TableLayout } from '../src/model/tables.ts';
import { run } from '../src/cli/run.ts';
import { renderPage } from '../src/html/page.ts';
import type { Packed } from '../src/html/packed.ts';
import { defaultConfigText, licenseTexts, noticesJson } from './fixture.ts';
import { tempDir } from './support/temp.ts';

const assets = { css: 'body{}', js: 'globalThis.X = 1;', notices: noticesJson(), defaultConfig: defaultConfigText(), licenseTexts };

const INPUT = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [{ type: 'software_Package', spdxId: 'urn:p', name: 'pkg' }],
});

interface Outcome {
  code: number;
  out: string;
  err: string;
}

async function convert(args: string[], config?: string): Promise<Outcome> {
  const cwd = tempDir('spdx3-config-');
  await writeFile(join(cwd, 'in.json'), INPUT);
  if (config !== undefined) await writeFile(join(cwd, 'columns.yaml'), config);
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run(['in.json', '-o', '-', ...args], { stdin: [], stdout, stderr, cwd, stdinIsTTY: false }, assets);
  return { code, out, err };
}

function embedded(html: string): ColumnConfig | null {
  const found = /<script type="application\/json" id="column-config">([\s\S]*?)<\/script>/.exec(html);
  return found?.[1] === undefined ? null : (JSON.parse(found[1]) as ColumnConfig);
}

const PACKAGES = (columns: string): string => `version: 1\ntables:\n  packages:\n    columns:\n${columns}`;

describe('--config', () => {
  it('writes the page with the file embedded between the notices and the script, and a page without the option has no such tag', async () => {
    const plain = await convert([]);
    assert.equal(plain.code, 0);
    assert.equal(plain.out.includes('column-config'), false);
    const given = await convert(['--config', 'columns.yaml'], PACKAGES('      name: {level: required, width: 120}\n      cpe: {help: "Where it is"}\n'));
    assert.equal(given.code, 0, given.err);
    assert.deepEqual(embedded(given.out), { version: 1, tables: { packages: { columns: { name: { level: 'required', width: 120 }, cpe: { help: 'Where it is' } } } } });
    const at = (tag: string): number => given.out.indexOf(tag);
    assert.ok(at('id="license-notices"') < at('id="column-config"') && at('id="column-config"') < at('id="app-script"'));
  });

  it('gives the page the layout of the file', async () => {
    const given = await convert(['--config', 'columns.yaml'], PACKAGES('      spdxId: {level: optional}\n      name: {width: 99}\n'));
    const config = embedded(given.out);
    assert.ok(config);
    const layout = resolveLayout(config);
    assert.deepEqual(layout.packages.columns.map((column) => [column.id, column.level, column.width]), [['id', 'optional', undefined], ['name', undefined, 99]]);
    assert.equal(layout.files, DEFAULT_LAYOUT.files);
  });

  it('accepts every property of every class on the table that shows its elements', async () => {
    const tables = Object.fromEntries(GRID_TABS.map((tab) => {
      const catalogKeys = [...new Set(IN_SCOPE_CLASSES.filter((type) => tabOfClass(type) === tab).flatMap((type) => classFields(type).map((field) => field.key)))];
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
    const given = await convert(['--config', 'columns.yaml'], JSON.stringify({ version: 1, tables }));
    assert.equal(given.code, 0, given.err);
  });

  it('keeps the order of the file', async () => {
    const given = await convert(['--config', 'columns.yaml'], PACKAGES('      spdxId: {}\n      name: {}\n      cpe: {}\n'));
    assert.deepEqual(Object.keys(embedded(given.out)?.tables.packages?.columns ?? {}), ['spdxId', 'name', 'cpe']);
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

  const accepted: [label: string, yaml: string][] = [
    ['a width equal to its minWidth', PACKAGES('      name: {width: 100, minWidth: 100}\n')],
    ['a width equal to its maxWidth', PACKAGES('      name: {width: 200, maxWidth: 200}\n')],
    ['a minWidth equal to the maxWidth', PACKAGES('      name: {minWidth: 120, maxWidth: 120}\n')],
    ['a minWidth without a width', PACKAGES('      name: {minWidth: 500}\n')],
    ['a width that is not a whole number', PACKAGES('      name: {width: 123.5}\n')],
    ['a table that is not pinned', 'version: 1\ntables:\n  packages:\n    pinned: false\n    columns:\n      name: {}\n'],
  ];
  for (const [label, yaml] of accepted) {
    it(`accepts ${label} and embeds it as written`, async () => {
      const outcome = await convert(['--config', 'columns.yaml'], yaml);
      assert.equal(outcome.code, 0, outcome.err);
      assert.deepEqual(embedded(outcome.out), load(yaml, { schema: CORE_SCHEMA }));
    });
  }

  const rejected: [label: string, yaml: string, message: RegExp][] = [
    ['an unknown table', 'version: 1\ntables:\n  package:\n    columns:\n      name: {}\n', /^Config tables\.package: unknown table\. Known tables: packages, vulnerabilities, files, licenses, relationships, other$/m],
    ['the document tab, which has no columns', 'version: 1\ntables:\n  document:\n    columns:\n      name: {}\n', /^Config tables\.document: unknown table/m],
    ['a name with several close columns, and suggests at most three', PACKAGES('      sourceInf: {}\n'), /^Config tables\.packages\.columns\.sourceInf: unknown column\. Did you mean [^,?]+(, [^,?]+){0,2}\? Known columns: /m],
    ['a name with four close properties, and suggests the three closest', 'version: 1\ntables:\n  other:\n    columns:\n      buildTime: {}\n', /^Config tables\.other\.columns\.buildTime: unknown column\. Did you mean builtTime, buildType, buildEndTime\? Known columns: /m],
    ['an unknown column', PACKAGES('      nmae: {}\n'), /^Config tables\.packages\.columns\.nmae: unknown column\. Did you mean name\? Known columns: name, vex, spdxId, type, packageVersion, .*, dependencies, vulnerabilities\. Any SPDX 3\.0\.1 property of the elements in this table is also accepted$/m],
    ['builtDate, which is not an SPDX name, and suggests builtTime', PACKAGES('      builtDate: {}\n'), /^Config tables\.packages\.columns\.builtDate: unknown column\. Did you mean builtTime\? Known columns: name, vex, /m],
    ['releaseDate, which is not an SPDX name, and suggests releaseTime', PACKAGES('      releaseDate: {}\n'), /^Config tables\.packages\.columns\.releaseDate: unknown column\. Did you mean releaseTime\? Known columns: /m],
    ['a name that is far from every column and property, and suggests nothing', PACKAGES('      zzzzzzzzzz: {}\n'), /^Config tables\.packages\.columns\.zzzzzzzzzz: unknown column\. Known columns: name, vex, /m],
    ['a property that no element of the table can carry, and names the table that can', PACKAGES('      isOsiApproved: {}\n'), /^Config tables\.packages\.columns\.isOsiApproved: unknown column\. isOsiApproved is an SPDX property, but no element of the packages table can carry it\. Write it under tables\.licenses\.columns instead\. Known columns: /m],
    ['a property of the elements of another table of several', 'version: 1\ntables:\n  licenses:\n    columns:\n      builtTime: {}\n', /^Config tables\.licenses\.columns\.builtTime: unknown column\. builtTime is an SPDX property, but no element of the licenses table can carry it\. Write it under tables\.packages\.columns or tables\.vulnerabilities\.columns or tables\.files\.columns or tables\.other\.columns instead\. /m],
    ['a property of a vulnerability, which left the other table with its element', 'version: 1\ntables:\n  other:\n    columns:\n      name: {}\n      publishedTime: {}\n', /^Config tables\.other\.columns\.publishedTime: .* Write it under tables\.vulnerabilities\.columns or tables\.relationships\.columns instead\. /m],
    ['a property with its profile prefix when the bare name is unambiguous', PACKAGES('      software_attributionText: {}\n'), /^Config tables\.packages\.columns\.software_attributionText: write the bare name attributionText\. The profile prefix is only accepted when two properties of this table share one bare name$/m],
    ['the property of a known column under its prefixed name', PACKAGES('      software_packageVersion: {}\n'), /^Config tables\.packages\.columns\.software_packageVersion: software_packageVersion is the property of the known column packageVersion\. Write packageVersion$/m],
    ['two spellings of one property', PACKAGES('      attributionText: {}\n      software_attributionText: {}\n'), /^Config tables\.packages\.columns\.software_attributionText: write the bare name attributionText\./m],
    ['an internal column identifier', PACKAGES('      version: {}\n'), /^Config tables\.packages\.columns\.version: unknown column\./m],
    ['the internal identifier of the type of a relationship', 'version: 1\ntables:\n  relationships:\n    columns:\n      class: {}\n', /^Config tables\.relationships\.columns\.class: unknown column\. Known columns: from, relationshipType, to, scope, type, comment, spdxId\. Any SPDX 3\.0\.1 property of the elements in this table is also accepted$/m],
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
});

describe('pinned, monospace, wrap, minWidth and maxWidth', () => {
  const given = async (yaml: string): Promise<TableLayout> => {
    const outcome = await convert(['--config', 'columns.yaml'], yaml);
    assert.equal(outcome.code, 0, outcome.err);
    const config = embedded(outcome.out);
    assert.ok(config);
    return resolveLayout(config);
  };

  it('pins the first column of a table unless the table says pinned: false', async () => {
    assert.equal((await given(PACKAGES('      name: {}\n'))).packages.pinned, true);
    assert.equal((await given('version: 1\ntables:\n  packages:\n    pinned: true\n    columns:\n      name: {}\n')).packages.pinned, true);
    assert.equal((await given('version: 1\ntables:\n  packages:\n    pinned: false\n    columns:\n      name: {}\n')).packages.pinned, false);
  });

  it('does not inherit pinned from the default for a table the file names', async () => {
    const layout = resolveLayout({ version: 1, tables: { files: { columns: { name: {} } } } }, { ...DEFAULT_LAYOUT, files: { pinned: false, columns: [] } });
    assert.equal(layout.files.pinned, true);
    assert.equal(layout.packages.pinned, DEFAULT_LAYOUT.packages.pinned);
  });

  it('keeps monospace, wrap, minWidth and maxWidth on the column that sets them', async () => {
    const layout = await given(PACKAGES('      name: {width: 150, minWidth: 100, maxWidth: 200, monospace: true, wrap: true}\n      cpe: {monospace: false, wrap: false}\n      notice: {}\n      attributionText: {minWidth: 100, maxWidth: 400}\n'));
    assert.deepEqual(layout.packages.columns, [
      { id: 'name', kind: 'jump', width: 150, minWidth: 100, maxWidth: 200, monospace: true, wrap: true },
      { id: 'cpe', kind: 'text', monospace: false, wrap: false },
      { id: 'notice', kind: 'overflow' },
      { id: 'property:software_attributionText', kind: 'overflow', minWidth: 100, maxWidth: 400 },
    ]);
  });

  it('accepts a width on a bound and a minWidth equal to the maxWidth', async () => {
    const layout = await given(PACKAGES('      name: {width: 100, minWidth: 100}\n      cpe: {width: 200, maxWidth: 200}\n      notice: {minWidth: 120, maxWidth: 120}\n'));
    assert.deepEqual(layout.packages.columns.map((column) => [column.width, column.minWidth, column.maxWidth]), [[100, 100, undefined], [200, undefined, 200], [undefined, 120, 120]]);
  });

  it('accepts a minWidth or a maxWidth without a width', async () => {
    const layout = await given(PACKAGES('      name: {minWidth: 500}\n      cpe: {maxWidth: 40}\n'));
    assert.deepEqual(layout.packages.columns.map((column) => [column.width, column.minWidth, column.maxWidth]), [[undefined, 500, undefined], [undefined, undefined, 40]]);
  });

  it('does not change a number it was given', async () => {
    const layout = await given(PACKAGES('      name: {width: 123.5, minWidth: 10.25, maxWidth: 999.75}\n'));
    assert.deepEqual(layout.packages.columns.map((column) => [column.width, column.minWidth, column.maxWidth]), [[123.5, 10.25, 999.75]]);
  });

  it('puts the packages, files, licenses, relationships and other tables of the default config on the pinned first column', () => {
    for (const tab of GRID_TABS) assert.equal(DEFAULT_LAYOUT[tab].pinned, true, tab);
  });
});

describe('property columns', () => {
  const layoutOf = (columns: string): TableLayout => resolveLayout({ version: 1, tables: { packages: { columns: Object.fromEntries(columns.split(' ').map((name) => [name, {}])) } } });

  it('shows any property that an element of the table can carry as a column, between the known ones and in the order written', () => {
    const { columns } = layoutOf('name attributionText builtTime limitation spdxId').packages;
    assert.deepEqual(columns.map((column) => [column.id, column.kind]), [
      ['name', 'jump'], ['property:software_attributionText', 'overflow'], ['property:builtTime', 'text'], ['property:ai_limitation', 'text'], ['id', 'text'],
    ]);
  });

  it('gives each value kind the cell kind its column is drawn with', () => {
    const kinds = (tab: 'packages' | 'other', names: string[]): Record<string, string> =>
      Object.fromEntries(resolveLayout({ version: 1, tables: { [tab]: { columns: Object.fromEntries(names.map((name) => [name, {}])) } } })[tab].columns.map((column) => [column.id, column.kind]));
    assert.deepEqual(kinds('packages', ['builtTime', 'attributionText', 'contentIdentifier', 'energyConsumption']), {
      'property:builtTime': 'text',
      'property:software_attributionText': 'overflow',
      'property:software_contentIdentifier': 'overflow',
      'property:ai_energyConsumption': 'text',
    });
    assert.deepEqual(kinds('other', ['subject', 'rootElement', 'statement']), {
      'property:subject': 'chips',
      'property:rootElement': 'chips',
      'property:statement': 'text',
    });
  });

  it('applies every setting of a column to a property column and keeps pinned and the other tables as they are', () => {
    const layout = resolveLayout({ version: 1, tables: { packages: { pinned: false, columns: { name: {}, attributionText: { level: 'optional', width: 300, minWidth: 100, maxWidth: 400, align: 'right', help: 'Notices', monospace: true, wrap: true } } } } });
    assert.deepEqual(layout.packages.columns[1], { id: 'property:software_attributionText', kind: 'overflow', level: 'optional', width: 300, minWidth: 100, maxWidth: 400, align: 'right', help: 'Notices', monospace: true, wrap: true });
    assert.equal(layout.packages.pinned, false);
    assert.equal(layout.files, DEFAULT_LAYOUT.files);
  });

  it('leaves the level unset when the file gives none, whatever the schema says', () => {
    const layout = resolveLayout({ version: 1, tables: { other: { columns: { name: {}, annotationType: {} } } } });
    assert.equal(layout.other.columns[1]?.id, 'property:annotationType');
    assert.equal(layout.other.columns[1]?.level, undefined);
  });

  it('accepts a property on the tab of every class that can carry it', () => {
    assert.equal(resolveLayout({ version: 1, tables: { licenses: { columns: { name: {}, isOsiApproved: {} } } } }).licenses.columns[1]?.id, 'property:expandedlicensing_isOsiApproved');
    assert.equal(resolveLayout({ version: 1, tables: { relationships: { columns: { from: {}, completeness: {} } } } }).relationships.columns[1]?.id, 'property:completeness');
  });

  it('asks for the prefixed spelling, and accepts only that one, when two properties share a bare name', () => {
    const keys = ['core_foo', 'software_foo', 'bar'];
    assert.throws(() => resolveColumnName('packages', 'foo', 'p', keys), { message: 'p: ambiguous column. Several properties of this table are called foo. Write one of core_foo, software_foo' });
    assert.throws(() => resolveColumnName('packages', 'ai_foo', 'p', keys), /Write one of core_foo, software_foo/);
    assert.equal(resolveColumnName('packages', 'software_foo', 'p', keys).id, 'property:software_foo');
    assert.equal(resolveColumnName('packages', 'bar', 'p', keys).id, 'property:bar');
  });

  it('offers at most three close names and none that are far away', () => {
    const message = (name: string): string => {
      try {
        resolveColumnName('packages', name, 'p');
      } catch (error) {
        return String(error instanceof Error ? error.message : error);
      }
      return '';
    };
    assert.match(message('buildTime'), /Did you mean builtTime\?/);
    assert.match(message('nmae'), /Did you mean name\?/);
    for (const name of ['sourceInf', 'verifiedUsin', 'ddescription', 'standardNam']) {
      const hint = /Did you mean ([^?]*)\?/.exec(message(name))?.[1];
      assert.ok(hint !== undefined && hint.split(', ').length <= 3, name);
    }
    assert.doesNotMatch(message('qqqqqqqq'), /Did you mean/);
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
    const given = await convert(['--config', 'columns.yaml'], defaultConfigText());
    assert.equal(given.code, 0, given.err);
    const config = embedded(given.out);
    assert.ok(config);
    const EMPTY = { pinned: true, columns: [] };
    const nothing: TableLayout = { packages: EMPTY, vulnerabilities: EMPTY, files: EMPTY, licenses: EMPTY, relationships: EMPTY, other: EMPTY };
    assert.deepEqual(resolveLayout(config, nothing), DEFAULT_LAYOUT);
  });
});

describe('the page template', () => {
  it('is the same as before for a page without a column configuration', () => {
    const html = renderPage({ title: 'T', css: 'c{}', js: 'j();', packedDocument: 'PACKED' as Packed, notices: '{"n":1}' });
    assert.equal(html, `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>T</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<style>c{}</style>
</head>
<body>
<div id="app"></div>
<script type="application/octet-stream" id="spdx-data" data-encoding="gzip+base64">PACKED</script>
<script type="application/json" id="license-notices">{"n":1}</script>
<script id="app-script">j();</script>
</body>
</html>
`);
  });

  it('adds the column configuration between the notices and the script, escaped for a script', () => {
    const html = renderPage({ title: 'T', css: '', js: 'j();', packedDocument: '' as Packed, notices: '{}', columns: '{"help":"</script>"}' });
    assert.ok(html.includes('<script type="application/json" id="license-notices">{}</script>\n<script type="application/json" id="column-config">{"help":"\\u003c/script\\u003e"}</script>\n<script id="app-script">'));
  });
});
