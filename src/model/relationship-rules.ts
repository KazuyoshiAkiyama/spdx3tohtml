import { RELATIONSHIP_CLASSES } from './catalog.ts';
import { isKindOf, primaryType } from './classify.ts';
import { elementId, endpoints, graphOf, isRelatable, type SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import type { JsonObject } from './json.ts';
import { RELATIONSHIP_TYPES } from './schema-facts.generated.ts';

export interface RelationshipRule {
  from: string;
  to: string;
}

const GENERAL: RelationshipRule = { from: 'Element', to: 'Element' };

function rules(types: readonly string[], from: string, to: string): [string, RelationshipRule][] {
  return types.map((type) => [type, { from, to }]);
}

const NARROWED = new Map<string, RelationshipRule>([
  ...rules(['affects', 'doesNotAffect', 'fixedIn', 'hasAssessmentFor', 'underInvestigationFor'], 'security_Vulnerability', 'Element'),
  ...rules(['coordinatedBy', 'exploitCreatedBy', 'fixedBy', 'foundBy', 'publishedBy', 'reportedBy', 'republishedBy'], 'security_Vulnerability', 'Agent'),
  ...rules(['hasAssociatedVulnerability'], 'Artifact', 'security_Vulnerability'),
  ...rules(['hasConcludedLicense', 'hasDeclaredLicense'], 'software_SoftwareArtifact', 'simplelicensing_AnyLicenseInfo'),
  ...rules(['hasAddedFile', 'hasDeletedFile'], 'Element', 'software_File'),
  ...rules(['hasInput', 'hasOutput', 'hasHost'], 'build_Build', 'Element'),
  ...rules(['invokedBy'], 'Element', 'Agent'),
  ...rules(['usesTool'], 'Element', 'Tool'),
  ...rules(['delegatedTo'], 'Agent', 'Relationship'),
  ...rules(['serializedInArtifact'], 'SpdxDocument', 'Artifact'),
]);

export const COMMON_RELATIONSHIP_TYPES: readonly string[] = [
  'contains',
  'dependsOn',
  'hasDeclaredLicense',
  'hasConcludedLicense',
  'describes',
  'generates',
  'hasInput',
  'hasOutput',
  'affects',
  'hasAssociatedVulnerability',
];

// The relationship types a relationship class may carry. The specification
// ties each assessment class to one type; a class not listed here, such as
// Relationship and LifecycleScopedRelationship, carries any type.
const CLASS_TYPES = new Map<string, readonly string[]>([
  ['security_VexAffectedVulnAssessmentRelationship', ['affects']],
  ['security_VexNotAffectedVulnAssessmentRelationship', ['doesNotAffect']],
  ['security_VexFixedVulnAssessmentRelationship', ['fixedIn']],
  ['security_VexUnderInvestigationVulnAssessmentRelationship', ['underInvestigationFor']],
  ...[
    'security_CvssV2VulnAssessmentRelationship',
    'security_CvssV3VulnAssessmentRelationship',
    'security_CvssV4VulnAssessmentRelationship',
    'security_EpssVulnAssessmentRelationship',
    'security_ExploitCatalogVulnAssessmentRelationship',
    'security_SsvcVulnAssessmentRelationship',
  ].map((name): [string, readonly string[]] => [name, ['hasAssessmentFor']]),
]);

export function relationshipClassTypes(cls: string): readonly string[] {
  return CLASS_TYPES.get(cls) ?? RELATIONSHIP_TYPES;
}

export function relationshipRule(relationshipType: string): RelationshipRule {
  return NARROWED.get(relationshipType) ?? GENERAL;
}

function typeNames(obj: JsonObject): string[] {
  const type = obj['type'];
  if (typeof type === 'string') return [type];
  if (Array.isArray(type)) return type.filter((item): item is string => typeof item === 'string');
  return [];
}

function isOfClass(obj: JsonObject, cls: string): boolean {
  if (cls === 'Element') return true;
  return typeNames(obj).some((type) => isKindOf(type, cls));
}

// The relationship types that may join source to target as an instance of
// cls. A type the pair already has in that class is left out.
export function legalRelationshipTypes(doc: SpdxDocument, source: number, target: number, cls = 'Relationship'): string[] {
  if (source === target) return [];
  const graph = graphOf(doc);
  const from = graph[source];
  const to = graph[target];
  if (!from || !to || !isRelatable(from) || !isRelatable(to)) return [];
  const fromId = elementId(from);
  const toId = elementId(to);
  if (fromId === undefined || toId === undefined || fromId === toId) return [];
  const taken = new Set<string>();
  const index = documentIndex(doc);
  for (const position of index.relationshipsById.get(fromId) ?? []) {
    const relationship = graph[position];
    if (!relationship || primaryType(relationship) !== cls) continue;
    const ends = endpoints(relationship);
    const type = relationship['relationshipType'];
    if (typeof type === 'string' && ends.from.includes(fromId) && ends.to.includes(toId)) taken.add(type);
  }
  const legal = relationshipClassTypes(cls).filter((type) => {
    if (taken.has(type)) return false;
    const rule = relationshipRule(type);
    return isOfClass(from, rule.from) && isOfClass(to, rule.to);
  });
  const common = COMMON_RELATIONSHIP_TYPES.filter((type) => legal.includes(type));
  return [...common, ...legal.filter((type) => !common.includes(type))];
}

export interface RelationshipClassChoice {
  cls: string;
  types: string[];
}

// Every relationship class that can join source to target, Relationship
// first, each with the types it may carry there.
export function legalRelationshipClasses(doc: SpdxDocument, source: number, target: number): RelationshipClassChoice[] {
  const ordered = ['Relationship', ...RELATIONSHIP_CLASSES.filter((name) => name !== 'Relationship')];
  return ordered
    .map((cls) => ({ cls, types: legalRelationshipTypes(doc, source, target, cls) }))
    .filter((choice) => choice.types.length > 0);
}
