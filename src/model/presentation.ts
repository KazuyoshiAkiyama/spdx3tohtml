import { profileFields } from './catalog.ts';
import { nodeTier, primaryType, typeFamily, type NodeTier, type TypeFamily } from './classify.ts';
import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from './document.ts';
import { documentIndex, firstById, propertyRefs, referenceOf, valueNode, type DocumentIndex } from './index.ts';
import { nodeLabel } from './tabs.ts';
import { isJsonObject, type Json, type JsonObject } from './json.ts';
import { HUMAN_LINK_KEYS, objectMatches, visibleGraph, type Filter } from './query.ts';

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

export type DetailSide = 'in' | 'center' | 'out';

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
  zone?: 'ghost' | 'revealed';
  side?: DetailSide;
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

const SHAPE_BY_TIER: Record<NodeTier, NodeShape> = {
  primary: 'round-rectangle',
  file: 'rectangle',
  license: 'tag',
  agent: 'ellipse',
  creation: 'diamond',
  build: 'hexagon',
  relationship: 'rhomboid',
  record: 'ellipse',
};

const SIZE_BY_TIER: Record<NodeTier, { min: number; max: number }> = {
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
  return SHAPE_BY_TIER[nodeTier(type)];
}

function nodeSize(type: string, degree: number): number {
  const band = SIZE_BY_TIER[nodeTier(type)];
  const clamped = Math.min(10, Math.max(0, degree));
  return Math.round(band.min + ((band.max - band.min) * clamped) / 10);
}

export function tierSize(type: string): number {
  const band = SIZE_BY_TIER[nodeTier(type)];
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

export interface LegendEntry {
  type: string;
  color: string;
}

export function legendEntries(types: readonly string[]): LegendEntry[] {
  const present = new Set(types.filter((type) => type !== ''));
  const known = Object.keys(EDGE_COLOR).filter((type) => present.has(type));
  const rest = [...present].filter((type) => !Object.hasOwn(EDGE_COLOR, type)).sort((left, right) => left.localeCompare(right, 'en'));
  return [...known, ...rest].map((type) => ({ type, color: edgeColor(type) }));
}

export interface TypeLegendEntry {
  type: string;
  color: string;
  shape: NodeShape;
  count: number;
  total?: number;
}

export function typeLegend(elements: GraphElements, whole?: GraphElements): TypeLegendEntry[] {
  const found = new Map<string, TypeLegendEntry>();
  for (const node of elements.nodes) {
    const { type, color, shape } = node.data;
    if (type === undefined) continue;
    const entry = found.get(type);
    if (entry) entry.count += 1;
    else found.set(type, { type, color, shape, count: 1 });
  }
  if (whole) {
    const totals = new Map<string, number>();
    for (const node of whole.nodes) {
      const type = node.data.type;
      if (type !== undefined) totals.set(type, (totals.get(type) ?? 0) + 1);
    }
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

export type CanvasKind = 'human' | 'graph';

export interface GraphBuild {
  canvas?: CanvasKind;
}

export function graphElements(doc: SpdxDocument, filter: Filter, build: GraphBuild = {}): GraphElements {
  if ((build.canvas ?? 'human') === 'graph') return pureElements(doc, filter);
  return humanElements(doc, filter);
}

function humanElements(doc: SpdxDocument, filter: Filter): GraphElements {
  const index = documentIndex(doc);
  const graph = index.graph;
  const view = visibleGraph(doc, filter);
  const relationshipEdges = view.edges.flatMap((edge) => {
    const obj = graph[edge.index];
    if (!obj) return [];
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    return [{ data: edgeRecord(`e${edge.index}-${edge.source}-${edge.target}`, `n${edge.source}`, `n${edge.target}`, label, edge.index) }];
  });
  const linkEdges = view.links.map((link) => {
    const source = `n${link.source}`;
    const target = `n${link.target}`;
    return { data: edgeRecord(`p-${link.key}-${source}-${target}`, source, target, link.key, undefined, 'property') };
  });
  const attached = withCreationInfo(index, view.nodes, [...relationshipEdges, ...linkEdges]);
  const individuals = individualElements(index, new Set(attached.indexes));
  const edges = [...attached.edges, ...individuals.edges];
  const degree = degreeByNode(attached.indexes, edges);
  const nodes = attached.indexes.flatMap((position) => {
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
    const relationshipType = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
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

export interface ReferenceCount {
  relationships: number;
  properties: number;
}

export function references(doc: SpdxDocument, position: number): ReferenceCount {
  const index = documentIndex(doc);
  const obj = index.graph[position];
  const id = obj ? elementId(obj) : undefined;
  if (!id) return { relationships: 0, properties: 0 };
  const relationships = (index.relationshipsById.get(id) ?? []).filter((item) => item !== position).length;
  const properties = (index.referrersById.get(id) ?? []).filter((item) => item.index !== position).length;
  return { relationships, properties };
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

function elementKey(obj: JsonObject | undefined, index: number): string {
  return (obj && elementId(obj)) ?? `n${index}`;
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

function nodeRecord(obj: JsonObject, index: number, degree: number, side?: DetailSide): GraphNodeData {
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

function pureElements(doc: SpdxDocument, filter: Filter): GraphElements {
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
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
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

function edgeRecord(id: string, source: string, target: string, label: string, index?: number, kind?: EdgeKind): GraphEdgeData {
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

export interface PopupLine {
  key: string;
  text: string;
  title: string;
}

interface PopupRelation {
  direction: 'in' | 'out';
  type: string;
  count: number;
  text: string;
}

export interface PopupCard {
  title: string;
  type: string;
  family: TypeFamily;
  core: PopupLine[];
  creation: PopupLine[];
  relations: PopupRelation[];
  rest: PopupLine[];
}

export function popupCard(doc: SpdxDocument, position: number): PopupCard | undefined {
  const index = documentIndex(doc);
  const obj = index.graph[position];
  if (!obj) return undefined;
  const type = primaryType(obj);
  const core = coreLines(index, obj);
  const creation = creationLines(index, obj);
  const relations = relationLines(index, obj);
  const consumed = new Set<string>(['name', 'type', ...core.map((line) => line.key)]);
  if (creation.length > 0) consumed.add('creationInfo');
  const rest: PopupLine[] = [];
  for (const key of Object.keys(obj)) {
    if (consumed.has(key)) continue;
    const value = obj[key];
    if (value === undefined) continue;
    const text = formatPopupValue(value);
    rest.push({ key, text, title: text });
  }
  return {
    title: popupTitle(obj),
    type,
    family: typeFamily(type),
    core,
    creation,
    relations,
    rest,
  };
}

function popupTitle(obj: JsonObject): string {
  if (typeof obj['name'] === 'string' && obj['name'] !== '') return obj['name'];
  const id = elementId(obj);
  if (id) return shortenId(id);
  return primaryType(obj);
}

export function shortenId(id: string): string {
  if (id.length <= 28) return id;
  return `${id.slice(0, 12)}…${id.slice(-8)}`;
}

function line(key: string, text: string, title = text): PopupLine {
  return { key, text, title };
}

const CORE_KEY_ORDER: readonly string[] = [
  'relationshipType',
  'from',
  'to',
  'scope',
  'completeness',
  'specVersion',
  'created',
  'createdBy',
  'software_sbomType',
  'software_fileKind',
  'contentType',
  'software_snippetFromFile',
  'software_byteRange',
  'software_lineRange',
  'simplelicensing_licenseExpression',
  'simplelicensing_licenseListVersion',
  'simplelicensing_licenseText',
  'expandedlicensing_listVersionAdded',
  'expandedlicensing_seeAlso',
  'ai_typeOfModel',
  'ai_domain',
  'ai_safetyRiskAssessment',
  'ai_autonomyType',
  'ai_useSensitivePersonalInformation',
  'dataset_datasetType',
  'dataset_datasetSize',
  'dataset_confidentialityLevel',
  'dataset_datasetAvailability',
  'dataset_intendedUse',
  'dataset_hasSensitivePersonalInformation',
  'build_buildId',
  'build_buildType',
  'build_buildStartTime',
  'build_buildEndTime',
  'build_configSourceUri',
  'build_configSourceEntrypoint',
  'build_parameter',
  'security_publishedTime',
  'security_modifiedTime',
  'security_withdrawnTime',
  'security_score',
  'security_severity',
  'security_vectorString',
  'security_probability',
  'security_percentile',
  'security_catalogType',
  'security_exploited',
  'security_locator',
  'security_decisionType',
  'security_actionStatement',
  'security_justificationType',
  'security_assessedElement',
];

const CORE_KEYS_SHOWN_FIRST = new Set(['software_packageVersion', 'suppliedBy', 'software_downloadLocation', 'software_copyrightText']);

const ID_CORE_KEYS = new Set([
  'from',
  'to',
  'createdBy',
  'security_assessedElement',
  'software_snippetFromFile',
]);

function coreLines(graph: DocumentIndex, obj: JsonObject): PopupLine[] {
  const lines: PopupLine[] = [];
  pushString(lines, obj, 'spdxId');
  pushString(lines, obj, 'software_packageVersion');
  pushString(lines, obj, 'versionInfo');
  pushResolved(lines, graph, obj, 'suppliedBy', 'supplier');
  pushString(lines, obj, 'software_downloadLocation');
  pushString(lines, obj, 'downloadLocation');
  lines.push(...licenseLines(graph, obj));
  pushString(lines, obj, 'software_copyrightText');
  pushString(lines, obj, 'copyrightText');
  lines.push(...checksumLines(graph, obj, 'verifiedUsing'));
  lines.push(...checksumLines(graph, obj, 'checksums'));
  lines.push(...identifierLines(graph, obj, 'externalIdentifier'));
  lines.push(...identifierLines(graph, obj, 'externalIdentifiers'));
  const fields = profileFields(primaryType(obj));
  const references = new Set(fields.filter((field) => field.kind === 'ref').map((field) => field.key));
  const derived = fields.map((field) => field.key).filter((key) => !CORE_KEYS_SHOWN_FIRST.has(key) && !CORE_KEY_ORDER.includes(key));
  for (const key of [...CORE_KEY_ORDER, ...derived]) pushCoreValue(lines, graph, obj, key, references.has(key));
  return lines;
}

function pushCoreValue(lines: PopupLine[], graph: DocumentIndex, obj: JsonObject, key: string, isReference: boolean): void {
  const value = obj[key];
  if (value === undefined || value === '') return;
  if (key === 'build_parameter') {
    lines.push(...dictionaryLines(obj, key));
    return;
  }
  if (isReference || ID_CORE_KEYS.has(key)) {
    pushIdList(lines, graph, key, value);
    return;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    lines.push(line(key, String(value)));
    return;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return;
    if (value.every((item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')) {
      lines.push(line(key, value.map((item) => String(item)).join(', ')));
      return;
    }
  }
  const text = formatPopupValue(value);
  lines.push(line(key, text, text));
}

function pushIdList(lines: PopupLine[], graph: DocumentIndex, key: string, value: Json): void {
  const ids = refIds(value).filter((id) => id !== '');
  if (ids.length === 0) return;
  const names = ids.map((id) => resolveName(graph, id) ?? id);
  const titles = ids.map((id) => {
    const name = resolveName(graph, id);
    return name && name !== id ? `${name} (${id})` : id;
  });
  lines.push(line(key, names.join(', '), titles.join(', ')));
}

function dictionaryLines(obj: JsonObject, key: string): PopupLine[] {
  const value = obj[key];
  if (!Array.isArray(value)) return [];
  const lines: PopupLine[] = [];
  for (const item of value) {
    if (!isJsonObject(item)) {
      lines.push(line(key, formatPopupValue(item)));
      continue;
    }
    const entryKey = typeof item['key'] === 'string' ? item['key'] : '';
    const entryValue = item['value'];
    if (entryKey === '' || entryValue === undefined) {
      lines.push(line(key, formatPopupValue(item)));
      continue;
    }
    const text = `${entryKey}: ${formatPopupValue(entryValue)}`;
    lines.push(line(key, text, text));
  }
  return lines;
}

function pushString(lines: PopupLine[], obj: JsonObject, key: string): void {
  const value = obj[key];
  if (typeof value !== 'string' || value === '') return;
  lines.push(line(key, value));
}

function pushResolved(lines: PopupLine[], graph: DocumentIndex, obj: JsonObject, key: string, alternate: string): void {
  const chosen = typeof obj[key] === 'string' ? key : alternate;
  const value = obj[chosen];
  if (typeof value !== 'string' || value === '') return;
  const resolved = resolveName(graph, value);
  lines.push(line(chosen, resolved ?? value, resolved ? `${resolved} (${value})` : value));
}

function licenseLines(graph: DocumentIndex, obj: JsonObject): PopupLine[] {
  const id = elementId(obj);
  if (!id) return [];
  const lines: PopupLine[] = [];
  const touching = graph.relationshipsById.get(id) ?? [];
  for (const type of ['hasConcludedLicense', 'hasDeclaredLicense']) {
    for (const position of touching) {
      const item = graph.graph[position];
      if (!item || item['relationshipType'] !== type) continue;
      const ends = endpoints(item);
      if (!ends.from.includes(id)) continue;
      for (const target of ends.to) {
        lines.push(line(type, resolveName(graph, target) ?? individualLabel(target) ?? target, target));
      }
    }
  }
  return lines;
}

function dereferenced(graph: DocumentIndex, value: Json): Json {
  const id = referenceOf(value);
  return (id === undefined ? undefined : valueNode(graph, id)) ?? value;
}

function checksumLines(graph: DocumentIndex, obj: JsonObject, key: string): PopupLine[] {
  const value = obj[key];
  if (value === undefined) return [];
  const lines: PopupLine[] = [];
  for (const item of (Array.isArray(value) ? value : [value]).map((written) => dereferenced(graph, written))) {
    if (!isJsonObject(item)) {
      const text = formatPopupValue(item);
      lines.push(line(key, text));
      continue;
    }
    const algorithm = typeof item['algorithm'] === 'string' ? item['algorithm'] : '';
    const hash = hashValue(item);
    if (algorithm === '' || hash === undefined) {
      const text = formatPopupValue(item);
      lines.push(line(key, text));
      continue;
    }
    const full = `${algorithm}: ${hash}`;
    const visible = hash.length > 12 ? `${algorithm}: ${hash.slice(0, 12)}…` : full;
    lines.push(line(key, visible, full));
  }
  return lines;
}

function hashValue(item: JsonObject): string | undefined {
  if (typeof item['hashValue'] === 'string') return item['hashValue'];
  if (typeof item['checksumValue'] === 'string') return item['checksumValue'];
  return undefined;
}

function identifierLines(graph: DocumentIndex, obj: JsonObject, key: string): PopupLine[] {
  const value = obj[key];
  if (value === undefined) return [];
  const lines: PopupLine[] = [];
  for (const item of (Array.isArray(value) ? value : [value]).map((written) => dereferenced(graph, written))) {
    if (!isJsonObject(item)) {
      const text = formatPopupValue(item);
      lines.push(line(key, text));
      continue;
    }
    const kind = typeof item['externalIdentifierType'] === 'string' ? item['externalIdentifierType'] : '';
    const identifier = typeof item['identifier'] === 'string' ? item['identifier'] : '';
    if (kind === '' || identifier === '') {
      const text = formatPopupValue(item);
      lines.push(line(key, text));
      continue;
    }
    lines.push(line(key, `${kind}: ${identifier}`));
  }
  return lines;
}

function creationLines(graph: DocumentIndex, obj: JsonObject): PopupLine[] {
  const value = obj['creationInfo'];
  let info: JsonObject | undefined;
  if (isJsonObject(value)) info = value;
  else if (typeof value === 'string' && value !== '') {
    info = firstById(graph, value);
    if (!info) return [line('creationInfo', value)];
  }
  if (!info) return [];
  const lines: PopupLine[] = [];
  if (typeof info['created'] === 'string' && info['created'] !== '') lines.push(line('created', info['created']));
  const agents = refIds(info['createdBy']);
  if (agents.length > 0) {
    const names = agents.map((id) => resolveName(graph, id) ?? id);
    const titles = agents.map((id) => {
      const name = resolveName(graph, id);
      return name ? `${name} (${id})` : id;
    });
    lines.push(line('createdBy', names.join(', '), titles.join(', ')));
  }
  return lines;
}

function relationLines(graph: DocumentIndex, obj: JsonObject): PopupRelation[] {
  const id = elementId(obj);
  if (!id) return [];
  const outgoing = new Map<string, number>();
  const incoming = new Map<string, number>();
  const outgoingOrder: string[] = [];
  const incomingOrder: string[] = [];
  for (const { type, from, to } of relationsOf(graph, id)) {
    if (from.includes(id)) addCount(outgoing, outgoingOrder, type, to.length);
    if (to.includes(id)) addCount(incoming, incomingOrder, type, from.length);
  }
  const relations: PopupRelation[] = [];
  for (const type of outgoingOrder) {
    const count = outgoing.get(type) ?? 0;
    relations.push({ direction: 'out', type, count, text: `${type} → ${count}` });
  }
  for (const type of incomingOrder) {
    const count = incoming.get(type) ?? 0;
    relations.push({ direction: 'in', type, count, text: `← ${type} ${count}` });
  }
  return relations;
}

function relationsOf(graph: DocumentIndex, id: string): { type: string; from: string[]; to: string[] }[] {
  return (graph.relationshipsById.get(id) ?? []).flatMap((position) => {
    const item = graph.graph[position];
    const type = item?.['relationshipType'];
    return item && typeof type === 'string' && type !== '' ? [{ type, ...endpoints(item) }] : [];
  });
}

export interface Relative {
  index: number;
  type: string;
}

export type Kin = 'parent' | 'child';

export function relativesOf(doc: SpdxDocument, position: number, kin: Kin): Relative[] {
  const graph = documentIndex(doc);
  const obj = graph.graph[position];
  const id = obj ? elementId(obj) : undefined;
  if (!obj || id === undefined) return [];
  const seen = new Set<string>();
  const take = (index: number | undefined, type: string): Relative[] => {
    const relative = index === undefined ? undefined : graph.graph[index];
    const key = `${index} ${type}`;
    if (index === undefined || !relative || index === position || isRelationship(relative) || seen.has(key)) return [];
    seen.add(key);
    return [{ index, type }];
  };
  const takeId = (ref: string, type: string): Relative[] => take(graph.byId.get(ref)?.[0], type);
  if (kin === 'parent') {
    const related = relationsOf(graph, id).flatMap((link) => (link.to.includes(id) ? link.from.flatMap((from) => takeId(from, link.type)) : []));
    const linked = (graph.referrersById.get(id) ?? []).flatMap((ref) => (HUMAN_LINK_KEYS.some((key) => key === ref.key) && refIds(graph.graph[ref.index]?.[ref.key]).includes(id) ? take(ref.index, ref.key) : []));
    return [...related, ...linked];
  }
  const related = relationsOf(graph, id).flatMap((link) => (link.from.includes(id) ? link.to.flatMap((to) => takeId(to, link.type)) : []));
  const linked = HUMAN_LINK_KEYS.flatMap((key) => refIds(obj[key]).flatMap((ref) => takeId(ref, key)));
  return [...related, ...linked];
}

function addCount(counts: Map<string, number>, order: string[], type: string, amount: number): void {
  if (amount <= 0) return;
  if (!counts.has(type)) order.push(type);
  counts.set(type, (counts.get(type) ?? 0) + amount);
}

function resolveName(graph: DocumentIndex, id: string): string | undefined {
  const found = firstById(graph, id);
  if (!found) return undefined;
  if (typeof found['name'] === 'string' && found['name'] !== '') return found['name'];
  return elementId(found) ?? primaryType(found);
}

function formatPopupValue(value: Json): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return String(value);
  return JSON.stringify(value);
}

interface DetailNode {
  index: number;
  side: DetailSide;
}

interface DetailLink {
  index?: number;
  source: number;
  target: number;
  label: string;
}

export interface DetailGraph {
  center: number;
  nodes: DetailNode[];
  edges: DetailLink[];
  hidden: { in: number; out: number };
}

export const DETAIL_SIDE_LIMIT = 50;

export function detailGraph(doc: SpdxDocument, center: number): DetailGraph {
  const index = documentIndex(doc);
  const graph = index.graph;
  const centerObj = graph[center];
  if (!centerObj) return { center, nodes: [], edges: [], hidden: { in: 0, out: 0 } };

  const sideOf = new Map<number, DetailSide>([[center, 'center']]);
  const edges: DetailLink[] = [];

  const place = (neighbor: number, side: 'in' | 'out'): void => {
    if (neighbor === center) return;
    const current = sideOf.get(neighbor);
    if (current === undefined) sideOf.set(neighbor, side);
    else if (current === 'in' && side === 'out') sideOf.set(neighbor, 'out');
  };

  const addEdge = (edge: DetailLink): void => {
    if (edge.source === edge.target) return;
    edges.push(edge);
  };

  const centerId = elementId(centerObj);
  const touching = new Set<number>(centerId === undefined ? [] : index.relationshipsById.get(centerId) ?? []);
  if (isRelationship(centerObj)) touching.add(center);
  for (const relIndex of [...touching].sort((left, right) => left - right)) {
    const obj = graph[relIndex];
    if (!obj) continue;
    const ends = endpoints(obj);
    const sources = resolveIds(ends.from, index.byId);
    const targets = resolveIds(ends.to, index.byId);
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    if (relIndex === center) {
      for (const source of sources) place(source, 'in');
      for (const target of targets) place(target, 'out');
      for (const source of sources) addEdge({ index: relIndex, source, target: center, label });
      for (const target of targets) addEdge({ index: relIndex, source: center, target, label });
      continue;
    }
    if (sources.includes(center)) {
      for (const target of targets) {
        place(target, 'out');
        addEdge({ index: relIndex, source: center, target, label });
      }
    }
    if (targets.includes(center)) {
      for (const source of sources) {
        place(source, 'in');
        addEdge({ index: relIndex, source, target: center, label });
      }
    }
  }

  for (const ref of propertyRefs(centerObj)) {
    for (const neighbor of index.byId.get(ref.id) ?? []) {
      place(neighbor, 'out');
      addEdge({ source: center, target: neighbor, label: ref.key });
    }
  }

  if (centerId !== undefined) {
    for (const referrer of index.referrersById.get(centerId) ?? []) {
      const obj = graph[referrer.index];
      if (referrer.index === center || !obj || isRelationship(obj)) continue;
      place(referrer.index, 'in');
      addEdge({ source: referrer.index, target: center, label: referrer.key });
    }
  }

  const infoIndexes = edges
    .filter((edge) => edge.source === center && edge.label === 'creationInfo')
    .map((edge) => edge.target);
  for (const infoIndex of infoIndexes) {
    const info = graph[infoIndex];
    if (!info) continue;
    for (const key of ['createdBy', 'createdUsing']) {
      for (const id of refIds(info[key])) {
        for (const agent of index.byId.get(id) ?? []) {
          place(agent, 'out');
          addEdge({ source: infoIndex, target: agent, label: key });
        }
      }
    }
  }

  const kept = new Set<number>([center]);
  const hidden = { in: 0, out: 0 };
  const placed = [...sideOf.entries()].sort((left, right) => left[0] - right[0]);
  for (const side of ['in', 'out'] as const) {
    const members = placed.filter(([, where]) => where === side).map(([position]) => position);
    for (const position of members.slice(0, DETAIL_SIDE_LIMIT)) kept.add(position);
    hidden[side] = Math.max(0, members.length - DETAIL_SIDE_LIMIT);
  }

  const between = new Set<number>();
  for (const position of kept) {
    if (position === center) continue;
    const obj = graph[position];
    const id = obj ? elementId(obj) : undefined;
    if (id === undefined) continue;
    for (const relIndex of index.relationshipsById.get(id) ?? []) {
      if (relIndex !== center && !touching.has(relIndex)) between.add(relIndex);
    }
  }
  for (const relIndex of between) {
    const obj = graph[relIndex];
    if (!obj) continue;
    const ends = endpoints(obj);
    const sources = resolveIds(ends.from, index.byId);
    const targets = resolveIds(ends.to, index.byId);
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    for (const source of sources) {
      if (!kept.has(source)) continue;
      for (const target of targets) {
        if (!kept.has(target)) continue;
        addEdge({ index: relIndex, source, target, label });
      }
    }
  }

  const nodes = placed
    .filter(([position]) => kept.has(position))
    .map(([position, side]) => ({ index: position, side }));
  const shown = edges.filter((edge) => kept.has(edge.source) && kept.has(edge.target));
  shown.sort((left, right) => left.source - right.source
    || left.target - right.target
    || left.label.localeCompare(right.label)
    || (left.index ?? -1) - (right.index ?? -1));
  return { center, nodes, edges: dedupeEdges(shown), hidden };
}

export function detailElements(doc: SpdxDocument, center: number): GraphElements {
  const detail = detailGraph(doc, center);
  const graph = documentIndex(doc).graph;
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
  const nodes: GraphElements['nodes'] = detail.nodes.flatMap((node) => {
    const obj = graph[node.index];
    if (!obj) return [];
    return [{ data: nodeRecord(obj, node.index, degree.get(`n${node.index}`) ?? 0, node.side) }];
  });
  for (const side of ['in', 'out'] as const) {
    const count = detail.hidden[side];
    if (count === 0) continue;
    nodes.push({
      data: {
        id: `more-${side}`,
        key: `${elementKey(graph[center], center)}\0more-${side}`,
        label: `+${count}`,
        color: FAMILY_COLOR.other,
        shape: 'round-rectangle',
        size: nodeSize('external', 10),
        index: -1,
        degree: 0,
        order: 2_000_000,
        side,
      },
    });
  }
  return { nodes, edges };
}

function resolveIds(ids: readonly string[], byId: ReadonlyMap<string, readonly number[]>): number[] {
  const found = new Set<number>();
  for (const id of ids) {
    for (const position of byId.get(id) ?? []) found.add(position);
  }
  return [...found];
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
