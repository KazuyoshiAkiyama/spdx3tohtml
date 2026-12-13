import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { DEFAULT_LAYOUT, resolveLayout, type ColumnConfig } from '../src/config/columns.ts';
import { GRID_TABS, type TableLayout } from '../src/model/tables.ts';
import { run } from '../src/cli/run.ts';
import { renderPage } from '../src/html/page.ts';
import { defaultConfigText, noticesJson } from './fixture.ts';

const assets = { css: 'body{}', js: 'globalThis.X = 1;', notices: noticesJson(), defaultConfig: defaultConfigText() };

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
  const cwd = await mkdtemp(join(tmpdir(), 'spdx3-config-'));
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
  it('writes the page with the file embedded, and a page without the option has no such tag', async () => {
    const plain = await convert([]);
    assert.equal(plain.code, 0);
    assert.equal(plain.out.includes('column-config'), false);
    const given = await convert(['--config', 'columns.yaml'], PACKAGES('      name: {level: required, width: 120}\n      cpe: {help: "Where it is"}\n'));
    assert.equal(given.code, 0, given.err);
    assert.deepEqual(embedded(given.out), { version: 1, tables: { packages: { columns: { name: { level: 'required', width: 120 }, cpe: { help: 'Where it is' } } } } });
  });

  it('gives the page the layout of the file', async () => {
    const given = await convert(['--config', 'columns.yaml'], PACKAGES('      spdxId: {level: optional}\n      name: {width: 99}\n'));
    const config = embedded(given.out);
    assert.ok(config);
    const layout = resolveLayout(config);
    assert.deepEqual(layout.packages.map((column) => [column.id, column.level, column.width]), [['id', 'optional', undefined], ['name', undefined, 99]]);
    assert.equal(layout.files, DEFAULT_LAYOUT.files);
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

  const rejected: [label: string, yaml: string, message: RegExp][] = [
    ['an unknown table', 'version: 1\ntables:\n  package:\n    columns:\n      name: {}\n', /^Config tables\.package: unknown table\. Known tables: packages, files, licenses, relationships, other$/m],
    ['the document tab, which has no columns', 'version: 1\ntables:\n  document:\n    columns:\n      name: {}\n', /^Config tables\.document: unknown table/m],
    ['an unknown column', PACKAGES('      nmae: {}\n'), /^Config tables\.packages\.columns\.nmae: unknown column\. Known columns: name, spdxId, type, packageVersion,/m],
    ['an internal column identifier', PACKAGES('      version: {}\n'), /^Config tables\.packages\.columns\.version: unknown column\./m],
    ['the internal identifier of the type of a relationship', 'version: 1\ntables:\n  relationships:\n    columns:\n      class: {}\n', /^Config tables\.relationships\.columns\.class: unknown column\. Known columns: from, relationshipType, to, scope, type, comment, spdxId$/m],
    ['an unknown setting', PACKAGES('      name: {colour: red}\n'), /^Config tables\.packages\.columns\.name\.colour: unknown setting\. Known settings: level, width, align, help$/m],
    ['an unknown key of a table', 'version: 1\ntables:\n  packages:\n    columns:\n      name: {}\n    sort: name\n', /^Config tables\.packages\.sort: unknown key\. Known keys: columns$/m],
    ['an unknown key of the file', 'version: 1\ntables: {}\nextra: 1\n', /^Config extra: unknown key\. Known keys: version, tables$/m],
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

describe('--print-default-config', () => {
  it('prints config/default.yaml and exits 0, without an input', async () => {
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
    const nothing = Object.fromEntries(GRID_TABS.map((tab) => [tab, []])) as unknown as TableLayout;
    assert.deepEqual(resolveLayout(config, nothing), DEFAULT_LAYOUT);
  });
});

describe('the page template', () => {
  it('is the same as before for a page without a column configuration', () => {
    const html = renderPage({ title: 'T', css: 'c{}', js: 'j();', documentJson: '{"a":1}', notices: '{"n":1}' });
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
<script type="application/ld+json" id="spdx-data">{"a":1}</script>
<script type="application/json" id="license-notices">{"n":1}</script>
<script id="app-script">j();</script>
</body>
</html>
`);
  });

  it('adds the column configuration between the notices and the script, escaped for a script', () => {
    const html = renderPage({ title: 'T', css: '', js: 'j();', documentJson: '{}', notices: '{}', columns: '{"help":"</script>"}' });
    assert.ok(html.includes('<script type="application/json" id="license-notices">{}</script>\n<script type="application/json" id="column-config">{"help":"\\u003c/script\\u003e"}</script>\n<script id="app-script">'));
  });
});
