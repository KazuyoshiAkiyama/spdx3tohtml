import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { depthOf } from '../src/model/depth.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { setProperty } from '../src/model/edit.ts';
import { graphElements, type GraphStyle } from '../src/model/presentation.ts';
import { documentElements, clearDocumentElements, scopeDepth, scopedElements } from '../src/model/drawn-graph.ts';
import { scopeElements } from '../src/model/scope.ts';
import { beforeCellsBuild } from '../src/model/table-cells.ts';
import { positionsIn, tableIndexOf } from '../src/model/table-index.ts';
import { tabRows } from '../src/model/tables.ts';
import { fixture } from './fixture.ts';
import { NESTED } from './support/table-page.ts';

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void;
const turn = (): Promise<void> => new Promise((done) => setImmediate(done));

beforeCellsBuild(clearDocumentElements);

function fromScratch(doc: SpdxDocument, scope: number, graphStyle: GraphStyle) {
  const fresh = parseDocument(JSON.stringify(doc.root));
  return scopeElements(fresh, graphElements(fresh, { query: '', type: '' }, { graphStyle }), scope);
}

describe('drawn graph', () => {
  it('limits each scope and its depth as a build from scratch does, across moves to elements, both graph styles in turn, an edit and its undo', () => {
    for (const source of [fixture('rich-sample.spdx.json'), NESTED]) {
      const doc = parseDocument(source);
      const packages = positionsIn(tableIndexOf(doc), 'packages');
      const [a, b] = packages;
      assert.ok(a !== undefined && b !== undefined);
      const edited = setProperty(doc, a, 'name', 'renamed');
      const depthAskedBeforeTheSimplifiedGraphDraws = [b, a, b];
      const passes: readonly [GraphStyle, readonly number[]][] = [['simplified', [a, b, a]], ['full', [a, b, a]], ['simplified', depthAskedBeforeTheSimplifiedGraphDraws]];
      for (const current of [doc, edited, doc]) {
        for (const [graphStyle, scopes] of passes) {
          for (const scope of scopes) {
            assert.deepEqual(scopeDepth(current, scope, graphStyle), depthOf(fromScratch(current, scope, 'simplified')));
            const elements = scopedElements(current, scope, graphStyle);
            assert.ok(elements.nodes.length > 0);
            assert.deepEqual(elements, fromScratch(current, scope, graphStyle));
          }
        }
      }
      assert.ok(scopedElements(edited, a, 'simplified').nodes.some((node) => node.data.label === 'renamed'));
      assert.ok(!scopedElements(doc, a, 'simplified').nodes.some((node) => node.data.label === 'renamed'));
    }
  });

  it('reads the depth of a scope in the full graph and keeps the whole-document graph that the page draws', () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const [a] = positionsIn(tableIndexOf(doc), 'packages');
    assert.ok(a !== undefined);
    const drawn = documentElements(doc, 'full');
    assert.deepEqual(scopeDepth(doc, a, 'full'), depthOf(fromScratch(doc, a, 'simplified')));
    assert.equal(documentElements(doc, 'full'), drawn);
  });

  it('builds the whole graph of the other style without a scope when the first one can already be collected', async () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const [a] = positionsIn(tableIndexOf(doc), 'packages');
    const element = a === undefined ? undefined : graphOf(doc)[a];
    assert.ok(element);
    const simplified = new WeakRef(scopedElements(doc, null, 'simplified'));
    await turn();
    const name = element['name'];
    let reachableInTheBuild: boolean | undefined;
    Object.defineProperty(element, 'name', {
      enumerable: true,
      get() {
        collect();
        reachableInTheBuild ??= simplified.deref() !== undefined;
        return name;
      },
    });
    scopedElements(doc, null, 'full');
    assert.equal(reachableInTheBuild, false);
  });

  it('keeps the whole-document graph of one style until a table builds its cells, then builds it again as from scratch', async () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const [a, b] = positionsIn(tableIndexOf(doc), 'packages');
    assert.ok(a !== undefined && b !== undefined);
    const simplified = new WeakRef(documentElements(doc, 'simplified'));
    scopedElements(doc, a, 'simplified');
    scopedElements(doc, b, 'simplified');
    assert.equal(documentElements(doc, 'simplified'), simplified.deref());
    const graph = new WeakRef(documentElements(doc, 'full'));
    await turn();
    collect();
    assert.equal(simplified.deref(), undefined);
    assert.ok(graph.deref());
    const [file] = tabRows(doc, 'files', null);
    assert.ok(file?.cells());
    await turn();
    collect();
    assert.equal(graph.deref(), undefined);
    assert.deepEqual(scopedElements(doc, a, 'full'), fromScratch(doc, a, 'full'));
  });
});
