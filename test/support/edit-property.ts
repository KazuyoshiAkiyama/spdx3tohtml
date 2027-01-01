import assert from 'node:assert/strict';
import { it } from 'node:test';
import { TODO_IRI } from '../../src/model/catalog.ts';
import { isKindOf, primaryType } from '../../src/model/classify.ts';
import { elementId, graphOf, parseDocument, refIds, withGraph, type SpdxDocument } from '../../src/model/document.ts';
import type { Json, JsonObject } from '../../src/model/json.ts';
import { REFERENCE_KEYS } from '../../src/model/schema-facts.generated.ts';
import { isFetched, isValid, SAMPLES, sampleText, type Sample } from '../corpus.ts';
import { countOf, makeRandom, nextEdit, type Applied } from '../random-edits.ts';
import { indented } from '../fixture.ts';
import { checkModelConformance, validateDocument } from './validation.ts';
import { rootJson } from '../today/document.ts';
import { withNewCreationInfo } from '../today/edited-export.ts';

const STEPS = 20;
export const EXPORTED_AT = new Date('2026-02-03T04:05:06Z');

const INDIVIDUALS = new Set(['NoAssertionElement', 'NoneElement', 'SpdxOrganization', 'expandedlicensing_NoAssertionLicense', 'expandedlicensing_NoneLicense']);
const SPECIFICATION_TERM = /^https?:\/\/spdx\.org\/rdf\/[^/]+\/terms\//;
const EXPORTED = /spdx3tohtml(?:CreationInfo|-agent|-tool)/;
const EDITED = /\.edited(?:-\d+)?$/;
const LISTS = ['element', 'rootElement', 'from', 'to'];
const GROWING = ['import', 'profileConformance'];
const RENAMED_ON_EXPORT = ['SpdxDocument', 'software_Sbom'];
const REFERENCES = new Set(REFERENCE_KEYS);

function walk(value: Json, visit: (key: string, item: Json) => void): void {
  if (Array.isArray(value)) value.forEach((item) => walk(item, visit));
  else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      visit(key, item);
      walk(item, visit);
    }
  }
}

function strings(value: Json): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(strings) : [];
}

function unresolved(doc: SpdxDocument): Set<string> {
  const defined = new Set<string>(INDIVIDUALS);
  const used: [string, string][] = [];
  walk(graphOf(doc), (key, item) => {
    if (['spdxId', '@id', 'externalSpdxId'].includes(key)) strings(item).forEach((id) => defined.add(id));
    else if (REFERENCES.has(key)) (Array.isArray(item) ? item : [item]).forEach((id) => typeof id === 'string' && used.push([key, id]));
  });
  return new Set(used.filter(([, id]) => !defined.has(id) && !SPECIFICATION_TERM.test(id) && !id.startsWith(TODO_IRI)).map(([key, id]) => `${key} -> ${id}`));
}

function byIdentifier(doc: SpdxDocument, norm: (id: string) => string): Map<string, JsonObject[]> {
  const found = new Map<string, JsonObject[]>();
  for (const obj of graphOf(doc)) {
    const id = norm(elementId(obj) ?? 'no identifier');
    found.set(id, [...(found.get(id) ?? []), obj]);
  }
  return found;
}

function conformanceLines(doc: SpdxDocument, norm: (id: string) => string): Map<string, string> {
  return new Map(checkModelConformance(doc).map((line) => [`${norm(line.id ?? '')} ${line.key}`, norm(line.id ?? '')]));
}

interface Check {
  base: SpdxDocument;
  intended: SpdxDocument;
  after: SpdxDocument;
  touched: ReadonlySet<string>;
  by: 'edit' | 'delete' | 'export';
}

const same = (id: string): string => id;

function canonical(value: Json, norm: (id: string) => string, key = ''): string {
  if (typeof value === 'string') return JSON.stringify(key === 'spdxId' || key === '@id' || REFERENCES.has(key) ? norm(value) : value);
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item, norm, key)).join()}]`;
  if (typeof value !== 'object' || value === null) return String(value);
  return `{${Object.entries(value).map(([name, item]) => `${JSON.stringify(name)}:${canonical(item, norm, name)}`).sort().join()}}`;
}

export function problems({ base, intended, after, touched, by }: Check): string[] {
  const out = validateDocument(after).map((issue) => `invalid: ${issue.instancePath} ${issue.message}`);
  const allowed = unresolved(base);
  for (const ref of unresolved(after)) if (!allowed.has(ref)) out.push(`unresolved reference: ${ref}`);

  const renamable = new Set(graphOf(intended).flatMap((obj) => (RENAMED_ON_EXPORT.some((cls) => isKindOf(primaryType(obj), cls)) ? [elementId(obj) ?? ''] : [])));
  const norm = by !== 'export' ? same : (id: string): string => {
    const stem = id.replace(EDITED, '');
    return stem !== id && renamable.has(stem) ? stem : id;
  };
  const was = byIdentifier(intended, same);
  const now = byIdentifier(after, norm);

  for (const id of now.keys()) if (!was.has(id) && !(by === 'export' ? EXPORTED.test(id) : touched.has(id))) out.push(`appeared: ${id}`);

  const vanished = [...was.keys()].filter((id) => !now.has(id));
  const lostWithTheDeleted = by === 'delete' ? [...touched].filter((id) => !was.has(id)) : [];
  const lost = new Set(lostWithTheDeleted);
  const dependent = (obj: JsonObject): boolean =>
    [obj['from'], obj['to']].some((end) => refIds(end).length > 0 && refIds(end).every((id) => lost.has(id))) ||
    Object.entries(obj).some(([key, value]) => !LISTS.includes(key) && strings(value).some((text) => lost.has(text)));
  for (let more = by === 'delete'; more; ) {
    more = false;
    for (const id of vanished) {
      if (!lost.has(id) && (was.get(id) ?? []).some(dependent)) {
        lost.add(id);
        more = true;
      }
    }
  }
  for (const id of vanished) if (!lost.has(id)) out.push(`vanished: ${id}`);

  const inBase = byIdentifier(base, same);
  for (const [id, all] of was) {
    const next = now.get(id);
    if (!next) continue;
    const objs = by === 'delete' && next.length < all.length ? all.filter((obj) => !dependent(obj)) : all;
    if (next.length !== objs.length) out.push(`${id}: ${objs.length} objects became ${next.length}`);
    objs.forEach((old, at) => {
      const current = next[at];
      if (!current) return;
      const isDocument = isKindOf(primaryType(old), 'SpdxDocument');
      const exportedAgain = by === 'export' && (isDocument || !inBase.has(id));
      const skip = [...LISTS, ...(isDocument ? GROWING : []), ...(exportedAgain ? ['creationInfo'] : [])];
      const rest = (obj: JsonObject): JsonObject => Object.fromEntries(Object.entries(obj).filter(([key]) => !skip.includes(key)));
      const isShortened = by === 'delete' && old['completeness'] === 'complete' && refIds(old['to']).some((to) => lost.has(to)), expected = isShortened ? { ...old, completeness: 'incomplete' } : old;
      if (old !== current && canonical(rest(expected), same) !== canonical(rest(current), norm)) out.push(`changed: ${id}`);
      for (const key of LISTS) {
        const kept = refIds(old[key]).filter((item) => !lost.has(item));
        const listed = refIds(current[key]).map(norm);
        const own = isDocument && key === 'element' ? listed.filter((item) => was.has(item) || kept.includes(item)) : listed;
        const rerooted = by === 'delete' && key === 'rootElement' && kept.length === 0 && refIds(old[key]).length > 0 && own.every((item) => refIds(current['element']).includes(item));
        if (own.join('\n') !== kept.join('\n') && !rerooted) out.push(`${id}: ${key} is ${own.join(' ')} and not ${kept.join(' ')}`);
      }
      if (!isDocument) return;
      for (const key of GROWING) {
        const held = new Set([current[key] ?? []].flat().map((item) => canonical(item, same)));
        for (const item of [old[key] ?? []].flat()) if (!held.has(canonical(item, same))) out.push(`${id}: ${key} lost ${JSON.stringify(item)}`);
      }
    });
  }

  const onlyDocuments = (obj: JsonObject): boolean => refIds(obj['element']).every((member) => isKindOf(primaryType(now.get(norm(member))?.[0] ?? {}), 'SpdxDocument'));
  const hadNoRoot = (id: string): boolean => (was.get(id) ?? []).every((obj) => refIds(obj['rootElement']).length === 0);
  const hasNoCandidate = (id: string): boolean => (now.get(id) ?? []).every(onlyDocuments);
  const rootNotAskedFor = (line: string, id: string): boolean => line.endsWith(' rootElement') && (hadNoRoot(id) || hasNoCandidate(id));
  const lines = conformanceLines(intended, same);
  for (const [line, id] of conformanceLines(after, norm)) {
    if (!lines.has(line) && !touched.has(id) && !rootNotAskedFor(line, id)) out.push(`model conformance: ${line}`);
  }
  return out.slice(0, 10);
}

export function intendedOf(doc: SpdxDocument, { set, removed }: Pick<Applied, 'set' | 'removed'>): SpdxDocument {
  return withGraph(doc, graphOf(doc).flatMap((obj, at) => {
    if (at === removed) return [];
    if (at !== set?.at) return [obj];
    const { [set.key]: _former, ...rest } = obj;
    return [set.value === undefined ? rest : { ...rest, [set.key]: set.value }];
  }));
}

export function runCase(sample: Sample, seed: number): { log: string[]; names: string[]; text: string; found: string[] } {
  const base = parseDocument(sampleText(sample));
  const random = makeRandom(seed);
  const log: string[] = [];
  const names: string[] = [];
  const found: string[] = [];
  let doc = base;
  for (let step = 0; step < STEPS && found.length === 0; step += 1) {
    const held = rootJson(doc, graphOf(doc));
    const edit = nextEdit(doc, random);
    if (!edit) break;
    if (rootJson(doc, graphOf(doc)) !== held) found.push('the edit wrote into the document it was given');
    const { document, touched, set } = edit.applied;
    names.push(edit.name);
    log.push(`${step + 1}. ${edit.name} ${touched.join(' ')}${set ? ` ${set.key} = ${JSON.stringify(set.value)}` : ''}`);
    found.push(...problems({ base, intended: intendedOf(doc, edit.applied), after: document, touched: new Set(touched), by: edit.name === 'delete' ? 'delete' : 'edit' }));
    doc = document;
  }
  const editedExport = withNewCreationInfo(base, doc, { now: EXPORTED_AT, version: '1.0.0', renames: new Map() });
  const text = indented(editedExport?.document ?? doc);
  if (found.length === 0) found.push(...problems({ base, intended: doc, after: parseDocument(text), touched: new Set(), by: 'export' }).map((line) => `after export: ${line}`));
  return { log, names, text, found };
}

const USED = SAMPLES.filter((sample) => isValid(sample) && !isFetched(sample) && countOf(parseDocument(sampleText(sample)), 'CreationInfo') > 0);

export const FIRST = USED[0] ?? assert.fail('The corpus has no valid sample');

export function editProperty(seeds: readonly number[], file: string): void {
  for (const sample of USED) {
    for (const seed of seeds) {
      const name = `edit property: ${sample.file} seed ${seed}`;
      it(name, () => {
        const { log, found } = runCase(sample, seed);
        const again = `${file.endsWith('.heavy.test.ts') ? `EDIT_SEEDS=${seed} ` : ''}node scripts/tests.mjs --test-name-pattern='^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$' ${file}`;
        assert.deepEqual(found, [], `\n${found.join('\n')}\nedits:\n${log.join('\n')}\nrun again: ${again}\n`);
      });
    }
  }
}
