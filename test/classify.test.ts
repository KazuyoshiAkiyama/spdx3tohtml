import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import schema from '../schema/spdx-json-schema-3.0.1.json' with { type: 'json' };
import { collapsesOnOpen } from '../src/app/graph.ts';
import {
  classAssignment,
  PROFILE_DEFAULT_TIER,
  PROFILE_FAMILY,
  schemaClassNames,
  typeFamily,
  nodeTier,
  primaryType,
} from '../src/model/classify.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import {
  cytoscapeElements,
  DEFAULT_EDGE_COLOR,
  EDGE_COLOR,
  edgeColor,
  FAMILY_COLOR,
  popupCard,
} from '../src/model/presentation.ts';
import { relationshipTypeValues, validateDocument } from '../src/model/validate.ts';
import { fixture } from './fixture.ts';

describe('schema class inventory', () => {
  it('assigns a mapped family and tier to every class in the bundled schema', () => {
    const defs = schema.$defs;
    const fromSchema = Object.keys(defs)
      .filter((key) => key.endsWith('_props'))
      .map((key) => key.slice(0, -'_props'.length))
      .filter((name) => name !== '')
      .sort((left, right) => left.localeCompare(right, 'en'));
    assert.deepEqual(schemaClassNames(), fromSchema);
    assert.ok(fromSchema.length > 0);
    const profiles = new Set<string>();
    for (const name of fromSchema) {
      const assignment = classAssignment(name);
      assert.ok(assignment, name);
      assert.equal(assignment.family, typeFamily(name), name);
      assert.equal(assignment.tier, nodeTier(name), name);
      assert.notEqual(assignment.family, 'other', name);
      if (assignment.familyFrom === 'profile') assert.equal(assignment.family, PROFILE_FAMILY[assignment.profile], name);
      else {
        assert.equal(assignment.profile, 'core', name);
        assert.ok(assignment.family === 'agent' || assignment.family === 'document', name);
      }
      assert.ok(PROFILE_DEFAULT_TIER[assignment.profile], assignment.profile);
      profiles.add(assignment.profile);
      if (assignment.tierFrom === 'profile') assert.equal(assignment.tier, PROFILE_DEFAULT_TIER[assignment.profile], name);
    }
    for (const profile of profiles) {
      assert.equal(Object.hasOwn(PROFILE_FAMILY, profile), true, profile);
      assert.equal(Object.hasOwn(PROFILE_DEFAULT_TIER, profile), true, profile);
    }
    assert.equal(typeFamily('ai_AIPackage'), 'ai');
    assert.equal(nodeTier('ai_AIPackage'), 'primary');
    assert.equal(typeFamily('dataset_DatasetPackage'), 'dataset');
    assert.equal(nodeTier('dataset_DatasetPackage'), 'primary');
    assert.equal(typeFamily('build_Build'), 'build');
    assert.equal(nodeTier('build_Build'), 'build');
    assert.equal(nodeTier('software_Sbom'), 'primary');
    assert.equal(nodeTier('software_Snippet'), 'file');
    assert.equal(typeFamily('security_CvssV3VulnAssessmentRelationship'), 'security');
    assert.equal(nodeTier('security_CvssV3VulnAssessmentRelationship'), 'relationship');
    assert.equal(nodeTier('LifecycleScopedRelationship'), 'relationship');
    assert.equal(typeFamily('CreationInfo'), 'core');
  });
});

describe('multi-type classification', () => {
  it('prefers the most specific profile class over a core base', () => {
    assert.equal(primaryType({ type: ['Element', 'Artifact', 'software_File'] }), 'software_File');
    assert.equal(primaryType({ type: ['software_Package', 'ai_AIPackage'] }), 'ai_AIPackage');
    assert.equal(primaryType({ type: ['Relationship', 'LifecycleScopedRelationship'] }), 'LifecycleScopedRelationship');
    assert.equal(primaryType({ type: ['Relationship', 'security_VexAffectedVulnAssessmentRelationship'] }), 'security_VexAffectedVulnAssessmentRelationship');
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: ['Element', 'Artifact', 'software_File'], spdxId: 'file', name: 'main.c' },
        { type: ['software_Package', 'ai_AIPackage'], spdxId: 'model', name: 'model', ai_typeOfModel: 'transformer' },
      ],
    }));
    const elements = cytoscapeElements(doc, { query: '', type: '' });
    const file = elements.nodes.find((node) => node.data.label === 'main.c');
    const model = elements.nodes.find((node) => node.data.label === 'model');
    assert.equal(file?.data.shape, 'rectangle');
    assert.equal(file?.data.color, FAMILY_COLOR.software);
    assert.equal(model?.data.shape, 'round-rectangle');
    assert.equal(model?.data.color, FAMILY_COLOR.ai);
    const card = popupCard(doc, graphOf(doc).findIndex((obj) => obj['name'] === 'model'));
    assert.equal(card?.type, 'ai_AIPackage');
    assert.equal(card?.family, 'ai');
    assert.equal(card?.core.find((field) => field.key === 'ai_typeOfModel')?.text, 'transformer');
  });
});

describe('relationship colors', () => {
  it('colors every schema relationship type and keeps pairs distinct', () => {
    const values = relationshipTypeValues();
    assert.ok(values.length >= 57);
    for (const value of values) {
      assert.notEqual(edgeColor(value), DEFAULT_EDGE_COLOR, value);
      assert.equal(EDGE_COLOR[value], edgeColor(value), value);
    }
    const byColor = new Map<string, string[]>();
    for (const [name, color] of Object.entries(EDGE_COLOR)) {
      const names = byColor.get(color) ?? [];
      names.push(name);
      byColor.set(color, names);
    }
    for (const names of byColor.values()) {
      if (names.length === 1) continue;
      assert.deepEqual([...names].sort((left, right) => left.localeCompare(right, 'en')), ['other', 'otherRelationship']);
    }
    const pairs = [
      ['dependsOn', 'dependedOnBy'],
      ['generates', 'generatedBy'],
      ['describes', 'describedBy'],
      ['ancestorOf', 'descendantOf'],
      ['hasStaticLink', 'hasDynamicLink'],
      ['hasInput', 'hasOutput'],
      ['affects', 'doesNotAffect'],
      ['publishedBy', 'republishedBy'],
    ];
    for (const [left, right] of pairs) {
      assert.notEqual(edgeColor(left ?? ''), edgeColor(right ?? ''));
    }
    for (const type of ['hasInput', 'hasStaticLink', 'hasDynamicLink', 'hasPrerequisite', 'hasVariant', 'hasDistributionArtifact', 'generatedFrom']) {
      assert.notEqual(edgeColor(type), DEFAULT_EDGE_COLOR, type);
    }
    assert.equal(edgeColor('notARealRelationship'), DEFAULT_EDGE_COLOR);
  });
});

describe('profile core fields', () => {
  it('surfaces identifying fields from ai, dataset, build, and security assessments', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        {
          type: 'dataset_DatasetPackage',
          name: 'rows',
          spdxId: 'rows',
          dataset_datasetType: 'tabular',
          dataset_datasetSize: 12,
          dataset_confidentialityLevel: 'red',
          summary: 'kept below',
        },
        {
          type: 'build_Build',
          name: 'nightly',
          spdxId: 'build',
          build_buildType: 'https://example.org/build/nightly',
          build_buildId: '42',
          build_parameter: [{ type: 'DictionaryEntry', key: 'BOARD', value: 'qemu' }],
          description: 'kept below',
        },
        {
          type: 'security_Vulnerability',
          name: 'CVE-2026-1',
          spdxId: 'cve',
          security_publishedTime: '2026-12-01T00:00:00Z',
        },
        {
          type: 'security_CvssV3VulnAssessmentRelationship',
          name: 'cvss',
          spdxId: 'assess',
          relationshipType: 'hasAssessmentFor',
          from: 'rows',
          to: ['cve'],
          scope: 'runtime',
          security_score: 7.5,
          security_severity: 'high',
          security_vectorString: 'CVSS:3.1/AV:N',
        },
      ],
    }));
    const graph = graphOf(doc);
    const dataset = popupCard(doc, graph.findIndex((obj) => obj['name'] === 'rows'));
    assert.equal(dataset?.core.find((field) => field.key === 'dataset_datasetType')?.text, 'tabular');
    assert.equal(dataset?.core.find((field) => field.key === 'dataset_datasetSize')?.text, '12');
    assert.equal(dataset?.core.find((field) => field.key === 'dataset_confidentialityLevel')?.text, 'red');
    assert.deepEqual(dataset?.rest.map((field) => field.key), ['summary']);
    const build = popupCard(doc, graph.findIndex((obj) => obj['name'] === 'nightly'));
    assert.equal(build?.core.find((field) => field.key === 'build_buildId')?.text, '42');
    assert.equal(build?.core.find((field) => field.key === 'build_parameter')?.text, 'BOARD: qemu');
    assert.deepEqual(build?.rest.map((field) => field.key), ['description']);
    const assessment = popupCard(doc, graph.findIndex((obj) => obj['name'] === 'cvss'));
    assert.equal(assessment?.core.find((field) => field.key === 'security_score')?.text, '7.5');
    assert.equal(assessment?.core.find((field) => field.key === 'security_severity')?.text, 'high');
    assert.equal(assessment?.core.find((field) => field.key === 'from')?.text, 'rows');
    assert.equal(assessment?.core.find((field) => field.key === 'to')?.text, 'CVE-2026-1');
    assert.equal(dataset?.relations.map((relation) => relation.text).join(', '), 'hasAssessmentFor → 1');
    const pure = cytoscapeElements(doc, { query: '', type: '' }, { canvas: 'graph' });
    const assessmentNode = pure.nodes.find((node) => node.data.label === 'cvss');
    assert.equal(assessmentNode?.data.shape, 'rhomboid');
    assert.equal(assessmentNode?.data.color, FAMILY_COLOR.security);
  });
});

describe('zephyr-shaped document', () => {
  it('classifies the build, colors the Zephyr relationship set, and validates except generatedFrom', () => {
    const doc = parseDocument(fixture('zephyr-shape.spdx.json'));
    const graph = graphOf(doc);
    const human = cytoscapeElements(doc, { query: '', type: '' });
    const shapeOf = new Map(human.nodes.map((node) => [node.data.label, node.data.shape]));
    const colorOf = new Map(human.nodes.map((node) => [node.data.label, node.data.color]));
    assert.equal(shapeOf.get('app build'), 'hexagon');
    assert.equal(colorOf.get('app build'), FAMILY_COLOR.build);
    assert.equal(shapeOf.get('app SBOM'), 'round-rectangle');
    assert.equal(shapeOf.get('src/main.c'), 'rectangle');
    assert.equal(shapeOf.get('Apache-2.0'), 'tag');
    assert.equal(shapeOf.get('zspdx'), 'ellipse');
    const labels = new Set(human.edges.map((edge) => edge.data.label));
    for (const type of [
      'contains',
      'dependsOn',
      'describes',
      'hasConcludedLicense',
      'hasDeclaredLicense',
      'hasDistributionArtifact',
      'hasDynamicLink',
      'hasInput',
      'hasOutput',
      'hasPrerequisite',
      'hasStaticLink',
      'hasVariant',
      'other',
      'usesTool',
      'generatedFrom',
    ]) {
      assert.equal(labels.has(type), true, type);
      assert.notEqual(edgeColor(type), DEFAULT_EDGE_COLOR, type);
    }
    const build = popupCard(doc, graph.findIndex((obj) => obj['name'] === 'app build'));
    assert.equal(build?.core.find((field) => field.key === 'build_buildId')?.text, 'app-1');
    assert.equal(build?.core.find((field) => field.key === 'build_parameter')?.text, 'BOARD: qemu_x86');
    assert.equal(build?.relations.some((relation) => relation.text === 'hasInput → 1'), true);
    const file = popupCard(doc, graph.findIndex((obj) => obj['name'] === 'src/main.c'));
    assert.equal(file?.core.filter((field) => field.key === 'verifiedUsing').length, 3);
    assert.deepEqual(file?.core.filter((field) => field.key === 'externalIdentifier').map((field) => field.text.slice(0, 3)), ['pac', 'cpe']);
    const generated = graph.findIndex((obj) => obj['relationshipType'] === 'generatedFrom');
    const issues = validateDocument(doc);
    const propertyPaths = [...new Set(issues.map((issue) => issue.instancePath).filter((path) => /^\/@graph\/\d+\//.test(path)))];
    assert.deepEqual(propertyPaths, [`/@graph/${generated}/relationshipType`]);
    const elementIndexes = [...new Set(issues.flatMap((issue) => (issue.graphIndex === null ? [] : [issue.graphIndex])))];
    assert.deepEqual(elementIndexes, [generated]);
    const boxed = cytoscapeElements(doc, { query: '', type: '' }, { nesting: 'boxed' });
    const main = boxed.nodes.find((node) => node.data.label === 'src/main.c');
    const app = boxed.nodes.find((node) => node.data.label === 'app');
    assert.equal(main?.data.parent, app?.data.id);
  });
});

describe('large contained file set', () => {
  it('nests files under the build so a large human view can start collapsed', () => {
    const graph: Record<string, unknown>[] = [
      { type: 'build_Build', spdxId: 'build', name: 'firmware', build_buildType: 'https://example.org/build' },
    ];
    for (let index = 0; index < 160; index += 1) {
      graph.push({ type: 'software_File', spdxId: `file-${index}`, name: `src/${index}.c` });
      graph.push({
        type: 'Relationship',
        spdxId: `rel-${index}`,
        relationshipType: 'contains',
        from: 'build',
        to: [`file-${index}`],
      });
    }
    const doc = parseDocument(JSON.stringify({ '@context': 'c', '@graph': graph }));
    const elements = cytoscapeElements(doc, { query: '', type: '' }, { nesting: 'boxed' });
    const files = elements.nodes.filter((node) => node.data.shape === 'rectangle');
    assert.equal(files.length, 160);
    assert.ok(files.every((node) => node.data.parent === 'n0'));
    assert.equal(collapsesOnOpen(elements.nodes.length, files.length), true);
    assert.equal(elements.edges.some((edge) => edge.data.label === 'contains'), false);
  });
});
