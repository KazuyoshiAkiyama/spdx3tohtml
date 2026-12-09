import schemaJson from '../../schema/spdx-json-schema-3.0.1.json' with { type: 'json' };
import type { JsonObject } from './json.ts';

export const PROFILES = [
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

export type NodeTier =
  | 'primary'
  | 'file'
  | 'license'
  | 'agent'
  | 'creation'
  | 'build'
  | 'relationship'
  | 'record';

export const PROFILE_FAMILY: Record<ProfileId, TypeFamily> = {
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

export const PROFILE_DEFAULT_TIER: Record<ProfileId, NodeTier> = {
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

const TIER_ANCHOR: Readonly<Record<string, NodeTier>> = {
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

interface ClassRecord {
  parents: readonly string[];
}

const classes = readInventory(schemaJson);

export function schemaClassNames(): string[] {
  return [...classes.keys()].sort((left, right) => left.localeCompare(right, 'en'));
}

export interface ClassAssignment {
  name: string;
  profile: ProfileId;
  family: TypeFamily;
  tier: NodeTier;
  familyFrom: 'profile' | 'core-role';
  tierFrom: 'anchor' | 'profile';
}

export function classAssignment(name: string): ClassAssignment | undefined {
  const profile = profileOf(name);
  if (!profile || !classes.has(name)) return undefined;
  const role = profile === 'core' ? coreRole(name) : undefined;
  const anchored = anchoredTier(name);
  return {
    name,
    profile,
    family: role ?? PROFILE_FAMILY[profile],
    tier: anchored ?? PROFILE_DEFAULT_TIER[profile],
    familyFrom: role ? 'core-role' : 'profile',
    tierFrom: anchored ? 'anchor' : 'profile',
  };
}

export function typeFamily(type: string): TypeFamily {
  return classAssignment(type)?.family ?? 'other';
}

export function nodeTier(type: string): NodeTier {
  return classAssignment(type)?.tier ?? 'record';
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

function listedTypes(obj: JsonObject): string[] {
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
  for (const cls of chain(name)) {
    if (cls === 'Agent' || cls === 'Tool') return 'agent';
    if (cls === 'SpdxDocument') return 'document';
  }
  return undefined;
}

function anchoredTier(name: string): NodeTier | undefined {
  for (const cls of chain(name)) {
    const tier = TIER_ANCHOR[cls];
    if (tier) return tier;
  }
  return undefined;
}

function isAncestor(ancestor: string, descendant: string): boolean {
  if (ancestor === descendant) return false;
  return chain(descendant).includes(ancestor);
}

function chain(name: string): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const queue = [name];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined || seen.has(current)) continue;
    seen.add(current);
    ordered.push(current);
    for (const parent of classes.get(current)?.parents ?? []) queue.push(parent);
  }
  return ordered;
}

function readInventory(schema: unknown): Map<string, ClassRecord> {
  const inventory = new Map<string, ClassRecord>();
  const defs = defsOf(schema);
  if (!defs) return inventory;
  for (const key of Object.keys(defs)) {
    if (!key.endsWith('_props')) continue;
    const name = key.slice(0, -'_props'.length);
    if (name === '') continue;
    inventory.set(name, { parents: parentNames(defs[key]) });
  }
  return inventory;
}

function parentNames(props: unknown): string[] {
  if (!isRecord(props)) return [];
  const allOf = props['allOf'];
  if (!Array.isArray(allOf)) return [];
  const parents: string[] = [];
  for (const item of allOf) {
    if (!isRecord(item)) continue;
    const ref = item['$ref'];
    if (typeof ref !== 'string' || !ref.endsWith('_props')) continue;
    const leaf = ref.slice(ref.lastIndexOf('/') + 1).replace(/_props$/, '');
    if (leaf !== '' && !parents.includes(leaf)) parents.push(leaf);
  }
  return parents;
}

function defsOf(schema: unknown): Record<string, unknown> | undefined {
  if (!isRecord(schema)) return undefined;
  const defs = schema['$defs'];
  if (!isRecord(defs)) return undefined;
  return defs;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
