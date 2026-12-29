// Pairs of documents for the comparison: small graphs that are made to be nasty, and random edits of any document. Each comes from a seed.
import type { Json, JsonObject } from '../../src/model/json.ts';
import type { VexStatement, VexStatus } from '../../src/model/vex.ts';
import { makeRandom, type Random } from '../random-edits.ts';

export interface Pair {
  before: string;
  after: string;
  vex: readonly VexStatement[];
}

const one = <T>(random: Random, items: readonly T[]): T => random.pick(items)!;
const chance = (random: Random, percent: number): boolean => random.int(100) < percent;

const TYPES = ['software_Package', 'software_Package', 'software_Package', 'software_File', 'software_File', 'Person', 'Organization', 'Annotation', 'simplelicensing_LicenseExpression', 'expandedlicensing_CustomLicense', 'security_Vulnerability', 'software_Sbom', 'Bom', 'SpdxDocument', 'CreationInfo', 'ExternalIdentifier', 'Hash', 'x_Own', 'Unknown', ''];
const RELATIONSHIPS = ['Relationship', 'Relationship', 'Relationship', 'LifecycleScopedRelationship', 'security_VexAffectedVulnAssessmentRelationship', 'security_VexFixedVulnAssessmentRelationship', 'security_VexNotAffectedVulnAssessmentRelationship', 'security_CvssV3VulnAssessmentRelationship', 'x_Relationship'];
// Blank nodes, an id that is a name too, the empty id, and ids that mean something in the texts of the comparison.
const IDS = ['urn:a', 'urn:b', 'urn:c', 'urn:d', 'https://e.org/x/1', 'https://e.org/x/2', 'https://e.org/y#1', '_:a', '_:b', '_:c', '_:d', '_:', '', 'zlib', 'document', 'removed urn:a', 'software_Package zlib', 'urn:é', 'urn:"q"', 'a\nb', 'MIT'];
const NAMES = ['zlib', 'zlib', 'app', 'MIT', '', 'é', '\ue000', '\u{1f600}', 'a\nb', 'x "y" \\ z', '\u2028\u007f\u0001', 'urn:a', '_:a', '\ud800', 'x\udc00y', 'CVE-2024-0001'];
const PURLS = ['pkg:npm/zlib@1.0', 'pkg:npm/zlib@1.1', 'pkg:NPM/ZLIB@1.0?arch=x#src', 'PKG:///npm//zlib@1.0', 'pkg:npm/%7Alib@1%2E0', 'pkg:npm/%zz@1', 'pkg:npm/%E9@1', 'pkg:npm/zlib@%', 'pkg:npm/%C3%89@2', 'pkg:npm/É@2', 'pkg:npm/%40scope/a@b@1', 'pkg:npm/ΑΣ@1', 'pkg:npm', 'pkg:npm/zlib', 'pkg:npm/zlib?a=b@c', 'pkg:npm/a+b c@1', 'pkg:npm/%F0%9F%98%80@1', 'pkg:npm/%ED%A0%80@1', 'urn:no-purl', ''];
// JSON.stringify writes some numbers otherwise, so a string with a mark stands for each.
const NUMBERS = ['1e21', '-0', '0', '0.1', '0.10', '1', '1.0', '100', '1E2', '1e-7', '0.0000001', '123456789012345680000', '5e-324', '1e400', '-1.5', '1e400', '9007199254740993'];
const MARK = '#number:';
// JSON.stringify writes the keys 9 and 10 before the others, so they have a mark too.
const KEYS = ['summary', 'comment', 'software_primaryPurpose', 'software_packageVersion', 'x_own', 'x_é', '\ue000', '\u{1f600}', '#key:10', '#key:9', '01', 'a\nb', 'a:b', '__proto__', 'suppliedBy', 'originatedBy', 'verifiedUsing', 'subject', 'statement'];

const objectOf = (entries: Iterable<readonly [string, Json | undefined]>): JsonObject => {
  const made = Object.create(null) as JsonObject;
  for (const [key, value] of entries) if (value !== undefined) made[key] = value;
  return made;
};

function typeOf(random: Random, types: readonly string[]): Json | undefined {
  const kind = random.int(40);
  if (kind === 0) return undefined;
  if (kind === 1) return one<Json>(random, [null, 3, [], [''], { a: 1 }]);
  if (kind < 6) return Array.from({ length: 1 + random.int(3) }, () => one<Json>(random, [...types, ...types, ...TYPES, ...RELATIONSHIPS, 4]));
  return one(random, types);
}

function identifier(random: Random): JsonObject {
  return objectOf([
    ['type', chance(random, 90) ? 'ExternalIdentifier' : undefined],
    ...(chance(random, 20) ? [[one(random, ['@id', 'spdxId']), one(random, IDS)] as const] : []),
    ['externalIdentifierType', one<Json>(random, ['packageUrl', 'purl', 'cve', 'cpe23', 5])],
    ['identifier', one<Json>(random, [...PURLS, ...NAMES, 'CVE-2024-0001', 7])],
  ]);
}

function valueOf(random: Random, depth = 0): Json {
  const kind = random.int(depth > 2 ? 9 : 14);
  if (kind < 3) return one(random, IDS);
  if (kind < 5) return one(random, NAMES);
  if (kind < 6) return `${MARK}${one(random, NUMBERS)}`;
  if (kind < 7) return one<Json>(random, [true, false, null]);
  if (kind < 9) return objectOf([[one(random, ['@id', '@id', 'spdxId']), one(random, IDS)]]);
  if (kind < 11) return Array.from({ length: random.int(4) }, () => valueOf(random, depth + 1));
  return objectOf([
    ['type', typeOf(random, TYPES)],
    ...(chance(random, 30) ? [[one(random, ['@id', 'spdxId']), one<Json>(random, [...IDS, 3])] as const] : []),
    ...Array.from({ length: random.int(3) }, () => [one(random, [...KEYS, 'name', 'creationInfo']), valueOf(random, depth + 1)] as const),
  ]);
}

// A value alone, or a list of some.
const some = (random: Random, value: () => Json): Json => (chance(random, 40) ? value() : Array.from({ length: random.int(4) }, value));
const reference = (random: Random) => (): Json => (chance(random, 85) ? one(random, IDS) : objectOf([['@id', one(random, IDS)]]));

function element(random: Random): JsonObject {
  const idKey = one(random, ['spdxId', 'spdxId', 'spdxId', 'spdxId', '@id']), isRelationship = chance(random, 35);
  const type = typeOf(random, isRelationship ? RELATIONSHIPS : TYPES);
  const optional = (percent: number, key: string, value: () => Json): readonly (readonly [string, Json])[] => (chance(random, percent) ? [[key, value()]] : []);
  const entries: (readonly [string, Json | undefined])[] = [
    ['type', type],
    ...optional(92, idKey, () => one<Json>(random, IDS)),
    ...optional(4, '@id', () => one<Json>(random, [...IDS, 5])),
    ...optional(30, 'creationInfo', () => one<Json>(random, ['_:a', '_:b'])),
    ...optional(isRelationship ? 10 : 60, 'name', () => one<Json>(random, [...NAMES, 3])),
    ...(isRelationship ? [
      ...optional(95, 'from', () => (chance(random, 70) ? one(random, IDS) : some(random, reference(random)))),
      ...optional(95, 'relationshipType', () => one<Json>(random, ['contains', 'contains', 'dependsOn', 'hasAssociatedVulnerability', 'hasDeclaredLicense', 'a\nb', '', 3])),
      ...optional(95, 'to', () => some(random, reference(random))),
      ...optional(10, 'security_justificationType', () => one(random, NAMES)),
      ...optional(10, 'security_score', () => `${MARK}${one(random, NUMBERS)}`),
      ...optional(10, 'security_statusNotes', () => one(random, NAMES)),
    ] : [
      ...optional(25, 'software_packageUrl', () => one<Json>(random, PURLS)),
      ...optional(25, 'externalIdentifier', () => some(random, () => (chance(random, 60) ? identifier(random) : one<Json>(random, [...IDS, null])))),
      ...optional(8, 'simplelicensing_licenseExpression', () => one<Json>(random, ['MIT', 'Apache-2.0', ''])),
      ...optional(25, 'element', () => some(random, reference(random))),
      ...optional(30, 'rootElement', () => (chance(random, 60) ? [one(random, IDS)] : some(random, reference(random)))),
    ]),
    ...Array.from({ length: random.int(3) }, () => [one(random, KEYS), valueOf(random)] as const),
  ];
  if (chance(random, 20)) entries.reverse();
  return objectOf(entries);
}

const copyOf = <T extends Json>(value: T): T => {
  if (Array.isArray(value)) return value.map(copyOf) as T;
  return (typeof value === 'object' && value !== null ? objectOf(Object.keys(value).map((key) => [key, copyOf(value[key]!)])) : value) as T;
};

function mapStrings(value: Json, map: (text: string) => string): Json {
  if (typeof value === 'string') return map(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
  return typeof value === 'object' && value !== null ? objectOf(Object.keys(value).map((key) => [key, mapStrings(value[key]!, map)])) : value;
}

const idOf = (obj: JsonObject): string | undefined => [obj['spdxId'], obj['@id']].find((id): id is string => typeof id === 'string');

// Equal elements, each with an equal neighbour, under the same element.
function twins(random: Random): JsonObject[] {
  const count = 2 + random.int(4), hub = one(random, IDS), type = one(random, TYPES), name = chance(random, 60) ? 'twin' : undefined;
  return Array.from({ length: count }, (_, at) => {
    const [twin, neighbour] = [`urn:twin:${at}`, chance(random, 70) ? `urn:near:${at}` : 'urn:near:0'];
    return [
      objectOf([['type', type], ['spdxId', twin], ['name', name]]),
      objectOf([['type', 'software_File'], ['spdxId', neighbour], ['name', chance(random, 80) ? name : 'other']]),
      objectOf([['type', 'Relationship'], ['spdxId', `urn:r:${at}`], ['from', twin], ['to', [neighbour]], ['relationshipType', 'contains']]),
      objectOf([['type', 'Relationship'], ['spdxId', `_:r${at}`], ['from', hub], ['to', [twin]], ['relationshipType', 'contains']]),
    ];
  }).flat();
}

function shuffle<T>(random: Random, items: T[]): T[] {
  for (let at = items.length - 1; at > 0; at--) {
    const other = random.int(at + 1);
    [items[at], items[other]] = [items[other]!, items[at]!];
  }
  return items;
}

// Edits as programs and people make them, and some that nobody makes.
export function edited(graph: readonly JsonObject[], random: Random, count = 1 + random.int(8)): JsonObject[] {
  let now = graph.map(copyOf);
  const newId = (): string => one(random, [`urn:new:${random.int(20)}`, one(random, IDS), idOf(random.pick(now) ?? {}) ?? '_:new']);
  const renamed = (of: ReadonlyMap<string, string>): void => { now = now.map((obj) => mapStrings(obj, (text) => of.get(text) ?? text) as JsonObject); };
  for (let i = 0; i < count; i++) {
    const at = random.int(now.length), obj = now[at], key = obj && random.pick(Object.keys(obj));
    switch (random.int(15)) {
      case 0: now.splice(at, 1); break;
      case 1: now.splice(at, 0, element(random)); break;
      case 2: if (obj) now.push(copyOf(obj)); break;
      case 3: if (obj && key !== undefined) delete obj[key]; break;
      case 4: if (obj && key !== undefined) obj[key] = valueOf(random); break;
      case 5: if (obj) obj[one(random, KEYS)] = valueOf(random); break;
      case 6: if (obj) obj['name'] = one(random, NAMES); break;
      // Every new version of some tools has other ids.
      case 7: renamed(new Map(now.flatMap((other, place) => { const id = idOf(other); return id === undefined || chance(random, 30) ? [] : [[id, id.startsWith('_:') ? `_:n${place}` : `urn:fresh:${place}`]]; }))); break;
      case 8: { const id = idOf(obj ?? {}); if (id !== undefined) renamed(new Map([[id, newId()]])); break; }
      // Two elements change their ids with each other, but not what names them.
      case 9: { const other = random.pick(now), [a, b] = [idOf(obj ?? {}), idOf(other ?? {})]; if (obj && other && a !== undefined && b !== undefined) { obj['spdxId'] = b; other['spdxId'] = a; } break; }
      case 10: shuffle(random, now); break;
      case 11: { const list = obj && key !== undefined ? obj[key] : undefined; if (Array.isArray(list)) { shuffle(random, list); if (chance(random, 50)) list.pop(); if (chance(random, 30)) list.push(newId()); } break; }
      case 12: { const from = random.pick(now), to = random.pick(now); now.push(objectOf([['type', 'Relationship'], ['spdxId', newId()], ['from', idOf(from ?? {}) ?? ''], ['to', [idOf(to ?? {}) ?? '']], ['relationshipType', one(random, ['contains', 'dependsOn'])]])); break; }
      case 13: if (obj) obj[one(random, ['software_packageVersion', 'software_primaryPurpose', 'software_packageUrl'])] = one(random, [...PURLS, '1.0', '2.0', 'library']); break;
      case 14: if (obj && typeof obj['from'] === 'string') obj['from'] = newId(); break;
    }
  }
  return now;
}

const STATUSES: readonly VexStatus[] = ['affected', 'under_investigation', 'fixed', 'not_affected'];
const statements = (random: Random): VexStatement[] => Array.from({ length: random.int(4) }, (_, at) => ({
  source: `source ${at}`, vulnerability: one(random, ['CVE-2024-0001', 'zlib', 'GHSA-1']), aliases: chance(random, 30) ? ['CVE-2024-0002', 'app'] : [], status: one(random, STATUSES),
  products: Array.from({ length: random.int(3) }, () => { const purl = one(random, PURLS); return { label: purl, purls: [purl] }; }), justification: chance(random, 30) ? 'because' : '', impact: '', ...(chance(random, 30) ? { notes: 'a', action: 'b' } : { notes: '', action: '' }), time: '',
}));

export const textOf = (graph: readonly JsonObject[], root: object = { '@context': 'c' }): string => JSON.stringify({ ...root, '@graph': graph }).replace(/"#number:([^"]*)"/g, '$1').replaceAll('"#key:', '"');

function withFreshIds(graph: readonly JsonObject[]): JsonObject[] {
  const ids = new Map(graph.flatMap((obj, at) => { const id = idOf(obj); return id === undefined ? [] : [[id, id.startsWith('_:') ? `_:n${at}` : `urn:n${at}`] as const]; }));
  return graph.map((obj) => mapStrings(obj, (text) => ids.get(text) ?? text) as JsonObject);
}

type Graphs = readonly [readonly JsonObject[], readonly JsonObject[]];

// Any elements at all.
function anyGraphs(random: Random): Graphs {
  const graph = (): JsonObject[] => {
    const made = Array.from({ length: random.int(14) }, () => element(random));
    return shuffle(random, chance(random, 35) ? [...made, ...twins(random)] : made);
  };
  const before = graph(), after = chance(random, 85) ? edited(before, random) : graph();
  return chance(random, 50) ? [before, after] : [after, before];
}

// Elements that look alike and hold others that look alike, with other ids and in another order in the new document. Which one is the partner of which shows only in their relationships.
function clusters(random: Random): Graphs {
  const graph: JsonObject[] = [], hubName = one(random, ['hub', undefined]), memberName = one(random, ['twin', undefined]), nearName = one(random, ['near', 'twin', undefined]), blank = chance(random, 50);
  const add = (type: string, name: string | undefined, more: JsonObject = {}): string => {
    const id = `urn:o${graph.length}`;
    graph.push(objectOf([['type', type], ['spdxId', id], ['name', name], ...Object.entries(more)]));
    return id;
  };
  const join = (from: string, to: string[]): void => { graph.push(objectOf([['type', 'Relationship'], ['spdxId', blank ? `_:o${graph.length}` : `urn:o${graph.length}`], ['relationshipType', 'contains'], ['from', from], ['to', to]])); };
  const shared: string[] = [], shares = chance(random, 40);
  const known = (percent: number): string | undefined => (shares && shared.length > 0 && chance(random, percent) ? one(random, shared) : undefined);
  for (let hubs = 1 + random.int(2); hubs > 0; hubs--) {
    // What each member holds, by its summary. The common one is the same for all members of the hub. The same again under another hub gives elements that nothing but their places tells apart.
    const held = Array.from({ length: 1 + random.int(4) }, () => ({ byProperty: chance(random, 30), atOnce: chance(random, 50), near: Array.from({ length: random.int(3) }, () => one(random, ['common', 'common', 'x', undefined, undefined, undefined])) }));
    const [byProperty, atOnce] = [chance(random, 30), chance(random, 50)];
    for (let times = 1 + random.int(3); times > 0; times--) {
      let common: string | undefined;
      const members = held.map((of) => {
        const again = known(20);
        if (again !== undefined) return again;
        const near = of.near.map((summary) => (summary === 'common' ? common ??= add('software_File', nearName) : known(15) ?? add('software_File', nearName, objectOf([['summary', summary]]))));
        const member = add('software_File', memberName, near.length > 0 && of.byProperty ? { originatedBy: near } : {});
        if (of.atOnce) join(member, near);
        else for (const id of near) join(member, [id]);
        shared.push(member, ...near);
        return member;
      });
      const hub = add('software_Package', hubName, byProperty ? { suppliedBy: members } : {});
      if (atOnce) join(hub, members);
      else for (const id of members) join(hub, [id]);
    }
  }
  const after = shuffle(random, withFreshIds(graph));
  return [graph, chance(random, 50) ? after : edited(after, random, 1 + random.int(2))];
}

// Values without an identity that name each other in rings and in chains, some longer than the limit.
function rings(random: Random): Graphs {
  const type = one(random, ['x_Own', 'Hash', 'Relationship', 'ExternalIdentifier']), names = one(random, [['a', 'b', 'c'], [undefined, undefined, undefined]]);
  const graph = (): JsonObject[] => names.flatMap((name, at) => {
    const length = 1 + random.int(9), first = random.int(length), end = one(random, ['ring', 'ring', '_:', 'end']), key = type === 'Relationship' ? 'to' : 'subject';
    const next = (place: number): string => (place + 1 < length ? `_:${at}-${place + 1}` : end === 'ring' ? `_:${at}-${first}` : end);
    return [
      objectOf([['type', 'software_Package'], ['spdxId', `urn:${at}`], ['name', name], ['x_own', `_:${at}-0`]]),
      ...Array.from({ length }, (_, place) => objectOf([['type', type], ['@id', `_:${at}-${place}`], [key, next(place)], ...(chance(random, 10) ? [['from', `urn:${at}`]] as const : [])])),
    ];
  });
  const [before, after] = [graph(), graph()];
  return [before, chance(random, 50) ? withFreshIds(after) : after];
}

// Elements that keep their ids, or packages that only their package URLs join, with values whose names have an order of their own.
function values(random: Random): Graphs {
  const byPurl = chance(random, 50), count = 1 + random.int(4);
  const graph = (name: string): JsonObject[] => Array.from({ length: count }, (_, at) => {
    const own = (): Json => objectOf([['type', 'x_Own'], ...shuffle(random, [...KEYS]).slice(0, random.int(6)).map((key) => [key, one<Json>(random, ['v', 'w', `${MARK}${one(random, NUMBERS)}`, null, []])] as const)]);
    return objectOf([
      ['type', 'software_Package'], ['spdxId', byPurl ? `urn:${name}${at}` : `urn:${at}`], ['name', `${name}${at}`],
      ...(byPurl ? [['software_packageUrl', one(random, PURLS)]] as const : []),
      ...shuffle(random, [...KEYS]).slice(0, random.int(6)).map((key) => [key, some(random, chance(random, 60) ? own : () => valueOf(random))] as const),
    ]);
  });
  return [graph('old'), graph(byPurl || chance(random, 30) ? 'new' : 'old')];
}

export function nastyPair(seed: number): Pair {
  const random = makeRandom(seed), [before, after] = one(random, [anyGraphs, anyGraphs, clusters, rings, values])(random);
  return { before: textOf(before), after: textOf(after), vex: chance(random, 40) ? statements(random) : [] };
}

export function editedPair(text: string, seed: number): Pair {
  const random = makeRandom(seed), { '@graph': graph, ...root } = JSON.parse(text) as { '@graph': JsonObject[] };
  const after = edited(graph, random, 5 + random.int(Math.min(200, 10 + graph.length)));
  return { before: text, after: textOf(after, root), vex: chance(random, 30) ? statements(random) : [] };
}
