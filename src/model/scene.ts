import { depthOf, limitDepth, withDepth, type DepthInfo, type Expansion } from './depth.ts';
import { detailElements } from './detail-graph.ts';
import type { SpdxDocument } from './document.ts';
import { graphElements, humanElements, type CanvasKind, type GraphElements } from './presentation.ts';
import type { Filter } from './query.ts';
import { scopeElements, scopeMembers } from './scope.ts';

export interface SceneView {
  doc: SpdxDocument;
  scope: number | null;
  canvas: CanvasKind;
  filter: Filter;
  center: number | null;
  depth: number | null;
  expansion: Expansion;
}

let documentCache: { root: SpdxDocument['root']; canvas: CanvasKind; elements: GraphElements } | null = null;
let scopedCache: { root: SpdxDocument['root']; scope: number | null; canvas: CanvasKind; elements: GraphElements } | null = null;
let depthCache: { root: SpdxDocument['root']; scope: number | null; info: DepthInfo } | null = null;

function inScope(doc: SpdxDocument, scope: number | null, elements: GraphElements): GraphElements {
  return scope === null ? elements : scopeElements(doc, elements, scope);
}

export function documentElements(doc: SpdxDocument, canvas: CanvasKind): GraphElements {
  if (documentCache?.root === doc.root && documentCache.canvas === canvas) return documentCache.elements;
  letGoDocumentElements();
  const elements = graphElements(doc, { query: '', type: '' }, { canvas });
  documentCache = { root: doc.root, canvas, elements };
  return elements;
}

export function letGoDocumentElements(): void {
  documentCache = null;
}

function cut(doc: SpdxDocument, scope: number | null, canvas: CanvasKind, whole: () => GraphElements): GraphElements {
  if (scopedCache?.root === doc.root && scopedCache.scope === scope && scopedCache.canvas === canvas) return scopedCache.elements;
  // The cut of the root scope is a whole graph: it must not stay reachable while the next whole graph is built.
  scopedCache = null;
  const elements = inScope(doc, scope, whole());
  scopedCache = { root: doc.root, scope, canvas, elements };
  return elements;
}

export function scopedElements(doc: SpdxDocument, scope: number | null, canvas: CanvasKind): GraphElements {
  return cut(doc, scope, canvas, () => documentElements(doc, canvas));
}

export function depthElements(doc: SpdxDocument, scope: number | null): GraphElements {
  const graphCanvasHoldsItsWhole = documentCache?.root === doc.root && documentCache.canvas === 'graph';
  if (scope === null || !graphCanvasHoldsItsWhole) return scopedElements(doc, scope, 'human');
  return cut(doc, scope, 'human', () => humanElements(doc, { query: '', type: '' }, scopeMembers(doc, scope)));
}

export function scopeDepth(doc: SpdxDocument, scope: number | null): DepthInfo {
  if (depthCache?.root === doc.root && depthCache.scope === scope) return depthCache.info;
  const info = depthOf(depthElements(doc, scope));
  depthCache = { root: doc.root, scope, info };
  return info;
}

export function sceneElements(view: SceneView): GraphElements {
  const { doc, scope, canvas, filter, center, depth, expansion } = view;
  if (center !== null) return detailElements(doc, center);
  const filtered = filter.query.trim() !== '' || filter.type !== '';
  const drawn = filtered ? inScope(doc, scope, graphElements(doc, filter, { canvas })) : scopedElements(doc, scope, canvas);
  if (canvas !== 'human') return drawn;
  const info = scopeDepth(doc, scope);
  return limitDepth(withDepth(drawn, info), info, depth, expansion).elements;
}
