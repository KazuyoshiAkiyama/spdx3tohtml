import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { depthOf } from '../src/model/depth.ts';
import { parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { setProperty } from '../src/model/edit.ts';
import { graphElements, type CanvasKind } from '../src/model/presentation.ts';
import { scopeDepth, scopedElements } from '../src/model/scene.ts';
import { scopeElements } from '../src/model/scope.ts';
import { tableFacts } from '../src/model/tables.ts';
import { fixture } from './fixture.ts';

const CANVASES: readonly CanvasKind[] = ['human', 'graph'];

function fromScratch(doc: SpdxDocument, scope: number, canvas: CanvasKind) {
  const fresh = parseDocument(JSON.stringify(doc.root));
  return scopeElements(fresh, graphElements(fresh, { query: '', type: '' }, { canvas }), scope);
}

describe('scene', () => {
  it('cuts each scope from the whole document as a build from scratch does, across jumps, an edit and its undo', () => {
    const doc = parseDocument(fixture('rich-sample.spdx.json'));
    const packages = tableFacts(doc).tabOf.flatMap((tab, at) => (tab === 'packages' ? [at] : []));
    const [a, b] = packages;
    assert.ok(a !== undefined && b !== undefined);
    const scopes: readonly number[] = [a, b, a];
    const edited = setProperty(doc, a, 'name', 'renamed');
    for (const current of [doc, edited, doc]) {
      for (const canvas of CANVASES) {
        for (const scope of scopes) {
          const elements = scopedElements(current, scope, canvas);
          assert.ok(elements.nodes.length > 0);
          assert.deepEqual(elements, fromScratch(current, scope, canvas));
          if (canvas === 'human') assert.deepEqual(scopeDepth(current, scope), depthOf(fromScratch(current, scope, 'human')));
        }
      }
    }
    assert.ok(scopedElements(edited, a, 'human').nodes.some((node) => node.data.label === 'renamed'));
    assert.ok(!scopedElements(doc, a, 'human').nodes.some((node) => node.data.label === 'renamed'));
  });
});
