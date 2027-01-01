import { RELATIONSHIP_CLASSES } from './catalog.ts';
import { isKindOf, listedTypes, primaryType } from './classify.ts';
import { elementId, endpoints, graphOf, isRelatable, type SpdxDocument } from './document.ts';
import { documentIndex } from './index.ts';
import type { JsonObject } from './json.ts';
import { relationshipsOf } from './links.ts';
import { RELATIONSHIP_TYPES } from './schema-facts.generated.ts';
import { VEX_RELATIONSHIPS } from './vex.ts';

interface RelationshipRule {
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
  ...rules(['delegatedTo'], 'Agent', 'Relationship'),
  ...rules(['serializedInArtifact'], 'SpdxDocument', 'Artifact'),
]);

const COMMON_RELATIONSHIP_TYPES: readonly string[] = [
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

const CLASS_TYPES = new Map<string, readonly string[]>([
  ...Object.values(VEX_RELATIONSHIPS).map(({ type, relationshipType }): [string, readonly string[]] => [type, [relationshipType]]),
  ...[
    'security_CvssV2VulnAssessmentRelationship',
    'security_CvssV3VulnAssessmentRelationship',
    'security_CvssV4VulnAssessmentRelationship',
    'security_EpssVulnAssessmentRelationship',
    'security_ExploitCatalogVulnAssessmentRelationship',
    'security_SsvcVulnAssessmentRelationship',
  ].map((name): [string, readonly string[]] => [name, ['hasAssessmentFor']]),
]);

// What these types say is in properties that only their classes have.
const CLASS_ONLY = new Set([...CLASS_TYPES.values()].flat());

export function relationshipRule(relationshipType: string): RelationshipRule {
  return NARROWED.get(relationshipType) ?? GENERAL;
}

function isOfClass(obj: JsonObject, cls: string): boolean {
  if (cls === 'Element') return true;
  return listedTypes(obj).some((type) => isKindOf(type, cls));
}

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
  for (const position of relationshipsOf(index, fromId)) {
    const relationship = graph[position];
    if (!relationship || primaryType(relationship) !== cls) continue;
    const ends = endpoints(relationship);
    const type = relationship['relationshipType'];
    if (typeof type === 'string' && ends.from.includes(fromId) && ends.to.includes(toId)) taken.add(type);
  }
  const legal = (CLASS_TYPES.get(cls) ?? RELATIONSHIP_TYPES.filter((type) => !CLASS_ONLY.has(type))).filter((type) => {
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

export function legalRelationshipClasses(doc: SpdxDocument, source: number, target: number): RelationshipClassChoice[] {
  const ordered = ['Relationship', ...RELATIONSHIP_CLASSES.filter((name) => name !== 'Relationship')];
  return ordered
    .map((cls) => ({ cls, types: legalRelationshipTypes(doc, source, target, cls) }))
    .filter((choice) => choice.types.length > 0);
}
