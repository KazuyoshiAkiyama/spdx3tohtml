import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { parseDocument } from '../src/model/document.ts';
import { tabRows } from '../src/model/tables.ts';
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

describe('the cells of the table rows', () => {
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

  it('of every tab stay when the document has fewer rows', () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const [file] = tabRows(doc, 'files', null);
    assert.ok(file);
    const cells = file.cells();
    for (const tab of GRID_TABS) for (const row of tabRows(doc, tab, null)) assert.ok(row.cells());
    assert.equal(file.cells(), cells);
  });
});
