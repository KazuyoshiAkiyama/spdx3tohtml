import { graphOf, type SpdxDocument } from './document.ts';
import type { JsonObject } from './json.ts';
import { CLASS_PARENTS } from './schema-facts.generated.ts';

const PROFILES = [
  'ai',
  'build',
  'core',
  'dataset',
  'expandedlicensing',
  'extension',
  'security',
  'simplelicensing',
  'software',
] as const;

export type ProfileId = (typeof PROFILES)[number];

export type TypeFamily =
  | 'software'
  | 'security'
  | 'license'
  | 'agent'
  | 'document'
  | 'ai'
  | 'dataset'
  | 'build'
  | 'extension'
  | 'core'
  | 'other';

export type NodeGroup =
  | 'primary'
  | 'file'
  | 'license'
  | 'agent'
  | 'creation'
  | 'build'
  | 'relationship'
  | 'record';

const PROFILE_FAMILY: Record<ProfileId, TypeFamily> = {
  ai: 'ai',
  build: 'build',
  core: 'core',
  dataset: 'dataset',
  expandedlicensing: 'license',
  extension: 'extension',
  security: 'security',
  simplelicensing: 'license',
  software: 'software',
};

const PROFILE_DEFAULT_GROUP: Record<ProfileId, NodeGroup> = {
  ai: 'record',
  build: 'build',
  core: 'record',
  dataset: 'record',
  expandedlicensing: 'license',
  extension: 'record',
  security: 'record',
  simplelicensing: 'license',
  software: 'record',
};

const PROFILE_RANK: Record<ProfileId, number> = {
  ai: 0,
  dataset: 1,
  build: 2,
  security: 3,
  expandedlicensing: 4,
  simplelicensing: 5,
  software: 6,
  extension: 7,
  core: 8,
};

const CLASS_GROUP: Readonly<Record<string, NodeGroup>> = {
  Agent: 'agent',
  Bom: 'primary',
  CreationInfo: 'creation',
  Relationship: 'relationship',
  SpdxDocument: 'primary',
  Tool: 'agent',
  build_Build: 'build',
  software_File: 'file',
  software_Package: 'primary',
  software_Snippet: 'file',
};

const PROFILE_NAMES = new Set<string>(PROFILES);

const classes = new Map<string, readonly string[]>(CLASS_PARENTS);

interface ClassAssignment {
  profile: ProfileId;
  family: TypeFamily;
  group: NodeGroup;
}

export function classAssignment(name: string): ClassAssignment | undefined {
  const profile = profileOf(name);
  if (!profile || !classes.has(name)) return undefined;
  const role = profile === 'core' ? coreRole(name) : undefined;
  return { profile, family: role ?? PROFILE_FAMILY[profile], group: groupOfClass(name) ?? PROFILE_DEFAULT_GROUP[profile] };
}

export function isShownOnlyClass(name: string): boolean {
  return classAssignment(name)?.profile === 'security';
}

export const CREATABLE_SECURITY_CLASS = 'security_Vulnerability';

export function isShownOnly(obj: JsonObject): boolean {
  return listedTypes(obj).some(isShownOnlyClass);
}

export function shownOnlyAt(doc: SpdxDocument, index: number): boolean {
  const obj = graphOf(doc)[index];
  return obj !== undefined && isShownOnly(obj);
}

export function typeFamily(type: string): TypeFamily {
  return classAssignment(type)?.family ?? 'other';
}

export function nodeGroup(type: string): NodeGroup {
  return classAssignment(type)?.group ?? 'record';
}

export function primaryType(obj: JsonObject): string {
  const listed = listedTypes(obj);
  if (listed.length === 0) return '';
  const known = listed.filter((name) => classes.has(name));
  const pool = known.length > 0 ? known : listed;
  const specific = pool.filter((name) => !pool.some((other) => other !== name && isAncestor(name, other)));
  specific.sort((left, right) => {
    const byRank = rankOf(left) - rankOf(right);
    if (byRank !== 0) return byRank;
    return left.localeCompare(right, 'en');
  });
  return specific[0] ?? '';
}

export function listedTypes(obj: JsonObject): string[] {
  const type = obj['type'];
  if (typeof type === 'string') return type === '' ? [] : [type];
  if (!Array.isArray(type)) return [];
  return type.filter((item): item is string => typeof item === 'string' && item !== '');
}

function rankOf(name: string): number {
  const profile = profileOf(name);
  if (!profile) return PROFILE_RANK.core + 1;
  return PROFILE_RANK[profile];
}

function profileOf(name: string): ProfileId | undefined {
  const mark = name.indexOf('_');
  if (mark > 0) {
    const head = name.slice(0, mark);
    if (isProfile(head)) return head;
    return undefined;
  }
  if (classes.has(name)) return 'core';
  return undefined;
}

function isProfile(value: string): value is ProfileId {
  return PROFILE_NAMES.has(value);
}

function coreRole(name: string): 'agent' | 'document' | undefined {
  for (const cls of classAndSuperclasses(name)) {
    if (cls === 'Agent' || cls === 'Tool') return 'agent';
    if (cls === 'SpdxDocument') return 'document';
  }
  return undefined;
}

function groupOfClass(name: string): NodeGroup | undefined {
  for (const cls of classAndSuperclasses(name)) {
    const group = CLASS_GROUP[cls];
    if (group) return group;
  }
  return undefined;
}

export function isKindOf(type: string, cls: string): boolean {
  if (!classes.has(type)) return cls === 'Element';
  return classAndSuperclasses(type).includes(cls);
}

function isAncestor(ancestor: string, descendant: string): boolean {
  if (ancestor === descendant) return false;
  return classAndSuperclasses(descendant).includes(ancestor);
}

function collectSuperclasses(name: string): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const queue = [name];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined || seen.has(current)) continue;
    seen.add(current);
    ordered.push(current);
    for (const parent of classes.get(current) ?? []) queue.push(parent);
  }
  return ordered;
}

const superclassesOfClass = new Map<string, readonly string[]>([...classes.keys()].map((name) => [name, collectSuperclasses(name)]));

export function classAndSuperclasses(name: string): readonly string[] {
  return superclassesOfClass.get(name) ?? [name];
}
