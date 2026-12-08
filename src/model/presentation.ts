import { elementId, endpoints, graphOf, isRelationship, type SpdxDocument } from './document.ts';
import { isJsonObject, type Json, type JsonObject } from './json.ts';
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

export type GraphMode = 'flat' | 'boxed';

export type DetailSide = 'in' | 'center' | 'out';

export interface CyNodeData {
  id: string;
  label: string;
  color: string;
  index: number;
  degree: number;
  order: number;
  parent?: string;
  side?: DetailSide;
}

export interface CyEdgeData {
  id: string;
  source: string;
  target: string;
  label: string;
  index?: number;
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
  'creationInfo',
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

export function cytoscapeElements(doc: SpdxDocument, filter: Filter, mode: GraphMode = 'flat'): GraphElements {
  const graph = graphOf(doc);
  const view = visibleGraph(doc, filter);
  const relationshipEdges = view.edges.flatMap((edge) => {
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
  const attached = withCreationInfo(graph, view.nodes, relationshipEdges);
  const degree = degreeByNode(attached.indexes, attached.edges);
  const parentOf = mode === 'boxed' ? parentByContains(attached.edges) : new Map<string, string>();
  const nodes = attached.indexes.flatMap((index) => {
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
      order: nodeOrder(obj, index),
    };
    const parent = parentOf.get(id);
    if (parent !== undefined) data.parent = parent;
    return [{ data }];
  });
  return { nodes: parentsFirst(nodes), edges: attached.edges };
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

function withCreationInfo(
  graph: JsonObject[],
  indexes: number[],
  edges: GraphElements['edges'],
): { indexes: number[]; edges: GraphElements['edges'] } {
  const idToIndexes = new Map<string, number[]>();
  graph.forEach((obj, index) => {
    if (isRelationship(obj)) return;
    const id = elementId(obj);
    if (!id) return;
    const list = idToIndexes.get(id);
    if (list) list.push(index);
    else idToIndexes.set(id, [index]);
  });

  const nodeIndexes = [...indexes];
  const seenNodes = new Set(nodeIndexes);
  const nextEdges = [...edges];
  const seenEdges = new Set(nextEdges.map((edge) => `${edge.data.source}\0${edge.data.target}\0${edge.data.label}`));

  for (let cursor = 0; cursor < nodeIndexes.length; cursor += 1) {
    const index = nodeIndexes[cursor];
    if (index === undefined) continue;
    const obj = graph[index];
    if (!obj) continue;
    for (const id of stringIds(obj['creationInfo'])) {
      for (const target of idToIndexes.get(id) ?? []) {
        if (target === index) continue;
        if (!seenNodes.has(target)) {
          seenNodes.add(target);
          nodeIndexes.push(target);
        }
        const sourceId = `n${index}`;
        const targetId = `n${target}`;
        const key = `${sourceId}\0${targetId}\0creationInfo`;
        if (seenEdges.has(key)) continue;
        seenEdges.add(key);
        nextEdges.push({
          data: {
            id: `p-creationInfo-${sourceId}-${targetId}`,
            source: sourceId,
            target: targetId,
            label: 'creationInfo',
            kind: edgeKind('creationInfo'),
          },
        });
      }
    }
  }
  return { indexes: nodeIndexes, edges: nextEdges };
}

function nodeOrder(obj: JsonObject, index: number): number {
  return isSpdxDocument(obj) ? 0 : index + 1;
}

function isSpdxDocument(obj: JsonObject): boolean {
  const type = obj['type'];
  if (type === 'SpdxDocument') return true;
  if (!Array.isArray(type)) return false;
  return type.some((item) => item === 'SpdxDocument');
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

export interface PopupField {
  key: string;
  text: string;
}

const POPUP_LEADING = ['name', 'type', 'spdxId'] as const;

export function popupFields(obj: JsonObject): PopupField[] {
  const present = Object.keys(obj).filter((key) => obj[key] !== undefined);
  const leading: string[] = [];
  for (const key of POPUP_LEADING) {
    if (present.includes(key)) leading.push(key);
  }
  const rest = present.filter((key) => !leading.includes(key));
  const fields: PopupField[] = [];
  for (const key of [...leading, ...rest]) {
    const value = obj[key];
    if (value === undefined) continue;
    fields.push({ key, text: formatPopupValue(value) });
  }
  return fields;
}

function formatPopupValue(value: Json): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return String(value);
  return JSON.stringify(value);
}

export interface DetailNode {
  index: number;
  side: DetailSide;
}

export interface DetailLink {
  index?: number;
  source: number;
  target: number;
  label: string;
}

export interface DetailGraph {
  center: number;
  nodes: DetailNode[];
  edges: DetailLink[];
}

export function detailGraph(doc: SpdxDocument, index: number): DetailGraph {
  const graph = graphOf(doc);
  const centerObj = graph[index];
  if (!centerObj) return { center: index, nodes: [], edges: [] };

  const idToIndexes = new Map<string, number[]>();
  graph.forEach((obj, item) => {
    const id = elementId(obj);
    if (!id) return;
    const list = idToIndexes.get(id);
    if (list) list.push(item);
    else idToIndexes.set(id, [item]);
  });
  const known = new Set(idToIndexes.keys());
  const sideOf = new Map<number, DetailSide>([[index, 'center']]);
  const edges: DetailLink[] = [];

  const place = (neighbor: number, side: 'in' | 'out'): void => {
    if (neighbor === index) return;
    const current = sideOf.get(neighbor);
    if (current === undefined) sideOf.set(neighbor, side);
    else if (current === 'in' && side === 'out') sideOf.set(neighbor, 'out');
  };

  const addEdge = (edge: DetailLink): void => {
    if (edge.source === edge.target) return;
    edges.push(edge);
  };

  graph.forEach((obj, relIndex) => {
    if (!isRelationship(obj)) return;
    const ends = endpoints(obj);
    const sources = resolveIds(ends.from, idToIndexes);
    const targets = resolveIds(ends.to, idToIndexes);
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    if (relIndex === index) {
      for (const source of sources) place(source, 'in');
      for (const target of targets) place(target, 'out');
      for (const source of sources) addEdge({ index: relIndex, source, target: index, label });
      for (const target of targets) addEdge({ index: relIndex, source: index, target, label });
      return;
    }
    if (sources.includes(index)) {
      for (const target of targets) {
        place(target, 'out');
        addEdge({ index: relIndex, source: index, target, label });
      }
    }
    if (targets.includes(index)) {
      for (const source of sources) {
        place(source, 'in');
        addEdge({ index: relIndex, source, target: index, label });
      }
    }
  });

  for (const ref of propertyRefs(centerObj, known)) {
    for (const neighbor of idToIndexes.get(ref.id) ?? []) {
      place(neighbor, 'out');
      addEdge({ source: index, target: neighbor, label: ref.key });
    }
  }

  const centerId = elementId(centerObj);
  if (centerId !== undefined) {
    graph.forEach((obj, other) => {
      if (other === index || isRelationship(obj)) return;
      for (const ref of propertyRefs(obj, known)) {
        if (ref.id !== centerId) continue;
        place(other, 'in');
        addEdge({ source: other, target: index, label: ref.key });
      }
    });
  }

  const infoIndexes = edges
    .filter((edge) => edge.source === index && edge.label === 'creationInfo')
    .map((edge) => edge.target);
  for (const infoIndex of infoIndexes) {
    const info = graph[infoIndex];
    if (!info) continue;
    for (const key of ['createdBy', 'createdUsing']) {
      for (const id of stringIds(info[key])) {
        if (!known.has(id)) continue;
        for (const agent of idToIndexes.get(id) ?? []) {
          place(agent, 'out');
          addEdge({ source: infoIndex, target: agent, label: key });
        }
      }
    }
  }

  const nodeSet = new Set(sideOf.keys());
  graph.forEach((obj, relIndex) => {
    if (!isRelationship(obj) || relIndex === index) return;
    const ends = endpoints(obj);
    const sources = resolveIds(ends.from, idToIndexes);
    const targets = resolveIds(ends.to, idToIndexes);
    if (sources.includes(index) || targets.includes(index)) return;
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    for (const source of sources) {
      if (!nodeSet.has(source)) continue;
      for (const target of targets) {
        if (!nodeSet.has(target)) continue;
        addEdge({ index: relIndex, source, target, label });
      }
    }
  });

  const nodes = [...sideOf.entries()]
    .map(([nodeIndex, side]) => ({ index: nodeIndex, side }))
    .sort((left, right) => left.index - right.index);
  edges.sort((left, right) => left.source - right.source
    || left.target - right.target
    || left.label.localeCompare(right.label)
    || (left.index ?? -1) - (right.index ?? -1));
  return { center: index, nodes, edges: dedupeEdges(edges) };
}

export function detailElements(doc: SpdxDocument, index: number): GraphElements {
  const detail = detailGraph(doc, index);
  const graph = graphOf(doc);
  const degree = new Map<string, number>();
  for (const node of detail.nodes) degree.set(`n${node.index}`, 0);
  const edges = detail.edges.flatMap((edge) => {
    const source = `n${edge.source}`;
    const target = `n${edge.target}`;
    if (!degree.has(source) || !degree.has(target)) return [];
    degree.set(source, (degree.get(source) ?? 0) + 1);
    degree.set(target, (degree.get(target) ?? 0) + 1);
    const data: CyEdgeData = {
      id: edge.index === undefined ? `p-${edge.label}-${source}-${target}` : `e${edge.index}-${source}-${target}`,
      source,
      target,
      label: edge.label,
      kind: edgeKind(edge.label),
    };
    if (edge.index !== undefined) data.index = edge.index;
    return [{ data }];
  });
  const nodes = detail.nodes.flatMap((node) => {
    const obj = graph[node.index];
    if (!obj) return [];
    const id = `n${node.index}`;
    const data: CyNodeData = {
      id,
      label: nodeLabel(obj),
      color: FAMILY_COLOR[typeFamily(primaryType(obj))],
      index: node.index,
      degree: degree.get(id) ?? 0,
      order: nodeOrder(obj, node.index),
      side: node.side,
    };
    return [{ data }];
  });
  return { nodes, edges };
}

function resolveIds(ids: string[], idToIndexes: Map<string, number[]>): number[] {
  const found: number[] = [];
  for (const id of ids) {
    for (const index of idToIndexes.get(id) ?? []) {
      if (!found.includes(index)) found.push(index);
    }
  }
  return found;
}

function propertyRefs(obj: JsonObject, known: ReadonlySet<string>): { key: string; id: string }[] {
  const found: { key: string; id: string }[] = [];
  for (const key of Object.keys(obj)) {
    if (key === 'from' || key === 'to' || key === 'spdxId' || key === '@id' || key === 'type') continue;
    const value = obj[key];
    if (value !== undefined) collectRefs(value, key, known, found);
  }
  return found;
}

function collectRefs(value: Json, key: string, known: ReadonlySet<string>, found: { key: string; id: string }[]): void {
  if (typeof value === 'string') {
    if (known.has(value)) found.push({ key, id: value });
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, key, known, found);
    return;
  }
  if (isJsonObject(value)) {
    for (const childKey of Object.keys(value)) {
      const child = value[childKey];
      if (child !== undefined) collectRefs(child, childKey, known, found);
    }
  }
}

function stringIds(value: Json | undefined): string[] {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') ids.push(item);
  }
  return ids;
}

function dedupeEdges(edges: DetailLink[]): DetailLink[] {
  const seen = new Set<string>();
  const result: DetailLink[] = [];
  for (const edge of edges) {
    const key = `${edge.index ?? ''}|${edge.source}|${edge.target}|${edge.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(edge);
  }
  return result;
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
