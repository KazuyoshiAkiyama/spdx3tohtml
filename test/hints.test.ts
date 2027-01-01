import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { JsonObject } from '../src/model/json.ts';
import { hintFinder } from '../src/model/hints.ts';

const NONE = 'https://spdx.org/rdf/3.0.1/terms/Core/NoneElement', NO_ASSERTION = 'https://spdx.org/rdf/3.0.1/terms/Core/NoAssertionElement';
const joins = (from: string, relationshipType: string, to: string[], type = 'Relationship'): JsonObject => ({ type, spdxId: `urn:${relationshipType}`, from, relationshipType, to });
// Each relationship in a part of its own, as the page reads a large document.
function hintsOf(...graph: JsonObject[]): [number, string, string][] {
  const finder = hintFinder();
  graph.forEach((member, at) => finder.read([member], at));
  return finder.found().map(({ graphIndex, kind, field }) => [graphIndex, kind, field]);
}

it('hints at relationships that are valid and say something else than is meant', () => {
  const affected = 'security_VexAffectedVulnAssessmentRelationship', license = { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit' };
  assert.deepEqual(hintsOf(
    joins('urn:cve', 'doesNotAffect', ['urn:a'], affected), joins('urn:cve', 'affects', ['urn:a'], affected),
    joins('urn:mit', 'hasDeclaredLicense', ['urn:a']), joins('urn:a', 'hasDeclaredLicense', ['urn:mit']), joins('urn:mit', 'other', ['urn:a']),
    joins('urn:a', 'dependsOn', ['urn:b', 'urn:a']), joins('urn:a', 'dependsOn', ['urn:b']),
    joins('urn:a', 'dependsOn', [NONE, 'urn:b']), joins('urn:a', 'dependsOn', [NONE]), joins('urn:a', 'dependsOn', [NO_ASSERTION, 'urn:b']),
    license,
  ), [[0, 'vex', 'relationshipType'], [2, 'license', 'from'], [5, 'self', 'to'], [7, 'none', 'to']]);
  assert.deepEqual(hintsOf(joins('urn:a', 'dependsOn', [NONE, NONE])), []);
  assert.deepEqual(hintsOf(joins('urn:a', 'dependsOn', [NONE, 'urn:a'])), [[0, 'self', 'to'], [0, 'none', 'to']]);
});
