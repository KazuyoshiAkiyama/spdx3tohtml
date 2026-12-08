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

export type EdgeKind = 'structure' | 'provenance';

export interface CyNodeData {
  id: string;
  label: string;
  color: string;
  index: number;
  degree: number;
  parent?: string;
}

export interface CyEdgeData {
  id: string;
  source: string;
  target: string;
  label: string;
  index: number;
  kind: EdgeKind;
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

const PROVENANCE_RELATIONSHIPS = new Set([
  'amendedBy',
  'ancestorOf',
  'copiedTo',
  'coordinatedBy',
  'delegatedTo',
  'descendantOf',
  'exploitCreatedBy',
  'fixedBy',
  'fixedIn',
  'foundBy',
  'generatedBy',
  'generatedFrom',
  'generates',
  'invokedBy',
  'modifiedBy',
  'packagedBy',
  'patchedBy',
  'publishedBy',
  'reportedBy',
  'republishedBy',
  'usesTool',
]);

export function edgeKind(relationshipType: string): EdgeKind {
  if (PROVENANCE_RELATIONSHIPS.has(relationshipType)) return 'provenance';
  return 'structure';
}

export function cytoscapeElements(doc: SpdxDocument, filter: Filter): GraphElements {
  const graph = graphOf(doc);
  const view = visibleGraph(doc, filter);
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
        kind: edgeKind(label),
      },
    }];
  });
  const degree = degreeByNode(view.nodes, edges);
  const parentOf = parentByContains(edges);
  const nodes = view.nodes.flatMap((index) => {
    const obj = graph[index];
    if (!obj) return [];
    const id = `n${index}`;
    const type = primaryType(obj);
    const data: CyNodeData = {
      id,
      label: nodeLabel(obj),
      color: FAMILY_COLOR[typeFamily(type)],
      index,
      degree: degree.get(id) ?? 0,
    };
    const parent = parentOf.get(id);
    if (parent !== undefined) data.parent = parent;
    return [{ data }];
  });
  return { nodes: parentsFirst(nodes), edges };
}

export function relationshipReferences(doc: SpdxDocument, index: number): number {
  const obj = graphOf(doc)[index];
  const id = obj ? elementId(obj) : undefined;
  if (!id) return 0;
  let refs = 0;
  for (const item of graphOf(doc)) {
    if (!isRelationship(item) || item === obj) continue;
    const ends = endpoints(item);
    if (ends.from.includes(id) || ends.to.includes(id)) refs += 1;
  }
  return refs;
}

export function nodeLabel(obj: JsonObject): string {
  if (typeof obj['name'] === 'string' && obj['name'] !== '') return obj['name'];
  return elementId(obj) ?? primaryType(obj);
}

function degreeByNode(indexes: number[], edges: GraphElements['edges']): Map<string, number> {
  const degree = new Map<string, number>(indexes.map((index) => [`n${index}`, 0]));
  for (const edge of edges) {
    addDegree(degree, edge.data.source);
    addDegree(degree, edge.data.target);
  }
  return degree;
}

function addDegree(degree: Map<string, number>, id: string): void {
  const current = degree.get(id);
  if (current === undefined) return;
  degree.set(id, current + 1);
}

function parentByContains(edges: GraphElements['edges']): Map<string, string> {
  const parentOf = new Map<string, string>();
  for (const edge of edges) {
    if (edge.data.label !== 'contains') continue;
    const parent = edge.data.source;
    const child = edge.data.target;
    if (parent === child || parentOf.has(child)) continue;
    if (containsCycle(child, parent, parentOf)) continue;
    parentOf.set(child, parent);
  }
  return parentOf;
}

function containsCycle(child: string, parent: string, parentOf: Map<string, string>): boolean {
  let cursor: string | undefined = parent;
  const seen = new Set<string>();
  while (cursor !== undefined) {
    if (cursor === child || seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = parentOf.get(cursor);
  }
  return false;
}

function parentsFirst(nodes: GraphElements['nodes']): GraphElements['nodes'] {
  const byId = new Map(nodes.map((node) => [node.data.id, node]));
  const ordered: GraphElements['nodes'] = [];
  const seen = new Set<string>();
  const visit = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    const node = byId.get(id);
    if (!node) return;
    if (node.data.parent !== undefined) visit(node.data.parent);
    ordered.push(node);
  };
  for (const node of nodes) visit(node.data.id);
  return ordered;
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
