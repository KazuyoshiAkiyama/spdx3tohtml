import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import { checkModelConformance } from '../src/model/conformance.ts';
import { validateDocument } from '../src/model/validate.ts';
import { repoPath } from './fixture.ts';

for (const edition of ['new', 'old']) it(`writes a valid document with exactly the number of elements that was asked for, in the ${edition} edition`, () => {
  const dir = mkdtempSync(join(tmpdir(), 'large-'));
  try {
    const out = join(dir, 'large.json');
    const made = spawnSync(process.execPath, [repoPath('scripts/gen-large-fixture.mjs'), out, '1000', edition], { encoding: 'utf8' });
    assert.equal(made.status, 0, made.stderr);
    const doc = parseDocument(readFileSync(out, 'utf8'));
    const graph = doc.root['@graph'] as { spdxId?: string; '@id'?: string }[];
    assert.equal(graph.length, 1000);
    assert.equal(new Set(graph.map((obj) => obj.spdxId ?? obj['@id'])).size, 1000);
    assert.deepEqual([validateDocument(doc), checkModelConformance(doc)], [[], []]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
