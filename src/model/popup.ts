import { profileFields } from './catalog.ts';
import { primaryType, typeFamily, type TypeFamily } from './classify.ts';
import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from './document.ts';
import { documentIndex, firstById, referenceOf, valueNode, type DocumentIndex, type ElementSource } from './index.ts';
import { isNode, str, type Json, type JsonObject } from './json.ts';
import { eachReferrer, relationshipsOf } from './links.ts';
import { individualLabel } from './presentation.ts';
import { EDGE_PROPERTY_KEYS } from './query.ts';
import { nodeLabel } from './tabs.ts';

export interface PopupLine {
  key: string;
  text: string;
  title: string;
}

export interface PopupRelationship {
  direction: 'in' | 'out';
  type: string;
  count: number;
  text: string;
}

export interface PopupModel {
  title: string;
  type: string;
  family: TypeFamily;
  core: PopupLine[];
  creation: PopupLine[];
  relations: PopupRelationship[];
  rest: PopupLine[];
}

export function popupModel(doc: SpdxDocument, position: number): PopupModel | undefined {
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
    rest.push(line(key, formatPopupValue(value)));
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
  lines.push(line(key, formatPopupValue(value)));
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
    const entry = isNode(item) ? item : {};
    const entryKey = str(entry, 'key');
    const entryValue = entry['value'];
    lines.push(line(key, entryKey === '' || entryValue === undefined ? formatPopupValue(item) : `${entryKey}: ${formatPopupValue(entryValue)}`));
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
  const touching = relationshipsOf(graph, id);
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

function heldItems(graph: DocumentIndex, obj: JsonObject, key: string): Json[] {
  const value = obj[key];
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).map((written) => {
    const id = referenceOf(written);
    return (id === undefined ? undefined : valueNode(graph, id)) ?? written;
  });
}

function checksumLines(graph: DocumentIndex, obj: JsonObject, key: string): PopupLine[] {
  const lines: PopupLine[] = [];
  for (const item of heldItems(graph, obj, key)) {
    const held = isNode(item) ? item : {};
    const algorithm = str(held, 'algorithm');
    const hash = hashValue(held);
    if (algorithm === '' || hash === undefined) {
      lines.push(line(key, formatPopupValue(item)));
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
  const lines: PopupLine[] = [];
  for (const item of heldItems(graph, obj, key)) {
    const held = isNode(item) ? item : {};
    const kind = str(held, 'externalIdentifierType');
    const identifier = str(held, 'identifier');
    lines.push(line(key, kind === '' || identifier === '' ? formatPopupValue(item) : `${kind}: ${identifier}`));
  }
  return lines;
}

function creationLines(graph: DocumentIndex, obj: JsonObject): PopupLine[] {
  const value = obj['creationInfo'];
  let info: JsonObject | undefined;
  if (isNode(value)) info = value;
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

export function relationLines(source: ElementSource, obj: JsonObject): PopupRelationship[] {
  const id = elementId(obj);
  if (!id) return [];
  const outgoing = new Map<string, number>();
  const incoming = new Map<string, number>();
  const outgoingOrder: string[] = [];
  const incomingOrder: string[] = [];
  for (const { type, from, to } of relationsOf(source, id)) {
    if (from.includes(id)) addCount(outgoing, outgoingOrder, type, to.length);
    if (to.includes(id)) addCount(incoming, incomingOrder, type, from.length);
  }
  const relations: PopupRelationship[] = [];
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

function relationsOf(source: ElementSource, id: string): { type: string; from: string[]; to: string[] }[] {
  return relationshipsOf(source, id).flatMap((position) => {
    const item = source.at(position);
    const type = item?.['relationshipType'];
    return item && typeof type === 'string' && type !== '' ? [{ type, ...endpoints(item) }] : [];
  });
}

const RELATED_LIST_LIMIT = 50;

interface RelatedElement {
  index: number;
  type: string;
  name: string;
}

export interface RelatedList {
  listed: readonly RelatedElement[];
  total: number;
}

export type RelatedKind = 'referencedBy' | 'references';

export function relatedOf(source: ElementSource, position: number, kind: RelatedKind): RelatedList {
  const listed: RelatedElement[] = [];
  let total = 0;
  const obj = source.at(position);
  const id = obj ? elementId(obj) : undefined;
  if (!obj || id === undefined) return { listed, total };
  const seen = new Set<string>();
  const take = (index: number, type: string): void => {
    const relative = source.at(index);
    if (!relative || index === position || isRelationship(relative) || seen.has(`${index} ${type}`)) return;
    total += 1;
    if (listed.length < RELATED_LIST_LIMIT) listed.push({ index, type, name: nodeLabel(relative) });
  };
  const takeId = (ref: string, type: string): void => {
    const index = source.first(ref);
    if (index === undefined) return;
    take(index, type);
    seen.add(`${index} ${type}`);
  };
  const [near, far] = kind === 'referencedBy' ? (['to', 'from'] as const) : (['from', 'to'] as const);
  for (const relation of relationsOf(source, id)) {
    if (relation[near].includes(id)) for (const end of relation[far]) takeId(end, relation.type);
  }
  if (kind === 'references') {
    for (const key of EDGE_PROPERTY_KEYS) for (const ref of refIds(obj[key])) takeId(ref, key);
    return { listed, total };
  }
  // Each referrer comes once for a key, so seen does not grow with them: every element of a document may refer to one id.
  eachReferrer(source, id, (at, key) => {
    if (EDGE_PROPERTY_KEYS.some((linkKey) => linkKey === key) && refIds(source.at(at)?.[key]).includes(id)) take(at, key);
  });
  return { listed, total };
}

function addCount(counts: Map<string, number>, order: string[], type: string, amount: number): void {
  if (amount <= 0) return;
  if (!counts.has(type)) order.push(type);
  counts.set(type, (counts.get(type) ?? 0) + amount);
}

function resolveName(graph: DocumentIndex, id: string): string | undefined {
  const found = firstById(graph, id);
  return found && nodeLabel(found);
}

function formatPopupValue(value: Json): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return String(value);
  return JSON.stringify(value);
}
