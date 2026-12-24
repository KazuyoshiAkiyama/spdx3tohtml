import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { diffRows } from '../src/model/diff-rows.ts';
import { parseDocument } from '../src/model/document.ts';
import { cellText, scopeIndex, tabRows } from '../src/model/tables.ts';
import { GRID_TABS } from '../src/model/tabs.ts';
import { fixture } from './fixture.ts';

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void;
const turn = (): Promise<void> => new Promise((done) => setImmediate(done));

const MANY_ROWS = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'many rows' },
    { type: 'software_File', spdxId: 'urn:f', name: 'f.c' },
    ...Array.from({ length: 1000 }, (_, at) => ({ type: 'Relationship', spdxId: `urn:r${at}`, from: 'urn:f', relationshipType: 'contains', to: Array.from({ length: 1001 }, (__, to) => `urn:t${to}`) })),
  ],
});

const PARTLY_IN_SCOPE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'partly in scope' },
    { type: 'software_Package', spdxId: 'urn:p', name: 'p' },
    ...['f1', 'f2', 'g1'].map((name) => ({ type: 'software_File', spdxId: `urn:${name}`, name })),
    { type: 'Relationship', spdxId: 'urn:r1', from: 'urn:p', relationshipType: 'contains', to: ['urn:f1', 'urn:f2'] },
    { type: 'Relationship', spdxId: 'urn:r2', from: 'urn:g1', relationshipType: 'dependsOn', to: ['urn:x', 'urn:f1', 'urn:g1', 'urn:f2'] },
    { type: 'Relationship', spdxId: 'urn:r3', from: 'urn:g1', relationshipType: 'dependsOn', to: ['urn:g1'] },
  ],
});

describe('the cells of the table rows', () => {
  it('of a relationship with ends outside the scope sit on the rows of their ends', () => {
    const doc = parseDocument(PARTLY_IN_SCOPE);
    const rows = [...tabRows(doc, 'relationships', scopeIndex(doc, 'urn:p'))].reverse();
    const shown = rows.map((row) => `${row.key} ${cellText(row.cells().from)} ${cellText(row.cells().to)}`).reverse();
    assert.deepEqual(shown, ['5:0:0 p f1', '5:0:1 p f2', '6:0:1 g1 f1', '6:0:3 g1 f2']);
  });

  it('of a tab are let go once the tabs read after it hold more than 1,000,000 rows', async () => {
    const doc = parseDocument(MANY_ROWS);
    const [file] = tabRows(doc, 'files', null);
    assert.ok(file);
    const shown = JSON.stringify(file.cells());
    const held = new WeakRef(file.cells());
    await turn();
    const relationships = tabRows(doc, 'relationships', null);
    assert.equal(relationships.length, 1_001_000);
    assert.ok(relationships[0]?.cells());
    collect();
    assert.equal(held.deref(), undefined);
    assert.equal(JSON.stringify(file.cells()), shown);
  });

  it('of a document that was replaced are let go', async () => {
    const read = (): WeakRef<object> => {
      const [file] = tabRows(parseDocument(fixture('rich-sample.spdx.json')), 'files', null);
      assert.ok(file);
      return new WeakRef(file.cells());
    };
    const held = read();
    await turn();
    collect();
    assert.equal(held.deref(), undefined);
  });

  it('of a diff tab are let go once the tabs read after it hold more than 1,000,000 rows', async () => {
    const text = fixture('rich-sample.spdx.json');
    const base = { name: 'base', doc: parseDocument(text) };
    const doc = parseDocument(text);
    const [file] = diffRows(base, doc, 'files', null, [], []);
    assert.ok(file?.change);
    const shown = JSON.stringify(file.cells());
    const held = new WeakRef(file.cells());
    await turn();
    assert.ok(tabRows(parseDocument(MANY_ROWS), 'relationships', null)[0]?.cells());
    collect();
    assert.equal(held.deref(), undefined);
    assert.equal(JSON.stringify(file.cells()), shown);
  });

  it('of every tab stay when the document has fewer rows', () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const [file] = tabRows(doc, 'files', null);
    assert.ok(file);
    const cells = file.cells();
    for (const tab of GRID_TABS) for (const row of tabRows(doc, tab, null)) assert.ok(row.cells());
    assert.equal(file.cells(), cells);
  });
});
