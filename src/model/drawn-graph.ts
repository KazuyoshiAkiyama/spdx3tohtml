import { depthOf, limitDepth, withDepth, type DepthInfo, type Expansion } from './depth.ts';
import { neighborElements } from './neighbor-graph.ts';
import type { SpdxDocument } from './document.ts';
import { graphElements, simplifiedElements, type GraphStyle, type GraphElements } from './presentation.ts';
import type { Filter } from './query.ts';
import { scopeElements, scopeMembers } from './scope.ts';

export interface DrawnGraphInput {
  doc: SpdxDocument;
  scope: number | null;
  graphStyle: GraphStyle;
  filter: Filter;
  center: number | null;
  depth: number | null;
  expansion: Expansion;
}

let documentCache: { root: SpdxDocument['root']; graphStyle: GraphStyle; elements: GraphElements } | null = null;
let scopedCache: { root: SpdxDocument['root']; scope: number | null; graphStyle: GraphStyle; elements: GraphElements } | null = null;
let depthCache: { root: SpdxDocument['root']; scope: number | null; info: DepthInfo } | null = null;

function inScope(doc: SpdxDocument, scope: number | null, elements: GraphElements): GraphElements {
  return scope === null ? elements : scopeElements(doc, elements, scope);
}

export function documentElements(doc: SpdxDocument, graphStyle: GraphStyle): GraphElements {
  if (documentCache?.root === doc.root && documentCache.graphStyle === graphStyle) return documentCache.elements;
  clearDocumentElements();
  const elements = graphElements(doc, { query: '', type: '' }, { graphStyle });
  documentCache = { root: doc.root, graphStyle, elements };
  return elements;
}

export function clearDocumentElements(): void {
  documentCache = null;
}

function cachedScopedElements(doc: SpdxDocument, scope: number | null, graphStyle: GraphStyle, whole: () => GraphElements): GraphElements {
  if (scopedCache?.root === doc.root && scopedCache.scope === scope && scopedCache.graphStyle === graphStyle) return scopedCache.elements;
  // The elements of the null scope are the whole graph: it must not stay reachable while the next whole graph is built.
  scopedCache = null;
  const elements = inScope(doc, scope, whole());
  scopedCache = { root: doc.root, scope, graphStyle, elements };
  return elements;
}

export function scopedElements(doc: SpdxDocument, scope: number | null, graphStyle: GraphStyle): GraphElements {
  return cachedScopedElements(doc, scope, graphStyle, () => documentElements(doc, graphStyle));
}

export function depthElements(doc: SpdxDocument, scope: number | null, graphStyle: GraphStyle): GraphElements {
  if (scope === null || graphStyle === 'simplified') return scopedElements(doc, scope, 'simplified');
  return cachedScopedElements(doc, scope, 'simplified', () => simplifiedElements(doc, { query: '', type: '' }, scopeMembers(doc, scope)));
}

export function scopeDepth(doc: SpdxDocument, scope: number | null, graphStyle: GraphStyle): DepthInfo {
  if (depthCache?.root === doc.root && depthCache.scope === scope) return depthCache.info;
  const info = depthOf(depthElements(doc, scope, graphStyle));
  depthCache = { root: doc.root, scope, info };
  return info;
}

export function elementsToDraw(view: DrawnGraphInput): GraphElements {
  const { doc, scope, graphStyle, filter, center, depth, expansion } = view;
  if (center !== null) return neighborElements(doc, center);
  const filtered = filter.query.trim() !== '' || filter.type !== '';
  const drawn = filtered ? inScope(doc, scope, graphElements(doc, filter, { graphStyle })) : scopedElements(doc, scope, graphStyle);
  if (graphStyle !== 'simplified') return drawn;
  const info = scopeDepth(doc, scope, graphStyle);
  return limitDepth(withDepth(drawn, info), info, depth, expansion).elements;
}
