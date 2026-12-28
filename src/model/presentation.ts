import { nodeGroup, type NodeGroup, type TypeFamily } from './classify.ts';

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

const INDIVIDUAL = /^https?:\/\/spdx\.org\/rdf\/[^/]+\/terms\/[A-Za-z]+\/(NoneElement|NoAssertionElement|NoneLicense|NoAssertionLicense)$/;

export function individualLabel(id: string): string | undefined {
  const name = INDIVIDUAL.exec(id)?.[1];
  if (name === undefined) return undefined;
  return name.startsWith('NoAssertion') ? 'NOASSERTION' : 'NONE';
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
