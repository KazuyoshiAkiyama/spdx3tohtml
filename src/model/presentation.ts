import { listedTypes, nodeGroup, primaryType, typeFamily, type NodeGroup, type TypeFamily } from './classify.ts';
import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from './document.ts';
import { documentIndex, type DocumentIndex } from './index.ts';
import { propertyRefs } from './links.ts';
import { nodeLabel } from './tabs.ts';
import { str, type JsonObject } from './json.ts';
import { objectMatches, visibleGraph, type Filter } from './query.ts';

export const FAMILY_COLOR: Record<TypeFamily, string> = {
  software: '#2f6f4e',
  security: '#8f2d2d',
  license: '#8a6a12',
  agent: '#1f4b99',
  document: '#5c3d8f',
  ai: '#7c3a6b',
  dataset: '#0f6f8a',
  build: '#b45309',
  extension: '#3f4a3c',
  core: '#4d5560',
  other: '#607089',
};

export type EdgeKind = 'structure' | 'provenance' | 'property';

export type NeighborSide = 'in' | 'center' | 'out';

export type NodeShape = 'round-rectangle' | 'rectangle' | 'tag' | 'ellipse' | 'diamond' | 'hexagon' | 'rhomboid';

export interface GraphNodeData {
  id: string;
  label: string;
  color: string;
  shape: NodeShape;
  size: number;
  index: number;
  degree: number;
  order: number;
  type?: string;
  depth?: number;
  badge?: number;
  collapsed?: number;
  collapsedBy?: { type: string; direction: 'out' | 'in'; count: number }[];
  expanded?: boolean;
  zone?: 'fading' | 'expanded-child';
  side?: NeighborSide;
  external?: string;
  key: string;
}

interface GraphEdgeData {
  id: string;
  source: string;
  target: string;
  label: string;
  color: string;
  index?: number;
  kind: EdgeKind;
}

export interface GraphElements {
  nodes: { data: GraphNodeData }[];
  edges: { data: GraphEdgeData }[];
}

export function draws(elements: GraphElements, index: number): boolean {
  return elements.nodes.some((node) => node.data.index === index) || elements.edges.some((edge) => edge.data.index === index);
}

const SHAPE_BY_GROUP: Record<NodeGroup, NodeShape> = {
  primary: 'round-rectangle',
  file: 'rectangle',
  license: 'tag',
  agent: 'ellipse',
  creation: 'diamond',
  build: 'hexagon',
  relationship: 'rhomboid',
  record: 'ellipse',
};

const SIZE_BY_GROUP: Record<NodeGroup, { min: number; max: number }> = {
  primary: { min: 44, max: 64 },
  file: { min: 24, max: 40 },
  license: { min: 24, max: 40 },
  agent: { min: 24, max: 40 },
  creation: { min: 14, max: 20 },
  build: { min: 42, max: 58 },
  relationship: { min: 22, max: 32 },
  record: { min: 24, max: 40 },
};

export function nodeShape(type: string): NodeShape {
  return SHAPE_BY_GROUP[nodeGroup(type)];
}

export function nodeSize(type: string, degree: number): number {
  const band = SIZE_BY_GROUP[nodeGroup(type)];
  const clamped = Math.min(10, Math.max(0, degree));
  return Math.round(band.min + ((band.max - band.min) * clamped) / 10);
}

export function groupSize(type: string): number {
  const band = SIZE_BY_GROUP[nodeGroup(type)];
  return Math.round((band.min + band.max) / 2);
}

export const DEFAULT_EDGE_COLOR = '#607089';

const EDGE_COLOR: Readonly<Record<string, string>> = {
  contains: '#2a9d8f',
  hasAddedFile: '#1a6f64',
  hasDeletedFile: '#4ec4b0',
  hasDataFile: '#0e4f48',
  hasOptionalComponent: '#7ed9c8',
  expandsTo: '#2f8f7c',
  dependsOn: '#1f4b99',
  dependedOnBy: '#6d8fd4',
  hasOptionalDependency: '#142f5e',
  hasProvidedDependency: '#3e6cb8',
  hasDependencyManifest: '#9bb6e0',
  hasPrerequisite: '#2f62b5',
  hasStaticLink: '#0b2454',
  hasDynamicLink: '#5c84cc',
  hasVariant: '#a8bde0',
  hasHost: '#24508f',
  generates: '#c44536',
  generatedBy: '#e07a5f',
  generatedFrom: '#a33b2c',
  hasOutput: '#b4537a',
  hasInput: '#7a2848',
  hasDistributionArtifact: '#d98aaa',
  serializedInArtifact: '#8e3a5c',
  availableFrom: '#3d6b4f',
  configures: '#d15a3a',
  hasConcludedLicense: '#8a6a12',
  hasDeclaredLicense: '#c4a35a',
  describes: '#5c3d8f',
  describedBy: '#9b7ec4',
  creationInfo: '#0e7490',
  other: '#7c5c3a',
  otherRelationship: '#7c5c3a',
  amendedBy: '#5c3e28',
  ancestorOf: '#8a6240',
  descendantOf: '#c49662',
  copiedTo: '#4e3428',
  coordinatedBy: '#6e5344',
  delegatedTo: '#a07858',
  invokedBy: '#3f2e24',
  modifiedBy: '#6a4b38',
  packagedBy: '#8c6848',
  publishedBy: '#b48a62',
  republishedBy: '#d4b48a',
  reportedBy: '#5a4034',
  usesTool: '#2e261f',
  patchedBy: '#7a5530',
  fixedBy: '#9a7040',
  fixedIn: '#c4a070',
  foundBy: '#6b3830',
  affects: '#9b1d3a',
  doesNotAffect: '#d16b84',
  hasAssessmentFor: '#6e1228',
  hasAssociatedVulnerability: '#e89aab',
  exploitCreatedBy: '#4c0e1c',
  underInvestigationFor: '#b24a62',
  hasDocumentation: '#3d2a6b',
  hasEvidence: '#6a52a8',
  hasExample: '#9480c8',
  hasMetadata: '#2a1c4e',
  hasRequirement: '#7d62b0',
  hasSpecification: '#b6a4dc',
  hasTest: '#241838',
  hasTestCase: '#564484',
  testedOn: '#8e7cb4',
  trainedOn: '#46306e',
};

export function edgeColor(relationshipType: string): string {
  if (!Object.hasOwn(EDGE_COLOR, relationshipType)) return DEFAULT_EDGE_COLOR;
  return EDGE_COLOR[relationshipType] ?? DEFAULT_EDGE_COLOR;
}

interface LegendEntry {
  type: string;
  color: string;
}

export function legendEntries(types: readonly string[]): LegendEntry[] {
  const present = new Set(types.filter((type) => type !== ''));
  const known = Object.keys(EDGE_COLOR).filter((type) => present.has(type));
  const rest = [...present].filter((type) => !Object.hasOwn(EDGE_COLOR, type)).sort((left, right) => left.localeCompare(right, 'en'));
  return [...known, ...rest].map((type) => ({ type, color: edgeColor(type) }));
}

interface TypeLegendEntry {
  type: string;
  color: string;
  shape: NodeShape;
  count: number;
  total?: number;
}

export function typeTotals(elements: GraphElements): Map<string, number> {
  const totals = new Map<string, number>();
  for (const { data: { type } } of elements.nodes) if (type !== undefined) totals.set(type, (totals.get(type) ?? 0) + 1);
  return totals;
}

export function typeLegend(elements: GraphElements, totals?: ReadonlyMap<string, number>): TypeLegendEntry[] {
  const found = new Map<string, TypeLegendEntry>();
  for (const node of elements.nodes) {
    const { type, color, shape } = node.data;
    if (type === undefined) continue;
    const entry = found.get(type);
    if (entry) entry.count += 1;
    else found.set(type, { type, color, shape, count: 1 });
  }
  if (totals) {
    for (const entry of found.values()) entry.total = Math.max(entry.count, totals.get(entry.type) ?? 0);
  }
  return [...found.values()].sort((left, right) => right.count - left.count || left.type.localeCompare(right.type, 'en'));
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

function edgeKind(relationshipType: string): EdgeKind {
  if (PROVENANCE_RELATIONSHIPS.has(relationshipType)) return 'provenance';
  return 'structure';
}

export type GraphStyle = 'simplified' | 'full';

interface GraphBuild {
  graphStyle: GraphStyle;
}

export function graphElements(doc: SpdxDocument, filter: Filter, build: GraphBuild): GraphElements {
  if (build.graphStyle === 'full') return fullElements(doc, filter);
  return simplifiedElements(doc, filter);
}

export function simplifiedElements(doc: SpdxDocument, filter: Filter, onlyNodesOf?: ReadonlySet<number>): GraphElements {
  const index = documentIndex(doc);
  const graph = index.graph;
  const view = visibleGraph(doc, filter);
  const touches = ({ source, target }: { source: number; target: number }): boolean => onlyNodesOf === undefined || onlyNodesOf.has(source) || onlyNodesOf.has(target);
  const relationshipEdges = view.edges.filter(touches).flatMap((edge) => {
    const obj = graph[edge.index];
    if (!obj) return [];
    const label = str(obj, 'relationshipType');
    return [{ data: edgeRecord(`e${edge.index}-${edge.source}-${edge.target}`, `n${edge.source}`, `n${edge.target}`, label, edge.index) }];
  });
  const linkEdges = view.links.filter(touches).map((link) => {
    const source = `n${link.source}`;
    const target = `n${link.target}`;
    return { data: edgeRecord(`p-${link.key}-${source}-${target}`, source, target, link.key, undefined, 'property') };
  });
  const attached = withCreationInfo(index, view.nodes, [...relationshipEdges, ...linkEdges]);
  const individuals = individualElements(index, new Set(attached.indexes));
  const edges = [...attached.edges, ...individuals.edges];
  const drawn = onlyNodesOf === undefined ? attached.indexes : attached.indexes.filter((position) => onlyNodesOf.has(position));
  const degree = degreeByNode(drawn, edges);
  const nodes = drawn.flatMap((position) => {
    const obj = graph[position];
    if (!obj) return [];
    const id = `n${position}`;
    return [{ data: nodeRecord(obj, position, degree.get(id) ?? 0) }];
  });
  return { nodes: [...nodes, ...individuals.nodes], edges };
}

const INDIVIDUAL = /^https?:\/\/spdx\.org\/rdf\/[^/]+\/terms\/[A-Za-z]+\/(NoneElement|NoAssertionElement|NoneLicense|NoAssertionLicense)$/;

export function individualLabel(id: string): string | undefined {
  const name = INDIVIDUAL.exec(id)?.[1];
  if (name === undefined) return undefined;
  return name.startsWith('NoAssertion') ? 'NOASSERTION' : 'NONE';
}

function individualElements(index: DocumentIndex, drawn: ReadonlySet<number>): GraphElements {
  const nodes: GraphElements['nodes'] = [];
  const edges: GraphElements['edges'] = [];
  const seen = new Set<string>();
  const attach = (relIndex: number, anchor: number, id: string, label: string, relationshipType: string, outward: boolean): void => {
    const nodeId = `i${relIndex}-${anchor}-${outward ? 't' : 'f'}-${label}`;
    if (seen.has(nodeId)) return;
    seen.add(nodeId);
    nodes.push({
      data: {
        id: nodeId,
        key: [elementKey(index.graph[anchor], anchor), elementKey(index.graph[relIndex], relIndex), outward ? 'to' : 'from', id].join('\0'),
        label,
        color: FAMILY_COLOR.other,
        shape: 'ellipse',
        size: nodeSize('external', 1),
        index: -1,
        external: id,
        degree: 1,
        order: 1_000_000 + nodes.length,
      },
    });
    const anchorId = `n${anchor}`;
    const source = outward ? anchorId : nodeId;
    const target = outward ? nodeId : anchorId;
    edges.push({ data: edgeRecord(`e${relIndex}-${source}-${target}`, source, target, relationshipType, relIndex) });
  };
  for (const relIndex of index.relationships) {
    const obj = index.graph[relIndex];
    if (!obj) continue;
    const ends = endpoints(obj);
    const special = [...ends.from, ...ends.to].some((id) => individualLabel(id) !== undefined);
    if (!special) continue;
    const relationshipType = str(obj, 'relationshipType');
    const sources = drawnElements(index, ends.from, drawn);
    const targets = drawnElements(index, ends.to, drawn);
    for (const id of ends.to) {
      const label = individualLabel(id);
      if (label === undefined || index.byId.has(id)) continue;
      for (const source of sources) attach(relIndex, source, id, label, relationshipType, true);
    }
    for (const id of ends.from) {
      const label = individualLabel(id);
      if (label === undefined || index.byId.has(id)) continue;
      for (const target of targets) attach(relIndex, target, id, label, relationshipType, false);
    }
  }
  return { nodes, edges };
}

function drawnElements(index: DocumentIndex, ids: readonly string[], drawn: ReadonlySet<number>): number[] {
  const found = new Set<number>();
  for (const id of ids) {
    for (const position of index.byId.get(id) ?? []) {
      if (drawn.has(position)) found.add(position);
    }
  }
  return [...found];
}

function withCreationInfo(
  index: DocumentIndex,
  indexes: number[],
  edges: GraphElements['edges'],
): { indexes: number[]; edges: GraphElements['edges'] } {
  const graph = index.graph;
  const nodeIndexes = [...indexes];
  const seenNodes = new Set(nodeIndexes);
  const nextEdges = [...edges];
  const seenEdges = new Set(nextEdges.map((edge) => `${edge.data.source}\0${edge.data.target}\0${edge.data.label}`));

  for (let cursor = 0; cursor < nodeIndexes.length; cursor += 1) {
    const position = nodeIndexes[cursor];
    if (position === undefined) continue;
    const obj = graph[position];
    if (!obj || !isSpdxDocument(obj)) continue;
    for (const id of refIds(obj['creationInfo'])) {
      for (const target of index.byId.get(id) ?? []) {
        const info = graph[target];
        if (target === position || !info || isRelationship(info)) continue;
        if (!seenNodes.has(target)) {
          seenNodes.add(target);
          nodeIndexes.push(target);
        }
        const sourceId = `n${position}`;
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

export function elementKey(obj: JsonObject | undefined, index: number): string {
  return (obj && elementId(obj)) ?? `n${index}`;
}

function nodeOrder(obj: JsonObject, index: number): number {
  return isSpdxDocument(obj) ? 0 : index + 1;
}

function isSpdxDocument(obj: JsonObject): boolean {
  return listedTypes(obj).includes('SpdxDocument');
}

export function nodeRecord(obj: JsonObject, index: number, degree: number, side?: NeighborSide): GraphNodeData {
  const type = primaryType(obj);
  const data: GraphNodeData = {
    id: `n${index}`,
    key: elementKey(obj, index),
    label: nodeLabel(obj),
    color: FAMILY_COLOR[typeFamily(type)],
    shape: nodeShape(type),
    size: nodeSize(type, degree),
    index,
    degree,
    order: nodeOrder(obj, index),
    type,
  };
  if (side !== undefined) data.side = side;
  return data;
}

function fullElements(doc: SpdxDocument, filter: Filter): GraphElements {
  const { graph, byId: ids } = documentIndex(doc);
  const matched = new Set<number>();
  graph.forEach((obj, index) => {
    if (objectMatches(obj, filter)) matched.add(index);
  });
  const nodeSet = new Set<number>(matched);
  const externals: string[] = [];
  const externalOf = new Map<string, string>();
  const takeExternal = (id: string): string => {
    const existing = externalOf.get(id);
    if (existing) return existing;
    const nodeId = `x${externals.length}`;
    externals.push(id);
    externalOf.set(id, nodeId);
    return nodeId;
  };
  const resolveAll = (id: string): string[] => {
    const found = ids.get(id);
    if (found && found.length > 0) {
      for (const index of found) nodeSet.add(index);
      return found.map((index) => `n${index}`);
    }
    return [takeExternal(id)];
  };

  interface DraftEdge {
    id: string;
    source: string;
    target: string;
    label: string;
    index?: number;
    kind?: EdgeKind;
  }
  const drafts: DraftEdge[] = [];
  const seen = new Set<string>();
  const pushEdge = (edge: DraftEdge): void => {
    const key = `${edge.source}\0${edge.target}\0${edge.label}\0${edge.index ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    drafts.push(edge);
  };

  graph.forEach((obj, index) => {
    if (!isRelationship(obj)) return;
    const ends = endpoints(obj);
    const touches = [...ends.from, ...ends.to].some((id) => (ids.get(id) ?? []).some((item) => matched.has(item)));
    if (!matched.has(index) && !touches) return;
    nodeSet.add(index);
    const label = str(obj, 'relationshipType');
    const relId = `n${index}`;
    for (const id of ends.from) {
      for (const source of resolveAll(id)) {
        if (source === relId) continue;
        pushEdge({ id: `e${index}-f-${source}`, source, target: relId, label, index });
      }
    }
    for (const id of ends.to) {
      for (const target of resolveAll(id)) {
        if (target === relId) continue;
        pushEdge({ id: `e${index}-t-${target}`, source: relId, target, label, index });
      }
    }
  });

  for (const index of [...nodeSet]) {
    const obj = graph[index];
    if (!obj) continue;
    for (const ref of propertyRefs(obj)) {
      for (const target of resolveAll(ref.id)) {
        const source = `n${index}`;
        if (source === target) continue;
        const draft: DraftEdge = { id: `p-${ref.key}-${source}-${target}`, source, target, label: ref.key };
        if (ref.key !== 'creationInfo') draft.kind = 'property';
        pushEdge(draft);
      }
    }
  }

  const degree = new Map<string, number>();
  for (const index of nodeSet) degree.set(`n${index}`, 0);
  for (const id of externalOf.values()) degree.set(id, 0);
  for (const edge of drafts) {
    addDegree(degree, edge.source);
    addDegree(degree, edge.target);
  }

  const nodes: GraphElements['nodes'] = [];
  for (const index of [...nodeSet].sort((left, right) => left - right)) {
    const obj = graph[index];
    if (!obj) continue;
    nodes.push({ data: nodeRecord(obj, index, degree.get(`n${index}`) ?? 0) });
  }
  externals.forEach((id, position) => {
    const nodeId = `x${position}`;
    const connected = degree.get(nodeId) ?? 0;
    nodes.push({
      data: {
        id: nodeId,
        key: id,
        label: individualLabel(id) ?? id,
        color: FAMILY_COLOR.other,
        shape: 'ellipse',
        size: nodeSize('external', connected),
        index: -1,
        external: id,
        degree: connected,
        order: 1_000_000 + position,
      },
    });
  });
  const edges = drafts.map((edge) => ({
    data: edgeRecord(edge.id, edge.source, edge.target, edge.label, edge.index, edge.kind),
  }));
  return { nodes, edges };
}

export function edgeRecord(id: string, source: string, target: string, label: string, index?: number, kind?: EdgeKind): GraphEdgeData {
  const data: GraphEdgeData = {
    id,
    source,
    target,
    label,
    color: edgeColor(label),
    kind: kind ?? edgeKind(label),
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
