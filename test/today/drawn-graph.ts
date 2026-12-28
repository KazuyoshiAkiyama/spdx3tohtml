import { depthOf, type DepthInfo, type Expansion } from '../../src/model/depth.ts';
import { neighborElements } from './neighbor-graph.ts';
import type { SpdxDocument } from '../../src/model/document.ts';
import type { GraphStyle, GraphElements } from '../../src/model/presentation.ts';
import type { Filter } from '../../src/model/query.ts';
import { scopeElements, scopeMembers } from './scope.ts';
import { limitDepth, withDepth } from './depth.ts';
import { graphElements, simplifiedElements } from './presentation.ts';

export interface DrawnGraphInput {
  doc: SpdxDocument;
  scope: number | null;
  graphStyle: GraphStyle;
  filter: Filter;
  center: number | null;
  depth: number | null;
  expansion: Expansion;
}

function inScope(doc: SpdxDocument, scope: number | null, elements: GraphElements): GraphElements {
  return scope === null ? elements : scopeElements(doc, elements, scope);
}

export const scopedElements = (doc: SpdxDocument, scope: number | null, graphStyle: GraphStyle): GraphElements => inScope(doc, scope, graphElements(doc, { query: '', type: '' }, { graphStyle }));

export function depthElements(doc: SpdxDocument, scope: number | null, graphStyle: GraphStyle): GraphElements {
  if (scope === null || graphStyle === 'simplified') return scopedElements(doc, scope, 'simplified');
  return inScope(doc, scope, simplifiedElements(doc, { query: '', type: '' }, scopeMembers(doc, scope)));
}

export const scopeDepth = (doc: SpdxDocument, scope: number | null, graphStyle: GraphStyle): DepthInfo => depthOf(depthElements(doc, scope, graphStyle));

export function elementsToDraw(view: DrawnGraphInput): GraphElements {
  const { doc, scope, graphStyle, filter, center, depth, expansion } = view;
  if (center !== null) return neighborElements(doc, center);
  const filtered = filter.query.trim() !== '' || filter.type !== '';
  const drawn = filtered ? inScope(doc, scope, graphElements(doc, filter, { graphStyle })) : scopedElements(doc, scope, graphStyle);
  if (graphStyle !== 'simplified') return drawn;
  const info = scopeDepth(doc, scope, graphStyle);
  return limitDepth(withDepth(drawn, info), info, depth, expansion).elements;
}
