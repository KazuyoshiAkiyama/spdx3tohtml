import { elementId, endpoints, graphOf, isRelationship, type SpdxDocument } from './document.ts';
import type { JsonObject } from './json.ts';
import { visibleGraph, type Filter } from './query.ts';

export type TypeFamily = 'software' | 'security' | 'license' | 'agent' | 'document' | 'other';

export const FAMILY_COLOR: Record<TypeFamily, string> = {
  software: '#2f6f4e',
  security: '#8f2d2d',
  license: '#8a6a12',
  agent: '#1f4b99',
  document: '#5c3d8f',
  other: '#4d5560',
};

export interface CyNodeData {
  id: string;
  label: string;
  color: string;
  index: number;
}

export interface CyEdgeData {
  id: string;
  source: string;
  target: string;
  label: string;
  index: number;
}

export interface GraphElements {
  nodes: { data: CyNodeData }[];
  edges: { data: CyEdgeData }[];
}

export function typeFamily(type: string): TypeFamily {
  if (type.startsWith('software_')) return 'software';
  if (type.startsWith('security_')) return 'security';
  if (type.startsWith('simplelicensing_') || type.startsWith('expandedlicensing_') || /license/i.test(type)) {
    return 'license';
  }
  if (type === 'Person' || type === 'Organization' || type === 'Tool' || type.endsWith('Agent')) return 'agent';
  if (type === 'SpdxDocument' || type.includes('Document')) return 'document';
  return 'other';
}

export function cytoscapeElements(doc: SpdxDocument, filter: Filter): GraphElements {
  const graph = graphOf(doc);
  const view = visibleGraph(doc, filter);
  const nodes = view.nodes.flatMap((index) => {
    const obj = graph[index];
    if (!obj) return [];
    const type = primaryType(obj);
    return [{
      data: {
        id: `n${index}`,
        label: nodeLabel(obj),
        color: FAMILY_COLOR[typeFamily(type)],
        index,
      },
    }];
  });
  const edges = view.edges.flatMap((edge) => {
    const obj = graph[edge.index];
    if (!obj) return [];
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    return [{
      data: {
        id: `e${edge.index}-${edge.source}-${edge.target}`,
        source: `n${edge.source}`,
        target: `n${edge.target}`,
        label,
        index: edge.index,
      },
    }];
  });
  return { nodes, edges };
}

export function deleteMessage(doc: SpdxDocument, index: number): string {
  const obj = graphOf(doc)[index];
  const id = obj ? elementId(obj) : undefined;
  let refs = 0;
  if (id) {
    for (const item of graphOf(doc)) {
      if (!isRelationship(item) || item === obj) continue;
      const ends = endpoints(item);
      if (ends.from.includes(id) || ends.to.includes(id)) refs += 1;
    }
  }
  if (refs > 0) {
    return `このオブジェクトを削除します。参照している Relationship が ${refs} 件残ります。`;
  }
  return 'このオブジェクトを削除します。';
}

export function nodeLabel(obj: JsonObject): string {
  if (typeof obj['name'] === 'string' && obj['name'] !== '') return obj['name'];
  return elementId(obj) ?? primaryType(obj);
}

function primaryType(obj: JsonObject): string {
  const type = obj['type'];
  if (typeof type === 'string') return type;
  if (Array.isArray(type)) {
    const first = type.find((item): item is string => typeof item === 'string');
    if (first) return first;
  }
  return '';
}
