import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classProperties } from '../src/model/catalog.ts';
import { relationshipRule } from '../src/model/relationship-rules.ts';
import { CLASS_PARENTS, CONCRETE_CLASSES, RELATIONSHIP_TYPES } from '../src/model/schema-facts.generated.ts';
import { SPDX2_FIELDS } from '../src/model/spdx2-fields.ts';

describe('connect rules', () => {
  it('name only classes of the schema', () => {
    const known = new Set(CLASS_PARENTS.map(([name]) => name));
    for (const type of RELATIONSHIP_TYPES) {
      const rule = relationshipRule(type);
      assert.ok(known.has(rule.from) && known.has(rule.to), type);
    }
  });
});

describe('SPDX 2.3 field names', () => {
  it('hold only classes of the schema and only properties that the schema gives them', () => {
    for (const [type, fields] of Object.entries(SPDX2_FIELDS)) {
      assert.ok(CONCRETE_CLASSES.includes(type), type);
      const known = new Set([...classProperties(type).map((field) => field.key), 'spdxId']);
      for (const key of Object.keys(fields)) assert.ok(known.has(key), `${type}.${key}`);
    }
  });
});
