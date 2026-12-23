import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { run } from '../src/cli/run.ts';
import { fixture, licenseTexts, repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';

const dist = (name: string): string => readFileSync(repoPath('dist', name), 'utf8');
const assets = { css: dist('app.css'), js: dist('app.js'), graph: dist('graph.js'), notices: dist('notices.json'), defaultConfig: dist('default-columns.yaml'), licenseTexts };
const VENDOR = fixture('vex/vendor.openvex.json');
const DISTRIBUTOR = fixture('vex/distributor.openvex.json');
const STATEMENT = { vulnerability: { name: 'CVE-2026-1001' }, products: [{ '@id': 'pkg:npm/alpha@1.0.0' }], status: 'affected' };
const openvex = (extra: Record<string, unknown>): string => JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements: [STATEMENT], ...extra });

let cwd = '';

before(() => {
  cwd = tempDir('spdx3-vex-');
  writeFileSync(join(cwd, 'in.json'), fixture('vex/sbom.spdx.json'));
  writeFileSync(join(cwd, 'vendor.openvex.json'), VENDOR);
  mkdirSync(join(cwd, 'sub'));
  writeFileSync(join(cwd, 'sub', 'distributor.openvex.json'), DISTRIBUTOR);
  writeFileSync(join(cwd, 'bad.json'), 'not json');
  writeFileSync(join(cwd, 'bom.json'), `﻿${VENDOR}`);
  writeFileSync(join(cwd, 'not-vex.json'), '{"a":1}');
  writeFileSync(join(cwd, 'old.json'), openvex({ '@context': 'https://openvex.dev/ns/v0.0.1' }));
  writeFileSync(join(cwd, 'broken.json'), openvex({ '@context': 'https://openvex.dev\n' }));
  writeFileSync(join(cwd, 'status.json'), openvex({ statements: [{ ...STATEMENT, status: 'maybe' }] }));
});

after(() => rmSync(cwd, { recursive: true, force: true }));

async function convert(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run([...argv, '-o', '-'], { stdin: [], stdout, stderr, cwd, stdinIsTTY: false }, assets);
  return { code, out, err };
}

const embedded = (html: string): unknown => {
  const element = parseHTML(html).document.querySelector('#vex-statements');
  return element === null ? null : JSON.parse(element.textContent ?? '');
};

describe('--vex', () => {
  it('embeds the statements of one file, with the base name of the file', async () => {
    const result = await convert(['in.json', '--vex', 'vendor.openvex.json']);
    assert.equal(result.code, 0);
    const statements = embedded(result.out) as { source: string; vulnerability: string; status: string }[];
    assert.deepEqual([...new Set(statements.map((statement) => statement.source))], ['vendor.openvex.json']);
    assert.deepEqual(statements.map((statement) => [statement.vulnerability, statement.status]), [
      ['CVE-2026-1001', 'affected'], ['CVE-2026-1002', 'fixed'], ['CVE-2026-1002', 'under_investigation'], ['CVE-2026-1003', 'not_affected'],
    ]);
  });

  it('embeds the statements of two files in the order given, and names a file by its base name and not its path', async () => {
    const result = await convert(['in.json', '--vex', 'vendor.openvex.json', '--vex', 'sub/distributor.openvex.json']);
    assert.equal(result.code, 0);
    const sources = (embedded(result.out) as { source: string }[]).map((statement) => statement.source);
    assert.equal(sources[0], 'vendor.openvex.json');
    assert.equal(sources.at(-1), 'distributor.openvex.json');
    assert.equal(sources.every((source) => !source.includes('/')), true);
    const swapped = await convert(['in.json', '--vex', 'sub/distributor.openvex.json', '--vex', 'vendor.openvex.json']);
    assert.equal((embedded(swapped.out) as { source: string }[])[0]?.source, 'distributor.openvex.json');
  });

  it('reads a file that starts with a byte order mark', async () => {
    const result = await convert(['in.json', '--vex', 'bom.json']);
    assert.equal(result.code, 0);
    assert.notEqual(embedded(result.out), null);
  });

  it('writes one warning for each product that matches no package, in the order of the statements and their products', async () => {
    const result = await convert(['in.json', '--vex', 'vendor.openvex.json', '--vex', 'sub/distributor.openvex.json']);
    assert.equal(result.err, [
      'Warning: vendor.openvex.json: pkg:npm/epsilon@5.0.1 matches no package',
      'Warning: vendor.openvex.json: pkg:npm/zeta matches no package',
      'Warning: vendor.openvex.json: a product without a package URL matches no package',
      '',
    ].join('\n'));
  });

  it('matches a package whose package URL is an identifier written as a reference, also one later in @graph behind many other references', async () => {
    const others = Array.from({ length: 5000 }, (_, i) => ({ type: 'software_Package', spdxId: `urn:other${i}`, name: 'other', externalIdentifier: [`_:other${i}`] }));
    writeFileSync(join(cwd, 'ref.json'), JSON.stringify({ '@graph': [
      { type: 'software_Package', spdxId: 'urn:alpha', name: 'alpha', externalIdentifier: ['_:purl'] },
      ...others,
      { type: 'ExternalIdentifier', '@id': '_:purl', externalIdentifierType: 'packageUrl', identifier: 'pkg:npm/alpha@1.0.0' },
    ] }));
    writeFileSync(join(cwd, 'alpha.json'), openvex({ statements: [{ ...STATEMENT, status: 'fixed' }] }));
    const result = await convert(['ref.json', '--vex', 'alpha.json']);
    assert.equal(result.code, 0);
    assert.equal(result.err, '');
  });

  it('matches an identifier of the type purl, written inline or as a reference to an earlier node', async () => {
    writeFileSync(join(cwd, 'purl.json'), JSON.stringify({ '@graph': [
      { type: 'software_Package', spdxId: 'urn:alpha', name: 'alpha', externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'purl', identifier: 'pkg:npm/alpha@1.0.0' }] },
      { type: 'ExternalIdentifier', '@id': '_:beta', externalIdentifierType: 'purl', identifier: 'pkg:npm/beta@1.0.0' },
      { type: 'software_Package', spdxId: 'urn:beta', name: 'beta', externalIdentifier: '_:beta' },
    ] }));
    writeFileSync(join(cwd, 'purl-vex.json'), openvex({ statements: [{ ...STATEMENT, status: 'fixed', products: [{ '@id': 'pkg:npm/alpha@1.0.0' }, { '@id': 'pkg:npm/beta@1.0.0' }] }] }));
    const result = await convert(['purl.json', '--vex', 'purl-vex.json']);
    assert.equal(result.code, 0);
    assert.equal(result.err, '');
  });

  it('keeps a warning on one line when the product holds a control character', async () => {
    writeFileSync(join(cwd, 'control.json'), openvex({ statements: [{ vulnerability: { name: 'V' }, status: 'fixed', products: [{ '@id': 'pkg:npm/x@1\nWarning: \u001b[31m' }] }] }));
    const result = await convert(['in.json', '--vex', 'control.json']);
    rmSync(join(cwd, 'control.json'));
    assert.equal(result.err, 'Warning: control.json: pkg:npm/x@1\\u000aWarning: \\u001b[31m matches no package\n');
  });

  it('writes a page with no vex-statements element when the option is not given', async () => {
    const result = await convert(['in.json']);
    assert.equal(result.code, 0);
    assert.equal(embedded(result.out), null);
    assert.equal(result.err, '');
  });

  for (const view of ['both', 'table'] as const) {
    for (const edit of ['on', 'off'] as const) {
      it(`writes the statements into a page with --view ${view} and --edit ${edit}`, async () => {
        const result = await convert(['in.json', '--view', view, '--edit', edit, '--vex', 'vendor.openvex.json']);
        assert.equal(result.code, 0);
        assert.notEqual(embedded(result.out), null);
      });
    }
  }

  const REFUSALS: { name: string; argv: string[]; code: number; message: RegExp }[] = [
    { name: 'a file that is missing', argv: ['--vex', 'missing.json'], code: 2, message: /^Cannot read the OpenVEX file missing\.json$/ },
    { name: 'a file that is not JSON', argv: ['--vex', 'bad.json'], code: 2, message: /^bad\.json: not JSON$/ },
    { name: 'JSON that is not OpenVEX', argv: ['--vex', 'not-vex.json'], code: 2, message: /^not-vex\.json: not OpenVEX 0\.2\.x: / },
    { name: 'OpenVEX 0.0.1', argv: ['--vex', 'old.json'], code: 2, message: /^old\.json: @context is https:\/\/openvex\.dev\/ns\/v0\.0\.1, and only OpenVEX 0\.2\.x/ },
    { name: 'an @context with a line break', argv: ['--vex', 'broken.json'], code: 2, message: /^broken\.json: @context is https:\/\/openvex\.dev\\u000a, and only/ },
    { name: 'a status that OpenVEX does not have', argv: ['--vex', 'status.json'], code: 2, message: /^status\.json: not OpenVEX 0\.2\.x: statements\.0\.status / },
    { name: 'the second of two files being bad', argv: ['--vex', 'vendor.openvex.json', '--vex', 'bad.json'], code: 2, message: /^bad\.json: not JSON$/ },
    { name: '--view graph', argv: ['--view', 'graph', '--vex', 'vendor.openvex.json'], code: 2, message: /^--vex needs a table, and --view graph writes none$/ },
  ];
  for (const { name, argv, code, message } of REFUSALS) {
    it(`exits with ${code}, writes one line, and writes no page for ${name}`, async () => {
      const before = readdirSync(cwd).sort();
      const result = await convert(['in.json', ...argv]);
      assert.equal(result.code, code);
      assert.equal(result.out, '');
      assert.match(result.err.replace(/\n$/, ''), message);
      assert.equal(result.err.split('\n').length, 2);
      assert.deepEqual(readdirSync(cwd).sort(), before);
    });
  }

  it('fails before it writes a warning, when a later file is bad', async () => {
    const result = await convert(['in.json', '--vex', 'vendor.openvex.json', '--vex', 'bad.json']);
    assert.equal(result.err.includes('Warning'), false);
  });
});
