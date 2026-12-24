import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { depthOf } from '../src/model/depth.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { setProperty } from '../src/model/edit.ts';
import { graphElements, type CanvasKind } from '../src/model/presentation.ts';
import { documentElements, letGoDocumentElements, scopeDepth, scopedElements } from '../src/model/scene.ts';
import { scopeElements } from '../src/model/scope.ts';
import { beforeCellsBuild } from '../src/model/table-cells.ts';
import { tableFacts, tabRows } from '../src/model/tables.ts';
import { fixture } from './fixture.ts';
import { NESTED } from './support/table-page.ts';

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void;
const turn = (): Promise<void> => new Promise((done) => setImmediate(done));

beforeCellsBuild(letGoDocumentElements);

function fromScratch(doc: SpdxDocument, scope: number, canvas: CanvasKind) {
  const fresh = parseDocument(JSON.stringify(doc.root));
  return scopeElements(fresh, graphElements(fresh, { query: '', type: '' }, { canvas }), scope);
}

describe('scene', () => {
  it('cuts each scope and its depth as a build from scratch does, across jumps, both canvases in turn, an edit and its undo', () => {
    for (const source of [fixture('rich-sample.spdx.json'), NESTED]) {
      const doc = parseDocument(source);
      const packages = tableFacts(doc).tabOf.flatMap((tab, at) => (tab === 'packages' ? [at] : []));
      const [a, b] = packages;
      assert.ok(a !== undefined && b !== undefined);
      const edited = setProperty(doc, a, 'name', 'renamed');
      const depthAskedBeforeTheHumanCanvasDraws = [b, a, b];
      const passes: readonly [CanvasKind, readonly number[]][] = [['human', [a, b, a]], ['graph', [a, b, a]], ['human', depthAskedBeforeTheHumanCanvasDraws]];
      for (const current of [doc, edited, doc]) {
        for (const [canvas, scopes] of passes) {
          for (const scope of scopes) {
            if (canvas === 'human') assert.deepEqual(scopeDepth(current, scope), depthOf(fromScratch(current, scope, 'human')));
            const elements = scopedElements(current, scope, canvas);
            assert.ok(elements.nodes.length > 0);
            assert.deepEqual(elements, fromScratch(current, scope, canvas));
          }
        }
      }
      assert.ok(scopedElements(edited, a, 'human').nodes.some((node) => node.data.label === 'renamed'));
      assert.ok(!scopedElements(doc, a, 'human').nodes.some((node) => node.data.label === 'renamed'));
    }
  });

  it('reads the depth of a scope on the graph canvas and keeps the whole-document graph that the canvas draws', () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const [a] = tableFacts(doc).tabOf.flatMap((tab, at) => (tab === 'packages' ? [at] : []));
    assert.ok(a !== undefined);
    const drawn = documentElements(doc, 'graph');
    assert.deepEqual(scopeDepth(doc, a), depthOf(fromScratch(doc, a, 'human')));
    assert.equal(documentElements(doc, 'graph'), drawn);
  });

  it('builds the whole graph of the other canvas at the root scope when the first one can already be collected', async () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const [a] = tableFacts(doc).tabOf.flatMap((tab, at) => (tab === 'packages' ? [at] : []));
    const element = a === undefined ? undefined : graphOf(doc)[a];
    assert.ok(element);
    const human = new WeakRef(scopedElements(doc, null, 'human'));
    await turn();
    const name = element['name'];
    let heldInTheBuild: boolean | undefined;
    Object.defineProperty(element, 'name', {
      enumerable: true,
      get() {
        collect();
        heldInTheBuild ??= human.deref() !== undefined;
        return name;
      },
    });
    scopedElements(doc, null, 'graph');
    assert.equal(heldInTheBuild, false);
  });

  it('keeps the whole-document graph of one canvas until a table builds its cells, then builds it again as from scratch', async () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const [a, b] = tableFacts(doc).tabOf.flatMap((tab, at) => (tab === 'packages' ? [at] : []));
    assert.ok(a !== undefined && b !== undefined);
    const human = new WeakRef(documentElements(doc, 'human'));
    scopedElements(doc, a, 'human');
    scopedElements(doc, b, 'human');
    assert.equal(documentElements(doc, 'human'), human.deref());
    const graph = new WeakRef(documentElements(doc, 'graph'));
    await turn();
    collect();
    assert.equal(human.deref(), undefined);
    assert.ok(graph.deref());
    const [file] = tabRows(doc, 'files', null);
    assert.ok(file?.cells());
    await turn();
    collect();
    assert.equal(graph.deref(), undefined);
    assert.deepEqual(scopedElements(doc, a, 'graph'), fromScratch(doc, a, 'graph'));
  });
});
