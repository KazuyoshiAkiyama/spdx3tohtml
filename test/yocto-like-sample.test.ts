import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { olderEdition } from '../scripts/gen-yocto-like-sample-old.mjs';
import { SUPPORTED_CLASSES } from '../src/model/catalog.ts';
import { primaryType } from '../src/model/classify.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { fixture, repoPath } from './fixture.ts';
import { baseScore, factProblems } from './support/sample-facts.ts';
import { checkModelConformance, validateDocument } from './support/validation.ts';

describe('Yocto-like sample', () => {
  const doc = parseDocument(fixture('yocto-like-sample.spdx.json'));
  const graph = graphOf(doc);

  it('is what the generator writes', () => {
    const result = spawnSync(process.execPath, [repoPath('scripts', 'gen-yocto-like-sample.mjs'), '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, fixture('yocto-like-sample.spdx.json'));
  });

  it('contradicts itself nowhere', () => {
    assert.equal(baseScore('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H'), 9.8);
    const older = parseDocument(JSON.stringify(olderEdition(JSON.parse(fixture('yocto-like-sample.spdx.json')))));
    for (const edition of [doc, older]) assert.deepEqual([...validateDocument(edition), ...checkModelConformance(edition), ...factProblems(edition)], []);
  });

  it('validates and stays diverse and moderate in size', () => {
    assert.deepEqual(validateDocument(doc), []);
    const classes = new Set(graph.map((obj) => primaryType(obj)));
    const relationshipTypes = new Set(graph.map((obj) => obj['relationshipType']).filter((type) => typeof type === 'string'));
    for (const cls of SUPPORTED_CLASSES) assert.ok(classes.has(cls), `${cls} is missing`);
    assert.ok(relationshipTypes.size >= 15, `${relationshipTypes.size} relationship types`);
    assert.ok(graph.length >= 400 && graph.length <= 1200, `${graph.length} objects`);
  });
});
