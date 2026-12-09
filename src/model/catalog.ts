import { classAssignment, isKindOf, type ProfileId } from './classify.ts';
import { modelMinCount } from './conformance.ts';
import { bareObject, type Json, type JsonObject } from './json.ts';
import { CLASS_PARENTS, CLASS_PROPERTIES, CONCRETE_CLASSES, type PropertyFact } from './schema-facts.generated.ts';

// The profiles whose element classes the edit screen creates and edits.
// Extension is left out: its classes carry no fixed properties to edit.
export const MAJOR_PROFILES = [
  'core',
  'software',
  'simplelicensing',
  'expandedlicensing',
  'ai',
  'dataset',
  'build',
  'security',
] as const satisfies readonly ProfileId[];

export type MajorProfile = (typeof MAJOR_PROFILES)[number];

export const PROFILE_TITLE: Record<MajorProfile, string> = {
  core: 'Core',
  software: 'Software',
  simplelicensing: 'Simple Licensing',
  expandedlicensing: 'Expanded Licensing',
  ai: 'AI',
  dataset: 'Dataset',
  build: 'Build',
  security: 'Security',
};

// The schema lets a document instantiate these two classes, but the
// specification gives them meaning only through its named individuals
// (NoneElement, NoAssertionElement, NoneLicense, NoAssertionLicense), which
// a document refers to by name and does not create.
export const INDIVIDUAL_ONLY_CLASSES: readonly string[] = ['IndividualElement', 'expandedlicensing_IndividualLicensingInfo'];

const INDIVIDUALS: readonly (readonly [string, readonly string[]])[] = [
  ['Element', ['NoAssertionElement', 'NoneElement']],
  ['simplelicensing_AnyLicenseInfo', ['expandedlicensing_NoAssertionLicense', 'expandedlicensing_NoneLicense']],
];

const parents = new Map<string, readonly string[]>(CLASS_PARENTS);
const ownProperties = new Map<string, readonly PropertyFact[]>(CLASS_PROPERTIES);
const majorProfiles = new Set<string>(MAJOR_PROFILES);

function isMajor(profile: ProfileId): profile is MajorProfile {
  return majorProfiles.has(profile);
}

function lineage(name: string): string[] {
  const ordered: string[] = [];
  const queue = [name];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined || ordered.includes(current)) continue;
    ordered.push(current);
    queue.push(...(parents.get(current) ?? []));
  }
  return ordered;
}

// Every Element subclass of a major profile that a document may instantiate.
export const IN_SCOPE_CLASSES: readonly string[] = CONCRETE_CLASSES.filter((name) => {
  if (INDIVIDUAL_ONLY_CLASSES.includes(name) || !lineage(name).includes('Element')) return false;
  const profile = classAssignment(name)?.profile;
  return profile !== undefined && isMajor(profile);
});

// Relationship classes are created by connecting two elements.
export const RELATIONSHIP_CLASSES: readonly string[] = IN_SCOPE_CLASSES.filter((name) => isKindOf(name, 'Relationship'));

export const PALETTE_CLASSES: readonly string[] = IN_SCOPE_CLASSES.filter((name) => !isKindOf(name, 'Relationship'));

export interface PaletteGroup {
  profile: MajorProfile;
  title: string;
  classes: readonly string[];
}

export const PALETTE_GROUPS: readonly PaletteGroup[] = MAJOR_PROFILES.map((profile) => ({
  profile,
  title: PROFILE_TITLE[profile],
  classes: PALETTE_CLASSES.filter((name) => classAssignment(name)?.profile === profile),
})).filter((group) => group.classes.length > 0);

export interface ClassField extends PropertyFact {
  owner: string;
  // The least number of values the class must carry: what the schema
  // requires or what the SPDX model sets on top of it, whichever is larger.
  least: number;
}

const fieldCache = new Map<string, readonly ClassField[]>();

// The properties the schema gives a class, its own first and then each
// ancestor's, so the most specific fields lead. A field is required when the
// schema requires it or when the SPDX model makes it mandatory for the class.
export function classFields(type: string): readonly ClassField[] {
  const known = fieldCache.get(type);
  if (known) return known;
  const fields: ClassField[] = [];
  const seen = new Set<string>();
  for (const owner of lineage(type)) {
    for (const fact of ownProperties.get(owner) ?? []) {
      if (seen.has(fact.key)) continue;
      seen.add(fact.key);
      const least = Math.max(fact.required ? 1 : 0, fact.minItems ?? 0, modelMinCount(type, fact.key));
      fields.push({ ...fact, required: least > 0, owner, least });
    }
  }
  fieldCache.set(type, fields);
  return fields;
}

const GENERIC_OWNERS = new Set(['Element', 'ElementCollection']);

// The fields that tell one class from another: everything the schema adds
// below Element and ElementCollection.
export function profileFields(type: string): readonly ClassField[] {
  return classFields(type).filter((field) => !GENERIC_OWNERS.has(field.owner));
}

export const TODO_TEXT = 'TODO';
export const TODO_IRI = 'urn:spdx:spdx3tohtml:todo';

const STRING_PLACEHOLDER: Readonly<Record<string, string>> = {
  simplelicensing_licenseExpression: 'NOASSERTION',
};

const ENUM_PLACEHOLDER: Readonly<Record<string, string>> = {
  security_decisionType: 'track',
};

const ENUM_PREFERENCE = ['noAssertion', 'none', 'other'];

export interface SkeletonOptions {
  // Answers a required reference with an element the caller has at hand,
  // such as the selected one, when it is of the wanted class.
  refer?: (cls: string) => string | undefined;
  now?: string;
  skip?: readonly string[];
}

function timestamp(): string {
  return `${new Date().toISOString().slice(0, 19)}Z`;
}

function reference(cls: string, position: number, options: SkeletonOptions): string {
  if (position === 0) {
    const offered = options.refer?.(cls);
    if (offered !== undefined) return offered;
  }
  const individuals = INDIVIDUALS.find(([name]) => name === cls)?.[1] ?? [];
  return individuals[position] ?? (position === 0 ? TODO_IRI : `${TODO_IRI}:${position + 1}`);
}

function scalar(field: PropertyFact, position: number, options: SkeletonOptions): Json | undefined {
  switch (field.kind) {
    case 'string':
      return STRING_PLACEHOLDER[field.key] ?? TODO_TEXT;
    case 'uri':
      return TODO_IRI;
    case 'dateTime':
      return options.now ?? timestamp();
    case 'number':
    case 'integer':
      return field.minimum ?? 0;
    case 'boolean':
      return false;
    case 'enum': {
      const values = field.values ?? [];
      const preset = ENUM_PLACEHOLDER[field.key];
      if (preset !== undefined && values.includes(preset)) return preset;
      return ENUM_PREFERENCE.find((value) => values.includes(value)) ?? values[0];
    }
    case 'ref':
      return reference(field.of ?? 'Element', position, options);
    case 'object':
      return undefined;
  }
}

function placeholder(field: PropertyFact, options: SkeletonOptions, count = 1): Json | undefined {
  if (!field.many) return scalar(field, 0, options);
  const items: Json[] = [];
  for (let position = 0; position < count; position += 1) {
    const item = scalar(field, position, options);
    if (item !== undefined) items.push(item);
  }
  return items;
}

// The required properties of a class with placeholder values, so that a
// newly created element passes the schema and satisfies the cardinality of
// the SPDX model before the user fills it in.
// creationInfo is left to the caller, which links it as the document does.
export function requiredSkeleton(type: string, options: SkeletonOptions = {}): JsonObject {
  const obj = bareObject();
  const skip = new Set<string>(['creationInfo', ...(options.skip ?? [])]);
  for (const field of classFields(type)) {
    if (skip.has(field.key)) continue;
    if (field.least === 0) continue;
    const value = placeholder(field, options, field.least);
    if (value !== undefined) obj[field.key] = value;
  }
  return obj;
}

// The value a field starts with when the user adds it in the inspector:
// of the right JSON kind, so the matching editor opens.
export function emptyValue(field: PropertyFact): Json {
  if (field.many) return [];
  if (field.kind === 'object') return bareObject();
  if (field.kind === 'string' || field.kind === 'uri' || field.kind === 'ref') return '';
  return scalar(field, 0, {}) ?? '';
}
