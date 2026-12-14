import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';

const INPUT = repoPath('fixtures', 'rich-sample.spdx.json');
const LATER = `data:text/javascript,${encodeURIComponent(`
const RealDate = Date;
const year = 365 * 24 * 3600 * 1000;
globalThis.Date = class extends RealDate {
  constructor(...args) { if (args.length === 0) super(RealDate.now() + year); else super(...args); }
  static now() { return RealDate.now() + year; }
};
let seed = 0.123;
Math.random = () => { seed = (seed * 9301 + 0.49297) % 1; return seed; };
`)}`;

const ALL_OPTIONS = [
  '-t', 'A title', '--icon', repoPath('examples', 's-bomb-icon.png'), '--theme', 'nord', '--lang', 'ja',
  '--view', 'table', '--edit', 'off', '--config', repoPath('examples', 'licence-review.yaml'),
  '--vex', repoPath('fixtures', 'vex', 'vendor.openvex.json'), '--vex', repoPath('fixtures', 'vex', 'distributor.openvex.json'),
];

const STALE_CODE = '0'.repeat(40);
const STALE_DOCUMENT = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'software_Package', spdxId: 'urn:package', name: 'package', verifiedUsing: [{ type: 'PackageVerificationCode', algorithm: 'sha1', hashValue: STALE_CODE }] },
    { type: 'software_File', spdxId: 'urn:file', name: 'file', verifiedUsing: [{ type: 'Hash', algorithm: 'sha1', hashValue: 'd6a770ba38583ed4bb4525bd96e50461655d2758' }] },
    { type: 'Relationship', spdxId: 'urn:contains', from: 'urn:package', relationshipType: 'contains', to: ['urn:file'] },
  ],
});

const ROWS: { name: string; argv: string[] }[] = [
  { name: 'the defaults', argv: [INPUT] },
  { name: 'every option that changes the page', argv: [INPUT, ...ALL_OPTIONS] },
];

function written(argv: string[], flags: string[]): Buffer {
  const cwd = mkdtempSync(join(tmpdir(), 'spdx3-repro-'));
  try {
    writeFileSync(join(cwd, 'stale.json'), STALE_DOCUMENT);
    const result = spawnSync(process.execPath, [...flags, repoPath('dist', 'cli.js'), ...argv, '-o', 'out'], { cwd, encoding: 'utf8', timeout: 60_000 });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(join(cwd, 'out'));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe('on one machine, two runs of the command', () => {
  for (const { name, argv } of ROWS) {
    it(`write the same bytes for ${name}, whatever the clock, Math.random, and working directory`, () => {
      assert.equal(written(argv, []).equals(written(argv, ['--import', LATER])), true);
    });
  }

  it('write the same bytes for a rehash that changes a code', () => {
    const argv = ['rehash', 'stale.json'];
    const first = written(argv, []);
    assert.equal(first.includes(STALE_CODE), false);
    assert.equal(first.equals(written(argv, ['--import', LATER])), true);
  });
});
