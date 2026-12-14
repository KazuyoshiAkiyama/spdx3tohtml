import assert from 'node:assert/strict';
import { it } from 'node:test';
import { TODO_IRI } from '../src/model/catalog.ts';
import { isKindOf, primaryType } from '../src/model/classify.ts';
import { checkModelConformance } from '../src/model/conformance.ts';
import { elementId, graphOf, parseDocument, refIds, serializeDocument, withGraph, type SpdxDocument } from '../src/model/document.ts';
import { createElement, deleteImpact, removeElement, setProperty } from '../src/model/edit.ts';
import type { Json, JsonObject } from '../src/model/json.ts';
import { REFERENCE_KEYS } from '../src/model/schema-facts.generated.ts';
import { stampEdited } from '../src/model/stamp.ts';
import { validateDocument } from '../src/model/validate.ts';
import { isFetched, isValid, SAMPLES, sampleText, type Sample } from './corpus.ts';
import { fixture } from './fixture.ts';
import { countOf, EDITS, makeRandom, nextEdit, type Applied } from './random-edits.ts';

const SEEDS = Array.from({ length: Number(process.env['EDIT_SEEDS'] ?? 8) }, (_, at) => at + 1);
const STEPS = 20;
const SAVED_AT = new Date('2026-02-03T04:05:06Z');

const INDIVIDUALS = new Set(['NoAssertionElement', 'NoneElement', 'SpdxOrganization', 'expandedlicensing_NoAssertionLicense', 'expandedlicensing_NoneLicense']);
const SPECIFICATION_TERM = /^https?:\/\/spdx\.org\/rdf\/[^/]+\/terms\//;
const STAMPED = /spdx3tohtml(?:CreationInfo|-agent|-tool)/;
const EDITED = /\.edited(?:-\d+)?$/;
const LISTS = ['element', 'rootElement', 'from', 'to'];
const GROWING = ['import', 'profileConformance'];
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

// A reference that nothing in the document, the import maps or the specification defines.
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
  // The document that the edit should give, apart from what a delete takes with it and what the SpdxDocument gains.
  expected: SpdxDocument;
  after: SpdxDocument;
  touched: ReadonlySet<string>;
  by: 'edit' | 'delete' | 'save';
}

const same = (id: string): string => id;

function canonical(value: Json, norm: (id: string) => string, key = ''): string {
  if (typeof value === 'string') return JSON.stringify(key === 'spdxId' || key === '@id' || REFERENCES.has(key) ? norm(value) : value);
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item, norm, key)).join()}]`;
  if (typeof value !== 'object' || value === null) return String(value);
  return `{${Object.entries(value).map(([name, item]) => `${JSON.stringify(name)}:${canonical(item, norm, name)}`).sort().join()}}`;
}

function problems({ base, expected, after, touched, by }: Check): string[] {
  const out = validateDocument(after).map((issue) => `invalid: ${issue.instancePath} ${issue.message}`);
  const allowed = unresolved(base);
  for (const ref of unresolved(after)) if (!allowed.has(ref)) out.push(`unresolved reference: ${ref}`);

  // A save renames the SpdxDocument and each software_Sbom, and nothing else.
  const renamable = new Set(graphOf(expected).flatMap((obj) => (['SpdxDocument', 'software_Sbom'].some((cls) => isKindOf(primaryType(obj), cls)) ? [elementId(obj) ?? ''] : [])));
  const norm = by !== 'save' ? same : (id: string): string => {
    const stem = id.replace(EDITED, '');
    return stem !== id && renamable.has(stem) ? stem : id;
  };
  const was = byIdentifier(expected, same);
  const now = byIdentifier(after, norm);

  for (const id of now.keys()) if (!was.has(id) && !(by === 'save' ? STAMPED.test(id) : touched.has(id))) out.push(`appeared: ${id}`);

  const vanished = [...was.keys()].filter((id) => !now.has(id));
  // An identifier that a second object shares is still there after a delete of the first.
  const lost = new Set(by === 'delete' ? [...touched].filter((id) => !was.has(id)) : []);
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
      const restamped = by === 'save' && (isDocument || !inBase.has(id)) && renamable.size > 0;
      const skip = [...LISTS, ...(isDocument ? GROWING : []), ...(restamped ? ['creationInfo'] : [])];
      const rest = (obj: JsonObject): JsonObject => Object.fromEntries(Object.entries(obj).filter(([key]) => !skip.includes(key)));
      if (canonical(rest(old), same) !== canonical(rest(current), norm)) out.push(`changed: ${id}`);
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
  // The page asks for a root only when a delete takes the last one and a member can replace it.
  const hadNoRoot = (id: string): boolean => (was.get(id) ?? []).every((obj) => refIds(obj['rootElement']).length === 0);
  const hasNoCandidate = (id: string): boolean => (now.get(id) ?? []).every(onlyDocuments);
  const lines = conformanceLines(expected, same);
  for (const [line, id] of conformanceLines(after, norm)) {
    if (!lines.has(line) && !touched.has(id) && !(line.endsWith(' rootElement') && (hadNoRoot(id) || hasNoCandidate(id)))) out.push(`model conformance: ${line}`);
  }
  return out.slice(0, 10);
}

function expectedOf(doc: SpdxDocument, { set, removed }: Pick<Applied, 'set' | 'removed'>): SpdxDocument {
  return withGraph(doc, graphOf(doc).flatMap((obj, at) => {
    if (at === removed) return [];
    if (at !== set?.at) return [obj];
    const { [set.key]: _former, ...rest } = obj;
    return [set.value === undefined ? rest : { ...rest, [set.key]: set.value }];
  }));
}

function runCase(sample: Sample, seed: number): { log: string[]; names: string[]; text: string; found: string[] } {
  const base = parseDocument(sampleText(sample));
  const random = makeRandom(seed);
  const log: string[] = [];
  const names: string[] = [];
  const found: string[] = [];
  let doc = base;
  for (let step = 0; step < STEPS && found.length === 0; step += 1) {
    const edit = nextEdit(doc, random);
    if (!edit) break;
    const { document, touched, set } = edit.applied;
    names.push(edit.name);
    log.push(`${step + 1}. ${edit.name} ${touched.join(' ')}${set ? ` ${set.key} = ${JSON.stringify(set.value)}` : ''}`);
    found.push(...problems({ base, expected: expectedOf(doc, edit.applied), after: document, touched: new Set(touched), by: edit.name === 'delete' ? 'delete' : 'edit' }));
    doc = document;
  }
  const stamp = stampEdited(base, doc, { now: SAVED_AT, version: '1.0.0' });
  const text = serializeDocument(stamp?.document ?? doc);
  if (found.length === 0) found.push(...problems({ base, expected: doc, after: parseDocument(text), touched: new Set(), by: 'save' }).map((line) => `after save: ${line}`));
  return { log, names, text, found };
}

const USED = SAMPLES.filter((sample) => isValid(sample) && !isFetched(sample) && countOf(parseDocument(sampleText(sample)), 'CreationInfo') > 0);

it('edit property: there are seeds and samples to run', () => {
  assert.ok(SEEDS.length > 0 && USED.length > 0);
});

for (const sample of USED) {
  for (const seed of SEEDS) {
    const name = `edit property: ${sample.file} seed ${seed}`;
    it(name, () => {
      const { log, found } = runCase(sample, seed);
      const again = `EDIT_SEEDS=${seed} node --import ./test/register-vue.mjs --test --test-name-pattern='^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$' test/edit-property.test.ts`;
      assert.deepEqual(found, [], `\n${found.join('\n')}\nedits:\n${log.join('\n')}\nrun again: ${again}\n`);
    });
  }
}

const FIRST = USED[0] ?? assert.fail('The corpus has no valid sample');

it('edit property: one seed gives one saved text, and two seeds give two', () => {
  assert.equal(runCase(FIRST, 1).text, runCase(FIRST, 1).text);
  assert.notEqual(runCase(FIRST, 1).text, runCase(FIRST, 2).text);
});

it('edit property: every row of EDITS is applied', () => {
  const used = new Set(Array.from({ length: 8 }, (_, at) => runCase(FIRST, at + 1).names).flat());
  assert.deepEqual(Object.keys(EDITS).filter((name) => !used.has(name)), []);
});

function control(): { base: SpdxDocument; index: number } {
  const base = parseDocument(fixture('agl-base-files.spdx.json'));
  const index = graphOf(base).findIndex((obj) => typeof obj['name'] === 'string' && typeof obj['spdxId'] === 'string');
  return { base, index };
}

it('edit property control: removing a referenced element is an unresolved reference', () => {
  const { base } = control();
  const relationship = graphOf(base).find((obj) => typeof obj['from'] === 'string' && obj['type'] === 'Relationship');
  const index = graphOf(base).findIndex((obj) => elementId(obj) === relationship?.['from']);
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const after = removeElement(base, index);
  assert.ok(problems({ base, expected: expectedOf(base, { removed: index }), after, touched: new Set([id]), by: 'delete' }).some((line) => line.startsWith('unresolved reference')));
});

it('edit property control: a value that the edit did not write is a change', () => {
  const { base, index } = control();
  const after = setProperty(base, index, 'name', 'Renamed');
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const expected = expectedOf(base, { set: { at: index, key: 'name', value: 'Renamed' } });
  assert.deepEqual(problems({ base, expected, after, touched: new Set([id]), by: 'edit' }), []);
  assert.deepEqual(problems({ base, expected: base, after, touched: new Set([id]), by: 'edit' }), [`changed: ${id}`]);
});

it('edit property control: a value of the wrong type is a validation issue', () => {
  const { base, index } = control();
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const after = setProperty(base, index, 'name', 42);
  assert.ok(problems({ base, expected: base, after, touched: new Set([id]), by: 'edit' }).some((line) => line.startsWith('invalid')));
});

it('edit property: an element created in a document without a CreationInfo is valid', { todo: 'createElement finds no CreationInfo to name, and the schema requires one' }, () => {
  assert.deepEqual(validateDocument(createElement(parseDocument(fixture('corpus/synthetic/empty-graph.json')), { type: 'Person', name: 'Ann' })), []);
});

it('edit property: a delete of the SpdxDocument names the references that its import map covers', { todo: 'the delete dialog counts references to the deleted element only' }, () => {
  const base = parseDocument(fixture('agl-base-files.spdx.json'));
  const mapped = setProperty(base, graphOf(base).findIndex((obj) => obj['type'] === 'software_Package'), 'suppliedBy', 'https://example.org/outside');
  const at = graphOf(mapped).findIndex((obj) => obj['type'] === 'SpdxDocument');
  assert.ok(deleteImpact(mapped, at).properties > 0);
});

it('edit property: a save renames references to the SpdxDocument and leaves equal text in other properties alone', { todo: 'stampEdited renames every string that equals the identifier' }, () => {
  const id = 'https://example.org/sbom.json';
  const read = parseDocument(fixture('corpus/synthetic/unusual-values.json').replaceAll('urn:corpus:doc', id));
  const at = graphOf(read).findIndex((obj) => obj['spdxId'] === 'urn:corpus:a');
  const doc = setProperty(read, at, 'comment', id);
  const saved = stampEdited(read, doc, { now: SAVED_AT, version: '1.0.0' })?.document ?? doc;
  assert.equal(graphOf(saved)[at]?.['comment'], id);
});
