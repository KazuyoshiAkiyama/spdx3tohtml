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

export type DetailSide = 'in' | 'center' | 'out';

export type NodeTier = 'primary' | 'file' | 'license' | 'agent' | 'creation' | 'other';

export type NodeShape = 'round-rectangle' | 'rectangle' | 'tag' | 'ellipse' | 'diamond';

export interface CyNodeData {
  id: string;
  label: string;
  color: string;
  shape: NodeShape;
  size: number;
  index: number;
  degree: number;
  order: number;
  side?: DetailSide;
}

export interface CyEdgeData {
  id: string;
  source: string;
  target: string;
  label: string;
  color: string;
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
  if (isLicenseType(type)) return 'license';
  if (isAgentType(type)) return 'agent';
  if (type === 'SpdxDocument' || type.includes('Document')) return 'document';
  return 'other';
}

function isLicenseType(type: string): boolean {
  return type.startsWith('simplelicensing_') || type.startsWith('expandedlicensing_') || /license/i.test(type);
}

function isAgentType(type: string): boolean {
  return type === 'Person' || type === 'Organization' || type === 'Tool' || type.endsWith('Agent');
}

const SHAPE_BY_TIER: Record<NodeTier, NodeShape> = {
  primary: 'round-rectangle',
  file: 'rectangle',
  license: 'tag',
  agent: 'ellipse',
  creation: 'diamond',
  other: 'ellipse',
};

const SIZE_BY_TIER: Record<NodeTier, { min: number; max: number }> = {
  primary: { min: 44, max: 64 },
  file: { min: 24, max: 40 },
  license: { min: 24, max: 40 },
  agent: { min: 24, max: 40 },
  creation: { min: 14, max: 20 },
  other: { min: 24, max: 40 },
};

export function nodeTier(type: string): NodeTier {
  if (type === 'SpdxDocument' || type === 'software_Package') return 'primary';
  if (type === 'software_File') return 'file';
  if (isLicenseType(type)) return 'license';
  if (isAgentType(type)) return 'agent';
  if (type === 'CreationInfo') return 'creation';
  return 'other';
}

export function nodeShape(type: string): NodeShape {
  return SHAPE_BY_TIER[nodeTier(type)];
}

export function nodeSize(type: string, degree: number): number {
  const band = SIZE_BY_TIER[nodeTier(type)];
  const clamped = Math.min(10, Math.max(0, degree));
  return Math.round(band.min + ((band.max - band.min) * clamped) / 10);
}

export const DEFAULT_EDGE_COLOR = '#607089';

export const EDGE_COLOR: Readonly<Record<string, string>> = {
  contains: '#2a9d8f',
  dependsOn: '#1f4b99',
  dependedOnBy: '#6d8fd4',
  generates: '#c44536',
  generatedBy: '#e07a5f',
  hasConcludedLicense: '#8a6a12',
  hasDeclaredLicense: '#c4a35a',
  describes: '#5c3d8f',
  describedBy: '#9b7ec4',
  creationInfo: '#0e7490',
  otherRelationship: '#7c5c3a',
  hasOutput: '#b4537a',
  availableFrom: '#3d6b4f',
};

export function edgeColor(relationshipType: string): string {
  return EDGE_COLOR[relationshipType] ?? DEFAULT_EDGE_COLOR;
}

export interface LegendEntry {
  type: string;
  color: string;
}

export function legendEntries(types: readonly string[]): LegendEntry[] {
  const present = new Set(types.filter((type) => type !== ''));
  const known = Object.keys(EDGE_COLOR).filter((type) => present.has(type));
  const rest = [...present].filter((type) => EDGE_COLOR[type] === undefined).sort((left, right) => left.localeCompare(right, 'en'));
  return [...known, ...rest].map((type) => ({ type, color: edgeColor(type) }));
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

export function cytoscapeElements(doc: SpdxDocument, filter: Filter): GraphElements {
  const graph = graphOf(doc);
  const view = visibleGraph(doc, filter);
  const relationshipEdges = view.edges.flatMap((edge) => {
    const obj = graph[edge.index];
    if (!obj) return [];
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    return [{ data: edgeRecord(`e${edge.index}-${edge.source}-${edge.target}`, `n${edge.source}`, `n${edge.target}`, label, edge.index) }];
  });
  const attached = withCreationInfo(graph, view.nodes, relationshipEdges);
  const degree = degreeByNode(attached.indexes, attached.edges);
  const nodes = attached.indexes.flatMap((index) => {
    const obj = graph[index];
    if (!obj) return [];
    return [{ data: cyNode(obj, index, degree.get(`n${index}`) ?? 0) }];
  });
  return { nodes, edges: attached.edges };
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
          data: edgeRecord(`p-creationInfo-${sourceId}-${targetId}`, sourceId, targetId, 'creationInfo'),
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

function cyNode(obj: JsonObject, index: number, degree: number, side?: DetailSide): CyNodeData {
  const type = primaryType(obj);
  const data: CyNodeData = {
    id: `n${index}`,
    label: nodeLabel(obj),
    color: FAMILY_COLOR[typeFamily(type)],
    shape: nodeShape(type),
    size: nodeSize(type, degree),
    index,
    degree,
    order: nodeOrder(obj, index),
  };
  if (side !== undefined) data.side = side;
  return data;
}

function edgeRecord(id: string, source: string, target: string, label: string, index?: number): CyEdgeData {
  const data: CyEdgeData = {
    id,
    source,
    target,
    label,
    color: edgeColor(label),
    kind: edgeKind(label),
  };
  if (index !== undefined) data.index = index;
  return data;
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
    const id = edge.index === undefined ? `p-${edge.label}-${source}-${target}` : `e${edge.index}-${source}-${target}`;
    return [{ data: edgeRecord(id, source, target, edge.label, edge.index) }];
  });
  const nodes = detail.nodes.flatMap((node) => {
    const obj = graph[node.index];
    if (!obj) return [];
    return [{ data: cyNode(obj, node.index, degree.get(`n${node.index}`) ?? 0, node.side) }];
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
