import { depthOf, limitDepth, withDepth, type DepthInfo, type Expansion } from './depth.ts';
import { detailElements } from './detail-graph.ts';
import type { SpdxDocument } from './document.ts';
import { graphElements, type CanvasKind, type GraphElements } from './presentation.ts';
import type { Filter } from './query.ts';
import { scopeElements } from './scope.ts';

export interface DrawnView {
  doc: SpdxDocument;
  scope: number | null;
  canvas: CanvasKind;
  filter: Filter;
  center: number | null;
  depth: number | null;
  expansion: Expansion;
}

let shownDocument: { root: SpdxDocument['root']; byCanvas: Map<CanvasKind, GraphElements> } | null = null;
let scopedCache: { root: SpdxDocument['root']; scope: number | null; canvas: CanvasKind; elements: GraphElements } | null = null;
let depthCache: { root: SpdxDocument['root']; scope: number | null; info: DepthInfo } | null = null;

function inScope(doc: SpdxDocument, scope: number | null, elements: GraphElements): GraphElements {
  return scope === null ? elements : scopeElements(doc, elements, scope);
}

export function documentElements(doc: SpdxDocument, canvas: CanvasKind): GraphElements {
  if (shownDocument?.root !== doc.root) shownDocument = { root: doc.root, byCanvas: new Map<CanvasKind, GraphElements>() };
  const elements = shownDocument.byCanvas.get(canvas) ?? graphElements(doc, { query: '', type: '' }, { canvas });
  shownDocument.byCanvas.set(canvas, elements);
  return elements;
}

export function scopedElements(doc: SpdxDocument, scope: number | null, canvas: CanvasKind): GraphElements {
  if (scopedCache?.root === doc.root && scopedCache.scope === scope && scopedCache.canvas === canvas) return scopedCache.elements;
  const elements = inScope(doc, scope, documentElements(doc, canvas));
  scopedCache = { root: doc.root, scope, canvas, elements };
  return elements;
}

export function scopeDepth(doc: SpdxDocument, scope: number | null): DepthInfo {
  if (depthCache?.root === doc.root && depthCache.scope === scope) return depthCache.info;
  const info = depthOf(scopedElements(doc, scope, 'human'));
  depthCache = { root: doc.root, scope, info };
  return info;
}

export function drawnElements(view: DrawnView): GraphElements {
  const { doc, scope, canvas, filter } = view;
  if (view.center !== null) return detailElements(doc, view.center);
  const filtered = filter.query.trim() !== '' || filter.type !== '';
  const drawn = filtered ? inScope(doc, scope, graphElements(doc, filter, { canvas })) : scopedElements(doc, scope, canvas);
  if (canvas !== 'human') return drawn;
  const info = scopeDepth(doc, scope);
  return limitDepth(withDepth(drawn, info), info, view.depth, view.expansion).elements;
}
