import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classFields,
  emptyValue,
  IN_SCOPE_CLASSES,
  INDIVIDUAL_ONLY_CLASSES,
  PALETTE_CLASSES,
  PALETTE_GROUPS,
  profileFields,
  RELATIONSHIP_CLASSES,
} from '../src/model/catalog.ts';
import { classAssignment, isKindOf, primaryType } from '../src/model/classify.ts';
import { checkModelConformance, modelBounds } from '../src/model/conformance.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import type { Json } from '../src/model/json.ts';
import { createElement, createRelationship } from '../src/model/edit.ts';
import { legalRelationshipClasses, relationshipClassTypes, relationshipRule } from '../src/model/relationship-rules.ts';
import { CLASS_PARENTS, CONCRETE_CLASSES, RELATIONSHIP_TYPES } from '../src/model/schema-facts.generated.ts';
import { validateDocument } from '../src/model/validate.ts';
import { fixture } from './fixture.ts';

const MAJOR = ['core', 'software', 'simplelicensing', 'expandedlicensing', 'ai', 'dataset', 'build', 'security'];

function seed(): SpdxDocument {
  return parseDocument(JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [
      { type: 'CreationInfo', '@id': '_:info', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:seed:ann'] },
      { type: 'Person', spdxId: 'urn:seed:ann', name: 'Ann', creationInfo: '_:info' },
      { type: 'software_Package', spdxId: 'urn:seed:pkg', name: 'pkg', creationInfo: '_:info' },
      { type: 'security_Vulnerability', spdxId: 'urn:seed:cve', name: 'CVE-1', creationInfo: '_:info' },
    ],
  }));
}

function created(cls: string): SpdxDocument {
  const doc = seed();
  if (!isKindOf(cls, 'Relationship')) return createElement(doc, { type: cls, name: `New ${cls}` }, () => 'urn:seed:new');
  const relationshipType = relationshipClassTypes(cls)[0];
  assert.ok(relationshipType, cls);
  return createRelationship(doc, { from: 'urn:seed:cve', to: ['urn:seed:pkg'], relationshipType, type: cls }, () => 'urn:seed:new');
}

describe('in-scope classes', () => {
  it('are the instantiable Element subclasses of the major profiles, less the individual-only classes', () => {
    const expected = CONCRETE_CLASSES.filter((name) => {
      const assignment = classAssignment(name);
      return assignment !== undefined
        && MAJOR.includes(assignment.profile)
        && isKindOf(name, 'Element')
        && !INDIVIDUAL_ONLY_CLASSES.includes(name);
    });
    assert.deepEqual([...IN_SCOPE_CLASSES], expected);
    assert.equal(IN_SCOPE_CLASSES.length, 39);
    for (const name of ['Hash', 'CreationInfo', 'extension_CdxPropertiesExtension']) assert.equal(IN_SCOPE_CLASSES.includes(name), false, name);
  });

  it('leave out every abstract class, which the schema does not let a document instantiate', () => {
    const abstract = CLASS_PARENTS.map(([name]) => name).filter((name) => !CONCRETE_CLASSES.includes(name));
    for (const name of ['Element', 'Artifact', 'ElementCollection', 'software_SoftwareArtifact', 'simplelicensing_AnyLicenseInfo', 'security_VulnAssessmentRelationship']) {
      assert.ok(abstract.includes(name), name);
    }
    for (const name of abstract) assert.equal(IN_SCOPE_CLASSES.includes(name), false, name);
  });

  it('split into palette classes and relationship classes', () => {
    assert.deepEqual([...PALETTE_CLASSES, ...RELATIONSHIP_CLASSES].sort(), [...IN_SCOPE_CLASSES].sort());
    assert.deepEqual(PALETTE_GROUPS.flatMap((group) => [...group.classes]).sort(), [...PALETTE_CLASSES].sort());
    assert.equal(RELATIONSHIP_CLASSES.includes('Relationship'), true);
    assert.equal(RELATIONSHIP_CLASSES.includes('LifecycleScopedRelationship'), true);
    assert.equal(RELATIONSHIP_CLASSES.length, 12);
  });

  const rich = graphOf(parseDocument(fixture('rich-sample.spdx.json')));
  const richTypes = new Set(rich.map((obj) => primaryType(obj)));

  for (const cls of IN_SCOPE_CLASSES) {
    it(`${cls} is classified, creatable, schema-valid and model-conformant when created, and in the rich sample`, () => {
      const assignment = classAssignment(cls);
      assert.ok(assignment);
      assert.notEqual(assignment.family, 'other');
      assert.ok(assignment.tier);
      assert.equal(PALETTE_CLASSES.includes(cls) || RELATIONSHIP_CLASSES.includes(cls), true);
      const doc = created(cls);
      const made = graphOf(doc).at(-1);
      assert.equal(made?.['type'], cls);
      assert.equal(made?.['spdxId'], 'urn:seed:new');
      assert.equal(made?.['creationInfo'], '_:info');
      assert.deepEqual(validateDocument(doc), []);
      assert.deepEqual(checkModelConformance(doc), []);
      for (const bound of modelBounds(cls)) {
        const value: Json | undefined = made?.[bound.key];
        const count: number = Array.isArray(value) ? value.length : value === undefined ? 0 : 1;
        assert.ok(count >= bound.minCount && count <= (bound.maxCount ?? Infinity), `${cls} ${bound.key}`);
      }
      assert.equal(richTypes.has(cls), true, 'missing from fixtures/rich-sample.spdx.json');
    });
  }
});

describe('skeletons', () => {
  it('point a required reference at the element the new one is about when the class fits', () => {
    const doc = seed();
    const pkg = graphOf(doc).findIndex((obj) => obj['spdxId'] === 'urn:seed:pkg');
    const note = graphOf(createElement(doc, { type: 'Annotation', about: pkg }, () => 'urn:n')).at(-1);
    assert.equal(note?.['subject'], 'urn:seed:pkg');
    assert.equal(note?.['annotationType'], 'other');
    const snippet = graphOf(createElement(doc, { type: 'software_Snippet', about: pkg }, () => 'urn:s')).at(-1);
    assert.equal(snippet?.['software_snippetFromFile'], 'urn:spdx:spdx3tohtml:todo');
    const alone = graphOf(createElement(doc, { type: 'Annotation' }, () => 'urn:n')).at(-1);
    assert.equal(alone?.['subject'], 'NoAssertionElement');
  });

  it('fill a license set with two distinct members and an expression with NOASSERTION', () => {
    const set = graphOf(createElement(seed(), { type: 'expandedlicensing_ConjunctiveLicenseSet' }, () => 'urn:l')).at(-1);
    assert.deepEqual(set?.['expandedlicensing_member'], ['expandedlicensing_NoAssertionLicense', 'expandedlicensing_NoneLicense']);
    const expression = graphOf(createElement(seed(), { type: 'simplelicensing_LicenseExpression' }, () => 'urn:e')).at(-1);
    assert.equal(expression?.['simplelicensing_licenseExpression'], 'NOASSERTION');
  });

  it('seed every property the model makes mandatory, with the usual placeholders', () => {
    const model = graphOf(createElement(seed(), { type: 'ai_AIPackage', now: '2026-01-02T03:04:05Z' }, () => 'urn:m')).at(-1);
    assert.equal(model?.['name'], 'TODO');
    assert.equal(model?.['software_packageVersion'], 'TODO');
    assert.equal(model?.['software_downloadLocation'], 'urn:spdx:spdx3tohtml:todo');
    assert.equal(model?.['software_primaryPurpose'], 'other');
    assert.equal(model?.['releaseTime'], '2026-01-02T03:04:05Z');
    assert.equal(model?.['suppliedBy'], 'urn:spdx:spdx3tohtml:todo');
    const data = graphOf(createElement(seed(), { type: 'dataset_DatasetPackage', name: 'set', now: '2026-01-02T03:04:05Z' }, () => 'urn:d')).at(-1);
    assert.equal(data?.['name'], 'set');
    assert.deepEqual(data?.['originatedBy'], ['urn:spdx:spdx3tohtml:todo']);
    assert.equal(data?.['builtTime'], '2026-01-02T03:04:05Z');
    const file = graphOf(createElement(seed(), { type: 'software_File' }, () => 'urn:f')).at(-1);
    assert.equal(file?.['name'], 'TODO');
    const plain = graphOf(createElement(seed(), { type: 'Person' }, () => 'urn:p')).at(-1);
    assert.equal(Object.hasOwn(plain ?? {}, 'name'), false);
  });

  it('mark a field the model makes mandatory as required', () => {
    const required = (cls: string, key: string): boolean | undefined => classFields(cls).find((field) => field.key === key)?.required;
    assert.equal(required('software_Package', 'name'), true);
    assert.equal(required('ai_AIPackage', 'software_primaryPurpose'), true);
    assert.equal(required('software_Package', 'software_primaryPurpose'), false);
    assert.equal(required('Person', 'name'), false);
  });

  it('add nothing to a class the schema does not know', () => {
    const made = graphOf(createElement(seed(), { type: 'vendor_Widget' }, () => 'urn:w')).at(-1);
    assert.deepEqual(Object.keys(made ?? {}), ['type', 'spdxId', 'creationInfo']);
  });
});

describe('class fields', () => {
  it('come from the schema, the class first and its ancestors after', () => {
    const keys = classFields('ai_AIPackage').map((field) => field.key);
    assert.equal(keys[0]?.startsWith('ai_'), true);
    assert.ok(keys.indexOf('ai_typeOfModel') < keys.indexOf('software_packageVersion'));
    assert.ok(keys.indexOf('software_packageVersion') < keys.indexOf('suppliedBy'));
    assert.ok(keys.indexOf('suppliedBy') < keys.indexOf('name'));
    assert.equal(profileFields('ai_AIPackage').some((field) => field.key === 'name'), false);
    assert.deepEqual(classFields('vendor_Widget'), []);
  });

  it('give every in-scope class beyond the plain ones a field of its own to edit', () => {
    const plain = IN_SCOPE_CLASSES.filter((cls) => profileFields(cls).length === 0);
    assert.deepEqual(plain, ['Agent', 'Organization', 'Person', 'SoftwareAgent', 'Tool']);
  });

  it('start a field with a value of the kind its editor expects', () => {
    const field = (cls: string, key: string) => {
      const found = classFields(cls).find((item) => item.key === key);
      assert.ok(found, key);
      return found;
    };
    assert.equal(emptyValue(field('software_Package', 'software_packageVersion')), '');
    assert.deepEqual(emptyValue(field('software_Package', 'originatedBy')), []);
    assert.equal(emptyValue(field('security_EpssVulnAssessmentRelationship', 'security_probability')), 0);
    assert.equal(emptyValue(field('security_ExploitCatalogVulnAssessmentRelationship', 'security_exploited')), false);
    assert.equal(emptyValue(field('software_Package', 'software_primaryPurpose')), 'other');
  });
});

describe('connect rules', () => {
  it('answer for every pair of in-scope classes and every relationship type', () => {
    const known = new Set(CLASS_PARENTS.map(([name]) => name));
    for (const type of RELATIONSHIP_TYPES) {
      const rule = relationshipRule(type);
      assert.ok(known.has(rule.from) && known.has(rule.to), type);
    }
    const objects = IN_SCOPE_CLASSES.map((cls, position) => ({ type: cls, spdxId: `urn:c:${position}` }));
    const doc = parseDocument(JSON.stringify({ '@context': 'c', '@graph': objects }));
    for (let source = 0; source < objects.length; source += 1) {
      for (let target = 0; target < objects.length; target += 1) {
        if (source === target) continue;
        const choices = legalRelationshipClasses(doc, source, target);
        assert.equal(choices[0]?.cls, 'Relationship');
        assert.ok(choices[0].types.includes('other'));
      }
    }
  });

  it('offer an assessment class only from a vulnerability and only with its own type', () => {
    const doc = seed();
    const at = (id: string): number => graphOf(doc).findIndex((obj) => obj['spdxId'] === id);
    const forward = legalRelationshipClasses(doc, at('urn:seed:cve'), at('urn:seed:pkg'));
    assert.deepEqual(forward.map((choice) => choice.cls).sort(), [...RELATIONSHIP_CLASSES].sort());
    assert.deepEqual(forward.find((choice) => choice.cls === 'security_VexFixedVulnAssessmentRelationship')?.types, ['fixedIn']);
    assert.deepEqual(forward.find((choice) => choice.cls === 'security_EpssVulnAssessmentRelationship')?.types, ['hasAssessmentFor']);
    const back = legalRelationshipClasses(doc, at('urn:seed:pkg'), at('urn:seed:cve'));
    assert.deepEqual(back.map((choice) => choice.cls), ['Relationship', 'LifecycleScopedRelationship']);
  });

  it('hold for every relationship in the rich sample', () => {
    const rich = graphOf(parseDocument(fixture('rich-sample.spdx.json')));
    const types = new Map<string, string>();
    for (const obj of rich) {
      if (typeof obj['spdxId'] === 'string') types.set(obj['spdxId'], primaryType(obj));
    }
    for (const obj of rich) {
      const relationshipType = obj['relationshipType'];
      if (typeof relationshipType !== 'string') continue;
      const rule = relationshipRule(relationshipType);
      const from = typeof obj['from'] === 'string' ? types.get(obj['from']) : undefined;
      assert.ok(from !== undefined && isKindOf(from, rule.from), `${String(obj['spdxId'])}: from ${String(from)} is not a ${rule.from}`);
      for (const to of Array.isArray(obj['to']) ? obj['to'] : []) {
        const target = typeof to === 'string' ? types.get(to) : undefined;
        if (target === undefined) continue;
        assert.ok(isKindOf(target, rule.to), `${String(obj['spdxId'])}: to ${target} is not a ${rule.to}`);
      }
      assert.ok(relationshipClassTypes(primaryType(obj)).includes(relationshipType), `${String(obj['spdxId'])}: ${relationshipType}`);
    }
  });
});
