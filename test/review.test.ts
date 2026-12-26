import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { text } from '../src/app/i18n.ts';
import { relatedFor } from '../src/app/node-actions.ts';
import { run } from '../src/cli/run.ts';
import { startServer } from '../src/cli/serve.ts';
import { escapeEmbeddedSource } from '../src/html/escape.ts';
import { CONTENT_SECURITY_POLICY, GRAPH_SCRIPT, VALIDATOR_SCRIPT } from '../src/html/page.ts';
import { graphOf, parseDocument, withGraph, type SpdxDocument } from '../src/model/document.ts';
import { assignRelationships, createElement, createRelationship } from '../src/model/edit.ts';
import { documentIndex } from '../src/model/index.ts';
import { eachReferrer, relationshipsOf } from '../src/model/links.ts';
import { NEIGHBOR_SIDE_LIMIT, neighborElements, neighborGraph } from '../src/model/neighbor-graph.ts';
import { popupModel, relatedOf, type RelatedKind } from '../src/model/popup.ts';
import { DEFAULT_EDGE_COLOR, edgeColor, graphElements, legendEntries } from '../src/model/presentation.ts';
import { visibleGraph } from '../src/model/query.ts';
import { defaultConfigText, fixture, licenseTexts, noticesJson, repoPath } from './fixture.ts';
import { kernel } from './support/kernel-asset.ts';
import { tempDir } from './support/temp.ts';
import { validateDocument } from './support/validation.ts';

const ALL = { query: '', type: '' };
const NO_ASSERTION = 'https://spdx.org/rdf/3.0.1/terms/ExpandedLicensing/NoAssertionLicense';

function documentOf(graph: unknown[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

describe('related elements', () => {
  it('lists the references as the mirror of the referencing elements, once each, and none for itself, a missing element, or a relationship', () => {
    const doc = parseDocument(JSON.stringify({ '@graph': [
      { type: 'SpdxDocument', spdxId: 'urn:doc', rootElement: ['urn:a'] },
      { type: 'software_Package', spdxId: 'urn:a', name: 'a' },
      { type: 'software_Package', spdxId: 'urn:b', name: 'b' },
      { type: 'Relationship', spdxId: 'urn:r1', relationshipType: 'contains', from: 'urn:a', to: ['urn:b', 'urn:b', 'urn:a', 'urn:gone', 'urn:r1'] },
      { type: 'Relationship', spdxId: 'urn:r2', relationshipType: 'contains', from: 'urn:a', to: ['urn:b'] },
      { type: 'Annotation', spdxId: 'urn:note', subject: 'urn:a' },
    ] }));
    const at = (id: string): number => graphOf(doc).findIndex((obj) => obj['spdxId'] === id);
    const named = (id: string, kind: RelatedKind): string[] => relatedOf(documentIndex(doc), at(id), kind).listed.map((relative) => `${relative.type} ${String(graphOf(doc)[relative.index]?.['spdxId'])}`);
    assert.deepEqual(named('urn:a', 'references'), ['contains urn:b']);
    assert.deepEqual(named('urn:doc', 'references'), ['rootElement urn:a']);
    assert.deepEqual(named('urn:note', 'references'), ['subject urn:a']);
    assert.deepEqual(named('urn:b', 'referencedBy'), ['contains urn:a']);
    assert.deepEqual(named('urn:a', 'referencedBy'), ['rootElement urn:doc', 'subject urn:note']);
  });

  it('counts every referrer and lists the first 50, without one that a relationship of the same type has listed or whose reference lies deeper', () => {
    const notes = Array.from({ length: 60 }, (_, at) => ({ type: 'Annotation', spdxId: `urn:note${at}`, subject: 'urn:a' }));
    const doc = documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'a' },
      ...notes,
      { type: 'Annotation', spdxId: 'urn:deep', extension: { type: 'Annotation', subject: 'urn:a' }, subject: { type: 'Bundle', spdxId: 'urn:inner', rootElement: ['urn:a'] } },
      { type: 'Relationship', spdxId: 'urn:r', relationshipType: 'subject', from: 'urn:note7', to: ['urn:a'] },
    ]);
    const { listed, total } = relatedOf(documentIndex(doc), 0, 'referencedBy');
    assert.equal(total, 60);
    assert.deepEqual(listed.map(({ name }) => name), [7, ...[...notes.keys()].filter((at) => at !== 7)].slice(0, 50).map((at) => `urn:note${at}`));
  });

  it('builds the lists of an element once for a document and again for an edited one', () => {
    const doc = documentOf([
      { type: 'software_Package', spdxId: 'urn:a', name: 'a' },
      { type: 'software_Package', spdxId: 'urn:b', name: 'b' },
      { type: 'Relationship', spdxId: 'urn:r1', relationshipType: 'contains', from: 'urn:a', to: ['urn:b'] },
    ]);
    const first = relatedFor(doc, 0);
    assert.equal(relatedFor(doc, 0).references, first.references);
    assert.equal(relatedFor(doc, 0).referencedBy, first.referencedBy);
    const edited = withGraph(doc, [...graphOf(doc), { type: 'Relationship', spdxId: 'urn:r2', relationshipType: 'dependsOn', from: 'urn:a', to: ['urn:b'] }]);
    assert.deepEqual(relatedFor(edited, 0).references.listed.map((relative) => relative.type), ['contains', 'dependsOn']);
    assert.deepEqual(first.references.listed.map((relative) => relative.type), ['contains']);
  });
});

describe('repeated endpoints', () => {
  const doc = documentOf([
    { type: 'software_Package', spdxId: 'urn:a', name: 'a' },
    { type: 'software_File', spdxId: 'urn:x', name: 'x' },
    { type: 'Relationship', spdxId: 'urn:r', from: 'urn:a', to: ['urn:x', 'urn:x'], relationshipType: 'contains' },
    { type: 'Relationship', spdxId: 'urn:s', from: ['urn:a', 'urn:a'], to: ['urn:x'], relationshipType: 'dependsOn' },
  ]);

  it('yields one edge per relationship, source, and target', () => {
    const view = visibleGraph(doc, ALL);
    assert.deepEqual(view.edges, [
      { index: 2, source: 0, target: 1 },
      { index: 3, source: 0, target: 1 },
    ]);
  });

  it('gives the renderer unique element ids in every view', () => {
    const views = [
      graphElements(doc, ALL, { graphStyle: 'simplified' }),
      graphElements(doc, ALL, { graphStyle: 'full' }),
      neighborElements(doc, 0),
    ];
    for (const elements of views) {
      const ids = [...elements.nodes, ...elements.edges].map((item) => item.data.id);
      assert.equal(new Set(ids).size, ids.length);
    }
  });

  it('writes each target once when a relationship is created', () => {
    const next = createRelationship(doc, { from: 'urn:a', to: ['urn:x', 'urn:x'], relationshipType: 'other' }, () => 'urn:new');
    assert.deepEqual(graphOf(next).at(-1)?.['to'], ['urn:x']);
  });
});

describe('render cost', () => {
  it('relates many elements in one pass and skips objects that are not elements', () => {
    const files = Array.from({ length: 400 }, (_, index) => ({ type: 'software_File', spdxId: `urn:f${index}`, name: `f${index}` }));
    const doc = documentOf([
      { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:agent'], specVersion: '3.0.1' },
      { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
      ...files,
    ]);
    let made = 0;
    const result = assignRelationships(doc, {
      selected: [0, ...files.map((_, index) => index + 2)],
      target: 1,
      relationshipType: 'contains',
      direction: 'in',
    }, () => `urn:rel${made++}`);
    assert.equal(result.created, 400);
    assert.equal(result.skipped, 1);
    const added = graphOf(result.document).slice(-400);
    assert.equal(added.every((obj) => obj['from'] === 'urn:p' && obj['creationInfo'] === '_:info'), true);
    const toInfo = assignRelationships(doc, { selected: [1], target: 0, relationshipType: 'contains', direction: 'out' });
    assert.deepEqual({ created: toInfo.created, skipped: toInfo.skipped }, { created: 0, skipped: 1 });
  });
});

describe('inline objects', () => {
  const info = { type: 'CreationInfo', created: '2026-01-01T00:00:00Z', createdBy: ['urn:agent'], specVersion: '3.0.1' };
  const doc = documentOf([
    { type: 'Person', spdxId: 'urn:agent', name: 'Ann', creationInfo: info },
    { type: 'software_Package', spdxId: 'urn:p', name: 'p', creationInfo: info },
    {
      type: 'Relationship',
      spdxId: 'urn:r',
      creationInfo: info,
      from: 'urn:p',
      to: [{ type: 'software_File', spdxId: 'urn:inline', name: 'inline', creationInfo: info }],
      relationshipType: 'contains',
    },
  ]);

  it('counts them so the page can say they are not drawn', () => {
    assert.equal(documentIndex(doc).inlineObjects, 5);
    assert.equal(documentIndex(documentOf([{ type: 'Person', spdxId: 'urn:a', creationInfo: '_:i' }])).inlineObjects, 0);
  });

  it('reads the id of an inline endpoint and shows the inline CreationInfo in the popup', () => {
    const full = graphElements(doc, ALL, { graphStyle: 'full' });
    assert.equal(full.nodes.some((node) => node.data.external === 'urn:inline'), true);
    const popup = popupModel(doc, 1);
    assert.deepEqual(popup?.creation.map((line) => `${line.key}=${line.text}`), ['created=2026-01-01T00:00:00Z', 'createdBy=Ann']);
  });

  it('copies the inline CreationInfo onto a created element', () => {
    const next = createElement(doc, { type: 'software_File', name: 'new' }, () => 'urn:new');
    const created = graphOf(next).at(-1);
    assert.equal(JSON.stringify(created?.['creationInfo']), JSON.stringify(info));
    assert.deepEqual(validateDocument(next).filter((issue) => issue.graphIndex === 3), []);
  });
});

describe('property references', () => {
  const doc = documentOf([
    { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:agent'], specVersion: '3.0.1' },
    { type: 'Person', spdxId: 'urn:agent', name: 'Ann', creationInfo: '_:info' },
    { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', rootElement: ['urn:p'], element: ['urn:p', 'MIT'] },
    { type: 'software_Package', spdxId: 'urn:p', name: 'MIT', creationInfo: '_:info', suppliedBy: 'urn:agent', summary: 'urn:agent' },
    { type: 'Annotation', spdxId: 'urn:note', creationInfo: '_:info', annotationType: 'review', subject: 'urn:p', statement: 'urn:p' },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'MIT', creationInfo: '_:info', simplelicensing_licenseExpression: 'MIT' },
  ]);

  it('indexes each property reference under the id it names, and no relationship', () => {
    const index = documentIndex(doc);
    const referrers = (id: string): string[] => {
      const found: string[] = [];
      eachReferrer(index, id, (source, key) => found.push(`${source} ${key}`));
      return found;
    };
    assert.deepEqual(referrers('_:info'), ['1 creationInfo', '2 creationInfo', '3 creationInfo', '4 creationInfo', '5 creationInfo']);
    assert.deepEqual(referrers('urn:agent'), ['0 createdBy', '3 suppliedBy']);
    assert.deepEqual(referrers('urn:p'), ['2 rootElement', '2 element', '4 subject']);
    assert.deepEqual(referrers('urn:note'), []);
    assert.deepEqual([...index.byId.keys()].flatMap((id) => relationshipsOf(index, id)), []);
  });

  it('draws rootElement and subject in the simplified graph and every reference in the full graph', () => {
    const simplified = graphElements(doc, ALL, { graphStyle: 'simplified' });
    const simplifiedLinks = simplified.edges.filter((edge) => edge.data.kind === 'property').map((edge) => `${edge.data.source} ${edge.data.label} ${edge.data.target}`).sort();
    assert.deepEqual(simplifiedLinks, ['n2 rootElement n3', 'n4 subject n3']);
    const full = graphElements(doc, ALL, { graphStyle: 'full' });
    const labels = new Set(full.edges.map((edge) => edge.data.label));
    for (const key of ['creationInfo', 'createdBy', 'rootElement', 'element', 'subject', 'suppliedBy']) {
      assert.equal(labels.has(key), true, key);
    }
  });

  it('does not treat free text that equals an id as a reference', () => {
    const detail = neighborGraph(doc, 5);
    assert.deepEqual(detail.edges.map((edge) => `${edge.source}-${edge.label}-${edge.target}`), ['2-element-5', '5-creationInfo-0', '0-createdBy-1'].sort((left, right) => {
      const a = Number(left.split('-')[0]);
      const b = Number(right.split('-')[0]);
      return a - b;
    }));
    const labels = graphElements(doc, ALL, { graphStyle: 'full' }).edges.map((edge) => edge.data.label);
    for (const key of ['summary', 'statement', 'name', 'simplelicensing_licenseExpression']) {
      assert.equal(labels.includes(key), false, key);
    }
  });
});

describe('the neighbor graph of an element with many neighbors', () => {
  it('limits each side and reports how many neighbors are hidden', () => {
    const files = Array.from({ length: 300 }, (_, index) => ({
      type: 'software_File',
      spdxId: `urn:f${index}`,
      name: `f${index}`,
      creationInfo: '_:info',
    }));
    const doc = documentOf([
      { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:agent'], specVersion: '3.0.1' },
      { type: 'Person', spdxId: 'urn:agent', name: 'Ann', creationInfo: '_:info' },
      { type: 'software_Package', spdxId: 'urn:p', name: 'p', creationInfo: '_:info' },
      ...files,
      { type: 'Relationship', spdxId: 'urn:r', creationInfo: '_:info', from: 'urn:p', to: files.map((file) => file.spdxId), relationshipType: 'contains' },
    ]);
    const elements = neighborElements(doc, 0);
    assert.equal(elements.nodes.some((node) => node.data.id === 'more-in' && node.data.label === `+${301 - NEIGHBOR_SIDE_LIMIT}`), true);
    const container = neighborElements(doc, 2);
    assert.equal(container.nodes.some((node) => node.data.id === 'more-out'), true);
    assert.equal(container.nodes.length, NEIGHBOR_SIDE_LIMIT + 2);
    assert.equal(elements.nodes.length, NEIGHBOR_SIDE_LIMIT + 3);
    const known = new Set(elements.nodes.map((node) => node.data.id));
    assert.equal(elements.edges.every((edge) => known.has(edge.data.source) && known.has(edge.data.target)), true);
  });
});

describe('SPDX individuals', () => {
  const doc = documentOf([
    { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
    { type: 'Relationship', spdxId: 'urn:r', from: 'urn:p', to: [NO_ASSERTION], relationshipType: 'hasDeclaredLicense' },
    { type: 'Relationship', spdxId: 'urn:s', from: 'urn:p', to: ['https://spdx.org/rdf/3.0.1/terms/Core/NoneElement'], relationshipType: 'contains' },
    { type: 'Relationship', spdxId: 'urn:t', from: 'urn:p', to: ['urn:elsewhere'], relationshipType: 'dependsOn' },
  ]);

  it('draws NOASSERTION and NONE as labelled nodes in the simplified graph', () => {
    const simplified = graphElements(doc, ALL, { graphStyle: 'simplified' });
    const individuals = simplified.nodes.filter((node) => node.data.external !== undefined);
    assert.deepEqual(individuals.map((node) => node.data.label).sort(), ['NOASSERTION', 'NONE']);
    assert.deepEqual(simplified.edges.map((edge) => edge.data.label).sort(), ['contains', 'hasDeclaredLicense']);
    assert.equal(simplified.edges.every((edge) => edge.data.source === 'n0'), true);
  });

  it('names the individual on the license row of the popup', () => {
    const row = popupModel(doc, 0)?.core.find((line) => line.key === 'hasDeclaredLicense');
    assert.equal(row?.text, 'NOASSERTION');
    assert.equal(row?.title, NO_ASSERTION);
  });
});

describe('the key of a node', () => {
  const NONE = 'https://spdx.org/rdf/3.0.1/terms/Core/NoneElement';
  const doc = documentOf([
    { type: 'software_Package', spdxId: 'urn:a', name: 'a' },
    { type: 'software_Package', spdxId: 'urn:b', name: 'b' },
    { type: 'Relationship', spdxId: 'urn:r1', from: 'urn:a', to: [NO_ASSERTION], relationshipType: 'hasConcludedLicense' },
    { type: 'Relationship', spdxId: 'urn:r2', from: 'urn:a', to: [NO_ASSERTION], relationshipType: 'hasDeclaredLicense' },
    { type: 'Relationship', spdxId: 'urn:r3', from: 'urn:b', to: [NO_ASSERTION, NONE], relationshipType: 'hasDeclaredLicense' },
    { type: 'Relationship', spdxId: 'urn:r4', from: 'urn:a', to: ['urn:outside'], relationshipType: 'dependsOn' },
  ]);

  it('is the id of the element for an element, and the id of the outside element for an outside one', () => {
    const named = new Map(graphElements(doc, ALL, { graphStyle: 'simplified' }).nodes.map((node) => [node.data.label, node.data.key]));
    assert.equal(named.get('a'), 'urn:a');
    assert.equal(named.get('b'), 'urn:b');
    const full = graphElements(doc, ALL, { graphStyle: 'full' }).nodes.find((node) => node.data.external === 'urn:outside');
    assert.equal(full?.data.key, 'urn:outside');
  });

  it('differs for every NOASSERTION and NONE of the simplified graph, which draws one node for each relationship and the element at its other end', () => {
    const individuals = graphElements(doc, ALL, { graphStyle: 'simplified' }).nodes.filter((node) => node.data.external !== undefined);
    assert.equal(individuals.length, 4);
    assert.deepEqual(individuals.map((node) => node.data.label).sort(), ['NOASSERTION', 'NOASSERTION', 'NOASSERTION', 'NONE']);
    assert.equal(new Set(individuals.map((node) => node.data.key)).size, 4);
  });

  it('does not change when an element before it is deleted and the indexes shift', () => {
    const keys = (source: SpdxDocument): string[] => graphElements(source, ALL, { graphStyle: 'simplified' }).nodes.filter((node) => node.data.external !== undefined).map((node) => node.data.key).sort();
    const withFirst = documentOf([{ type: 'Person', spdxId: 'urn:first', name: 'first' }, ...graphOf(doc)]);
    assert.deepEqual(keys(doc), keys(withFirst));
  });

  it('is unique among the nodes of every view', () => {
    const rich = parseDocument(fixture('rich-sample.spdx.json'));
    const views = [
      graphElements(doc, ALL, { graphStyle: 'simplified' }),
      graphElements(doc, ALL, { graphStyle: 'full' }),
      neighborElements(doc, 0),
      graphElements(rich, ALL, { graphStyle: 'simplified' }),
      graphElements(rich, ALL, { graphStyle: 'full' }),
      neighborElements(rich, 2),
    ];
    for (const view of views) {
      const keys = view.nodes.map((node) => node.data.key);
      assert.equal(new Set(keys).size, keys.length);
    }
  });

  it('puts the center in the key of the +N node of a detail view, so another center does not take its place', () => {
    const files = Array.from({ length: 300 }, (_, at) => ({ type: 'software_File', spdxId: `urn:f${at}`, name: `f${at}` }));
    const hub = documentOf([
      { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
      { type: 'software_Package', spdxId: 'urn:q', name: 'q' },
      ...files,
      { type: 'Relationship', spdxId: 'urn:rp', from: 'urn:p', to: files.map((file) => file.spdxId), relationshipType: 'contains' },
      { type: 'Relationship', spdxId: 'urn:rq', from: 'urn:q', to: files.map((file) => file.spdxId), relationshipType: 'contains' },
    ]);
    const more = (center: number): string | undefined => neighborElements(hub, center).nodes.find((node) => node.data.id === 'more-out')?.data.key;
    assert.ok(more(0));
    assert.ok(more(1));
    assert.notEqual(more(0), more(1));
  });
});

describe('edge colors', () => {
  it('treats an inherited property name as an unknown type', () => {
    assert.equal(edgeColor('constructor'), DEFAULT_EDGE_COLOR);
    assert.equal(edgeColor('__proto__'), DEFAULT_EDGE_COLOR);
    assert.deepEqual(legendEntries(['constructor', 'contains']).map((entry) => entry.type), ['contains', 'constructor']);
  });
});

describe('validation messages', () => {
  it('names the unknown key and leaves out the "must match then schema" errors', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc).map((obj, index) => index === 3 ? { ...obj, notInSchema: 1 } : obj);
    const issues = validateDocument(documentOf(graph));
    assert.ok(issues.length > 0);
    assert.equal(issues.every((issue) => issue.graphIndex === 3), true);
    assert.equal(issues.some((issue) => issue.message.includes('notInSchema')), true);
    assert.equal(issues.some((issue) => /must match "(then|else|if)" schema/.test(issue.message)), false);
  });
});

describe('interface text', () => {
  it('inserts a value that holds replacement patterns as plain text', () => {
    assert.equal(text('en', 'emptyFilter', { filter: 'a$&b$$c' }), 'Nothing matches a$&b$$c');
  });
});

describe('embedded source', () => {
  it('escapes comment openers as well as closing tags', () => {
    assert.equal(escapeEmbeddedSource('a</script>b<!--c'), 'a<\\/script>b<\\!--c');
    assert.equal(escapeEmbeddedSource(escapeEmbeddedSource('<!--</')), escapeEmbeddedSource('<!--</'));
  });

  it('forbids base and form targets in the page policy', () => {
    assert.match(CONTENT_SECURITY_POLICY, /base-uri 'none'/);
    assert.match(CONTENT_SECURITY_POLICY, /form-action 'none'/);
  });

  for (const file of ['app.js', GRAPH_SCRIPT.file, VALIDATOR_SCRIPT.file]) {
    it(`embeds ${file} so that it cannot leave its script element and still parses`, async () => {
      const bundle = await readFile(repoPath('dist', file), 'utf8');
      const embedded = escapeEmbeddedSource(bundle);
      assert.equal(embedded.includes('<!--'), false);
      assert.equal(/<\/script/i.test(embedded), false);
      assert.doesNotThrow(() => new Script(embedded));
      assert.equal(/\bset(?:Timeout|Interval)\(\s*["'`]/.test(bundle), false);
    });
  }
});

describe('input files', () => {
  const assets = { css: '', js: '', graph: '', validator: '', notices: noticesJson(), defaultConfig: defaultConfigText(), licenseTexts, kernel };
  const io = (cwd: string): { stdin: never[]; stdout: PassThrough; stderr: PassThrough; cwd: string; stdinIsTTY: boolean } => ({
    stdin: [],
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    cwd,
    stdinIsTTY: false,
  });

  it('reads a document that starts with a byte order mark', async () => {
    const cwd = tempDir('spdx3-bom-');
    await writeFile(join(cwd, 'bom.json'), `﻿${JSON.stringify({ '@context': 'c', '@graph': [] })}`);
    assert.equal(await run(['bom.json'], io(cwd), assets), 0);
    assert.match(await readFile(join(cwd, 'bom.html'), 'utf8'), /<!DOCTYPE html>/);
  });

  it('refuses to write the page over its own input', async () => {
    const cwd = tempDir('spdx3-same-');
    const source = JSON.stringify({ '@context': 'c', '@graph': [] });
    await writeFile(join(cwd, 'sbom.json'), source);
    const streams = io(cwd);
    let message = '';
    streams.stderr.on('data', (chunk: Buffer) => {
      message += chunk.toString();
    });
    assert.equal(await run(['sbom.json', '-o', './sbom.json'], streams, assets), 1);
    assert.match(message, /input file/);
    assert.equal(await readFile(join(cwd, 'sbom.json'), 'utf8'), source);
  });
});

describe('local server', () => {
  it('answers only requests addressed to the loopback host', async () => {
    const server = await startServer('<p>page</p>', 0);
    const port = Number(new URL(server.url).port);
    try {
      assert.equal(await statusFor(port, `127.0.0.1:${port}`), 200);
      assert.equal(await statusFor(port, `localhost:${port}`), 200);
      assert.equal(await statusFor(port, `attacker.example:${port}`), 421);
      assert.equal(await statusFor(port, '127.0.0.1'), 421);
    } finally {
      await server.close();
    }
  });
});

describe('local server binding', () => {
  it('accepts a connection on 127.0.0.1 and refuses one to another loopback address and to ::1', async () => {
    const server = await startServer('<p>page</p>', 0);
    const port = Number(new URL(server.url).port);
    try {
      await reach('127.0.0.1', port);
      await assert.rejects(reach('127.0.0.2', port));
      await assert.rejects(reach('::1', port));
    } finally {
      await server.close();
    }
  });
});

function reach(host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    socket.once('connect', () => {
      socket.destroy();
      resolve();
    });
    socket.once('error', reject);
  });
}

describe('identifiers', () => {
  it('creates an id where crypto.randomUUID is not available', () => {
    const original = Object.getOwnPropertyDescriptor(Crypto.prototype, 'randomUUID');
    assert.ok(original);
    Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true, writable: true });
    try {
      const next = createElement(documentOf([]), { type: 'software_File' });
      const id = graphOf(next)[0]?.['spdxId'];
      assert.equal(typeof id, 'string');
      assert.match(String(id), /^urn:spdx:spdx3tohtml:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      Object.defineProperty(Crypto.prototype, 'randomUUID', original);
    }
  });
});

function statusFor(port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const pending = request({ host: '127.0.0.1', port, path: '/', headers: { Host: host } }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    pending.on('error', reject);
    pending.end();
  });
}
