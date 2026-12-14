import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readdirSync } from 'node:fs';
import { MODEL_TAG, parseRestrictions } from '../scripts/model-cardinality.mjs';
import { MODEL_CARDINALITY_UPDATES } from '../src/model/model-cardinality.generated.ts';
import { CLASS_PARENTS, CLASS_PROPERTIES } from '../src/model/schema-facts.generated.ts';
import { DATA_CREDITS } from '../src/notice/declared.ts';
import { repoPath } from './fixture.ts';

describe('the SPDX version', () => {
  it('is the same in the schema, the model source, and the credit', () => {
    assert.deepEqual(readdirSync(repoPath('schema')).filter((name) => name.startsWith('spdx-')), [`spdx-json-schema-${MODEL_TAG}.json`]);
    assert.ok(DATA_CREDITS.some((credit) => credit.name.startsWith(`SPDX ${MODEL_TAG} JSON Schema`) && credit.source.includes(`/${MODEL_TAG}/`)));
  });
});

describe('model cardinality updates', () => {
  it('are the ones the SPDX 3.0.1 model states', () => {
    assert.deepEqual(MODEL_CARDINALITY_UPDATES, [
      ['ai_AIPackage', [
        { key: 'releaseTime', minCount: 1 },
        { key: 'suppliedBy', minCount: 1 },
        { key: 'software_downloadLocation', minCount: 1 },
        { key: 'software_packageVersion', minCount: 1 },
        { key: 'software_primaryPurpose', minCount: 1 },
      ]],
      ['dataset_DatasetPackage', [
        { key: 'builtTime', minCount: 1 },
        { key: 'originatedBy', minCount: 1, maxCount: 1 },
        { key: 'releaseTime', minCount: 1 },
        { key: 'software_downloadLocation', minCount: 1 },
        { key: 'software_primaryPurpose', minCount: 1 },
      ]],
      ['security_EpssVulnAssessmentRelationship', [{ key: 'security_publishedTime', minCount: 1 }]],
      ['software_File', [{ key: 'name', minCount: 1 }]],
      ['software_Package', [{ key: 'name', minCount: 1 }]],
    ]);
  });

  it('name only classes and properties that the schema knows', () => {
    const parents = new Map(CLASS_PARENTS);
    const properties = new Map(CLASS_PROPERTIES);
    const inherited = (cls: string): string[] => [
      ...(properties.get(cls) ?? []).map((fact) => fact.key),
      ...(parents.get(cls) ?? []).flatMap((parent) => inherited(parent)),
    ];
    for (const [cls, updates] of MODEL_CARDINALITY_UPDATES) {
      assert.ok(parents.has(cls), cls);
      const keys = inherited(cls);
      for (const update of updates) assert.ok(keys.includes(update.key), `${cls} ${update.key}`);
    }
  });

  it('are read from a class file of the model', () => {
    const text = [
      '## Properties',
      '',
      '- datasetType',
      '  - type: DatasetType',
      '  - minCount: 1',
      '',
      '## External properties restrictions',
      '',
      '- /Core/Artifact/originatedBy',
      '  - minCount: 1',
      '  - maxCount: 1',
      '- /Software/Package/downloadLocation',
      '  - minCount: 1',
      '',
    ].join('\n');
    assert.deepEqual(parseRestrictions(text), [
      { key: 'originatedBy', declaredBy: 'Artifact', minCount: 1, maxCount: 1 },
      { key: 'software_downloadLocation', declaredBy: 'software_Package', minCount: 1 },
    ]);
    assert.deepEqual(parseRestrictions('## Properties\n\n- name\n  - minCount: 1\n'), []);
    assert.throws(() => parseRestrictions('## External properties restrictions\n\n- something else\n'), /cannot read/);
  });
});
