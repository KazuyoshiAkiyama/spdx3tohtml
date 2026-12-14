import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkModelConformance, modelBounds } from '../src/model/conformance.ts';
import { parseDocument, type SpdxDocument } from '../src/model/document.ts';
import type { JsonObject } from '../src/model/json.ts';
import { validateDocument } from '../src/model/validate.ts';
import { fixture } from './fixture.ts';

function documentOf(graph: JsonObject[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

const INFO = { type: 'CreationInfo', '@id': '_:info', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:t:ann'] };
const ANN = { type: 'Person', spdxId: 'urn:t:ann', name: 'Ann', creationInfo: '_:info' };

describe('model bounds', () => {
  it('reach a subclass through its ancestors', () => {
    assert.deepEqual(modelBounds('software_Package'), [{ key: 'name', minCount: 1 }]);
    assert.deepEqual(modelBounds('ai_AIPackage').map((bound) => bound.key).sort(), [
      'name', 'releaseTime', 'software_downloadLocation', 'software_packageVersion', 'software_primaryPurpose', 'suppliedBy',
    ]);
    assert.deepEqual(modelBounds('dataset_DatasetPackage').find((bound) => bound.key === 'originatedBy'), { key: 'originatedBy', minCount: 1, maxCount: 1 });
    assert.deepEqual(modelBounds('software_Snippet'), []);
    assert.deepEqual(modelBounds('Person'), []);
    assert.deepEqual(modelBounds('vendor_Widget'), []);
  });
});

describe('model conformance check', () => {
  it('reports what the schema validation cannot see', () => {
    const doc = documentOf([
      INFO,
      ANN,
      { type: 'software_Package', spdxId: 'urn:t:pkg', creationInfo: '_:info' },
      { type: 'ai_AIPackage', spdxId: 'urn:t:model', name: 'model', creationInfo: '_:info' },
    ]);
    assert.deepEqual(validateDocument(doc), []);
    const issues = checkModelConformance(doc);
    assert.deepEqual(issues.filter((issue) => issue.graphIndex === 2), [
      { graphIndex: 2, id: 'urn:t:pkg', cls: 'software_Package', key: 'name', field: 'name', count: 0, minCount: 1 },
    ]);
    assert.deepEqual(issues.filter((issue) => issue.graphIndex === 3).map((issue) => issue.key).sort(), [
      'releaseTime', 'software_downloadLocation', 'software_packageVersion', 'software_primaryPurpose', 'suppliedBy',
    ]);
    assert.equal(issues.length, 6);
  });

  it('counts a list by its items, null as nothing, and an empty string as one value', () => {
    const data = {
      type: 'dataset_DatasetPackage', spdxId: 'urn:t:data', creationInfo: '_:info', name: '', dataset_datasetType: ['other'],
      builtTime: '2026-01-01T00:00:00Z', releaseTime: null, software_downloadLocation: 'urn:t:where', software_primaryPurpose: 'data',
      originatedBy: ['urn:t:ann', 'urn:t:bob'],
    };
    const issues = checkModelConformance(documentOf([INFO, ANN, data]));
    assert.deepEqual(issues, [
      { graphIndex: 2, id: 'urn:t:data', cls: 'dataset_DatasetPackage', key: 'originatedBy', field: 'originatedBy', count: 2, minCount: 1, maxCount: 1 },
      { graphIndex: 2, id: 'urn:t:data', cls: 'dataset_DatasetPackage', key: 'releaseTime', field: 'releaseTime', count: 0, minCount: 1 },
    ]);
    const empty = checkModelConformance(documentOf([INFO, ANN, { ...data, releaseTime: '2026-01-01T00:00:00Z', originatedBy: [] }]));
    assert.deepEqual(empty.map((issue) => [issue.key, issue.count]), [['originatedBy', 0]]);
  });

  it('judges an object by its most specific known class and skips an unknown one', () => {
    const doc = documentOf([
      INFO,
      { type: ['software_Package', 'ai_AIPackage'], spdxId: 'urn:t:both', name: 'both', creationInfo: '_:info' },
      { type: 'vendor_Widget', spdxId: 'urn:t:widget' },
      { type: 'security_EpssVulnAssessmentRelationship', spdxId: 'urn:t:epss', from: 'urn:t:cve', to: ['urn:t:both'], relationshipType: 'hasAssessmentFor', security_probability: 0.5, creationInfo: '_:info' },
    ]);
    const issues = checkModelConformance(doc);
    assert.equal(issues.filter((issue) => issue.graphIndex === 1).every((issue) => issue.cls === 'ai_AIPackage'), true);
    assert.equal(issues.filter((issue) => issue.graphIndex === 1).length, 5);
    assert.equal(issues.some((issue) => issue.graphIndex === 2), false);
    assert.deepEqual(issues.filter((issue) => issue.graphIndex === 3).map((issue) => issue.key), ['security_publishedTime']);
  });

  it('reports a collection that lists elements and names no root', () => {
    const collection = (more: JsonObject): JsonObject => ({ type: 'software_Sbom', spdxId: 'urn:t:sbom', creationInfo: '_:info', ...more });
    const issuesOf = (more: JsonObject) => checkModelConformance(documentOf([INFO, ANN, collection(more)]));
    const missing = [{ graphIndex: 2, id: 'urn:t:sbom', cls: 'software_Sbom', key: 'rootElement', field: 'rootElement', count: 0, minCount: 1 }];
    assert.deepEqual(issuesOf({ element: ['urn:t:ann'], rootElement: [] }), missing);
    assert.deepEqual(issuesOf({ element: ['urn:t:ann'] }), missing);
    assert.deepEqual(issuesOf({ element: ['urn:t:ann'], rootElement: ['urn:t:ann'] }), []);
    assert.deepEqual(issuesOf({ element: [], rootElement: [] }), []);
    assert.deepEqual(issuesOf({}), []);
    assert.deepEqual(checkModelConformance(documentOf([INFO, { ...ANN, element: ['urn:t:ann'] }])), []);
  });

  it('checks an element written inline and points at the object that encloses it', () => {
    const doc = documentOf([
      INFO,
      ANN,
      {
        type: 'SpdxDocument',
        spdxId: 'urn:t:doc',
        creationInfo: '_:info',
        rootElement: [{ type: 'software_Package', spdxId: 'urn:t:inline-pkg', creationInfo: '_:info' }],
      },
      {
        type: 'Bom',
        spdxId: 'urn:t:bom',
        creationInfo: { type: 'CreationInfo', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:t:ann'] },
        element: [
          { type: 'software_File', spdxId: 'urn:t:inline-file', creationInfo: '_:info' },
          {
            type: 'software_Package',
            spdxId: 'urn:t:outer',
            name: 'outer',
            creationInfo: '_:info',
            originatedBy: [{ type: 'software_Package', spdxId: 'urn:t:deep', creationInfo: '_:info' }],
          },
          'urn:t:ann',
        ],
      },
    ]);
    assert.deepEqual(checkModelConformance(doc), [
      { graphIndex: 2, id: 'urn:t:inline-pkg', cls: 'software_Package', key: 'name', field: 'rootElement', count: 0, minCount: 1 },
      { graphIndex: 3, id: 'urn:t:bom', cls: 'Bom', key: 'rootElement', field: 'rootElement', count: 0, minCount: 1 },
      { graphIndex: 3, id: 'urn:t:inline-file', cls: 'software_File', key: 'name', field: 'element', count: 0, minCount: 1 },
      { graphIndex: 3, id: 'urn:t:deep', cls: 'software_Package', key: 'name', field: 'element', count: 0, minCount: 1 },
    ]);
  });

  it('finds nothing in the rich sample', () => {
    assert.deepEqual(checkModelConformance(parseDocument(fixture('rich-sample.spdx.json'))), []);
  });

  it('reports only genuinely missing properties in the AGL fixture', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const issues = checkModelConformance(doc);
    for (const issue of issues) {
      const obj = (doc.root['@graph'] as JsonObject[])[issue.graphIndex];
      assert.ok(obj);
      assert.equal(Object.hasOwn(obj, issue.key) && obj[issue.key] !== null, issue.count > 0, `${issue.cls} ${issue.key}`);
    }
  });
});
