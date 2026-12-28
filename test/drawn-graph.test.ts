import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { depthOf } from '../src/model/depth.ts';
import { parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { setProperty } from '../src/model/edit.ts';
import type { GraphStyle } from '../src/model/presentation.ts';
import { scopeDepth, scopedElements } from './today/drawn-graph.ts';
import { scopeElements } from './today/scope.ts';
import { fixture } from './fixture.ts';
import { NESTED } from './support/table-page.ts';
import { graphElements } from './today/presentation.ts';
import { positionsIn, tableIndexOf } from './today/table-index.ts';

function fromScratch(doc: SpdxDocument, scope: number, graphStyle: GraphStyle) {
  const fresh = parseDocument(JSON.stringify(doc.root));
  return scopeElements(fresh, graphElements(fresh, { query: '', type: '' }, { graphStyle }), scope);
}

describe('drawn graph', () => {
  it('limits each scope and its depth as a build from scratch does, across moves to elements, both graph styles in turn, an edit and its undo', () => {
    for (const source of [fixture('yocto-like-sample.spdx.json'), NESTED]) {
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
});
