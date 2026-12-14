import assert from 'node:assert/strict';
import { it } from 'node:test';
import { TODO_IRI } from '../src/model/catalog.ts';
import { isKindOf, primaryType } from '../src/model/classify.ts';
import { checkModelConformance } from '../src/model/conformance.ts';
import { elementId, graphOf, parseDocument, refIds, serializeDocument, type SpdxDocument } from '../src/model/document.ts';
import { createElement, deleteImpact, removeElement, setProperty } from '../src/model/edit.ts';
import type { Json, JsonObject } from '../src/model/json.ts';
import { REFERENCE_KEYS } from '../src/model/schema-facts.generated.ts';
import { stampEdited } from '../src/model/stamp.ts';
import { validateDocument } from '../src/model/validate.ts';
import { isFetched, isValid, SAMPLES, sampleText, type Sample } from './corpus.ts';
import { fixture } from './fixture.ts';
import { countOf, EDITS, makeRandom, nextEdit } from './random-edits.ts';

const SEEDS = Array.from({ length: Number(process.env['EDIT_SEEDS'] ?? 8) }, (_, at) => at + 1);
const STEPS = 20;
const SAVED_AT = new Date('2026-02-03T04:05:06Z');

const INDIVIDUALS = new Set(['NoAssertionElement', 'NoneElement', 'SpdxOrganization', 'expandedlicensing_NoAssertionLicense', 'expandedlicensing_NoneLicense']);
const SPECIFICATION_TERM = /^https?:\/\/spdx\.org\/rdf\/[^/]+\/terms\//;
const STAMPED = /spdx3tohtml(?:CreationInfo|-agent|-tool)/;
const EDITED = /\.edited(?:-\d+)?$/;
const LISTS = ['element', 'rootElement', 'from', 'to'];
const OWN_LISTS = ['import', 'profileConformance', 'creationInfo'];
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

function ownedBy(doc: SpdxDocument): Map<string, JsonObject[]> {
  const found = new Map<string, JsonObject[]>();
  for (const obj of graphOf(doc)) {
    const id = elementId(obj);
    if (id !== undefined) found.set(id, [...(found.get(id) ?? []), obj]);
  }
  return found;
}

interface Check {
  base: SpdxDocument;
  before: SpdxDocument;
  after: SpdxDocument;
  touched: ReadonlySet<string>;
  gone: boolean;
}

function conformanceLines(doc: SpdxDocument, norm: (id: string) => string): Map<string, string> {
  return new Map(checkModelConformance(doc).map((line) => [`${norm(line.id ?? '')} ${line.key}`, norm(line.id ?? '')]));
}

export function problems({ base, before, after, touched, gone }: Check): string[] {
  const out = validateDocument(after).map((issue) => `invalid: ${issue.instancePath} ${issue.message}`);
  const allowed = unresolved(base);
  for (const ref of unresolved(after)) if (!allowed.has(ref)) out.push(`unresolved reference: ${ref}`);

  const renamable = new Set([...touched, ...graphOf(base).flatMap((obj) => (['SpdxDocument', 'software_Sbom'].some((cls) => isKindOf(primaryType(obj), cls)) ? [elementId(obj) ?? ''] : []))]);
  const norm = (id: string): string => {
    const stem = id.replace(EDITED, '');
    return stem !== id && renamable.has(stem) ? stem : id;
  };
  const meaning = (obj: JsonObject, skip: readonly string[]): string =>
    JSON.stringify(Object.fromEntries(Object.entries(obj).filter(([key]) => !skip.includes(key))), (_key, value: unknown) => {
      if (typeof value === 'string') return norm(value);
      return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => (left < right ? -1 : 1))) : value;
    });
  const normalized = (doc: SpdxDocument): Map<string, JsonObject[]> => new Map([...ownedBy(doc)].map(([id, objs]) => [norm(id), objs]));
  const was = normalized(before);
  const now = normalized(after);

  const vanished = [...was.keys()].filter((id) => !now.has(id));
  for (const id of now.keys()) if (!was.has(id) && !touched.has(id) && !STAMPED.test(id)) out.push(`appeared: ${id}`);

  const lost = new Set(touched);
  const dependent = (obj: JsonObject): boolean =>
    [obj['from'], obj['to']].some((end) => refIds(end).length > 0 && refIds(end).every((id) => lost.has(norm(id)))) ||
    Object.entries(obj).some(([key, value]) => !LISTS.includes(key) && strings(value).some((text) => lost.has(norm(text))));
  for (let more = gone; more; ) {
    more = false;
    for (const id of vanished) {
      if (!lost.has(id) && (was.get(id) ?? []).some(dependent)) {
        lost.add(id);
        more = true;
      }
    }
  }
  for (const id of vanished) if (!lost.has(id)) out.push(`vanished: ${id}`);

  for (const [id, all] of was) {
    const next = now.get(id);
    if (!next || touched.has(id)) continue;
    const objs = gone && next.length < all.length ? all.filter((obj) => !dependent(obj)) : all;
    if (next.length !== objs.length) out.push(`${id}: ${objs.length} objects became ${next.length}`);
    objs.forEach((old, at) => {
      const current = next[at];
      if (!current) return;
      const isDocument = isKindOf(primaryType(old), 'SpdxDocument');
      const skip = [...LISTS, ...(isDocument ? OWN_LISTS : [])];
      if (meaning(old, skip) !== meaning(current, skip)) out.push(`changed: ${id}`);
      const known = new Set(LISTS.flatMap((key) => refIds(old[key]).map(norm)));
      for (const key of LISTS) {
        const listed = new Set(refIds(current[key]).map(norm));
        for (const item of listed) if (!known.has(item) && !(isDocument && !was.has(item))) out.push(`${id}: ${key} gained ${item}`);
        for (const item of refIds(old[key]).map(norm)) if (!listed.has(item) && now.has(item)) out.push(`${id}: ${key} lost ${item}, which is still there`);
      }
      if (!isDocument) return;
      for (const key of ['import', 'profileConformance']) {
        const kept = new Set((Array.isArray(current[key]) ? current[key] : []).map((item) => JSON.stringify(item)));
        for (const item of Array.isArray(old[key]) ? old[key] : []) if (!kept.has(JSON.stringify(item))) out.push(`${id}: ${key} lost ${JSON.stringify(item)}`);
      }
    });
  }

  const lines = conformanceLines(before, norm);
  // The page asks for a root only when a delete takes the last one and a member can replace it.
  // It does not ask when every member is an SpdxDocument, or when a collection without a root gains a member.
  const unasked = (id: string): boolean => (was.get(id) ?? []).every((obj) => refIds(obj['rootElement']).length === 0) || (now.get(id) ?? []).every((obj) => refIds(obj['element']).every((member) => isKindOf(primaryType(now.get(norm(member))?.[0] ?? {}), 'SpdxDocument')));
  for (const [line, id] of conformanceLines(after, norm)) if (!lines.has(line) && !touched.has(id) && !(line.endsWith(' rootElement') && unasked(id))) out.push(`model conformance: ${line}`);
  return out.slice(0, 10);
}

function runCase(sample: Sample, seed: number): { log: string[]; text: string; found: string[] } {
  const base = parseDocument(sampleText(sample));
  const random = makeRandom(seed);
  const log: string[] = [];
  const everything = new Set<string>();
  const found: string[] = [];
  let doc = base;
  for (let step = 0; step < STEPS && found.length === 0; step += 1) {
    const edit = nextEdit(doc, random);
    if (!edit) break;
    APPLIED.set(edit.name, (APPLIED.get(edit.name) ?? 0) + 1);
    log.push(`${step + 1}. ${edit.name} ${edit.applied.touched.join(' ')}`);
    edit.applied.touched.forEach((id) => everything.add(id));
    found.push(...problems({ base, before: doc, after: edit.applied.document, touched: new Set(edit.applied.touched), gone: edit.name === 'delete' }));
    doc = edit.applied.document;
  }
  const stamp = stampEdited(base, doc, { now: SAVED_AT, version: '1.0.0' });
  const text = serializeDocument(stamp?.document ?? doc);
  if (found.length === 0) found.push(...problems({ base, before: base, after: parseDocument(text), touched: everything, gone: true }).map((line) => `after save: ${line}`));
  return { log, text, found };
}

const APPLIED = new Map<string, number>();
const USED = SAMPLES.filter((sample) => isValid(sample) && !isFetched(sample) && countOf(parseDocument(sampleText(sample)), 'CreationInfo') > 0);

for (const sample of USED) {
  for (const seed of SEEDS) {
    const name = `edit property: ${sample.file} seed ${seed}`;
    it(name, () => {
      const { log, found } = runCase(sample, seed);
      const again = `node --import ./test/register-vue.mjs --test --test-name-pattern='^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$' test/edit-property.test.ts`;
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
  for (const name of Object.keys(EDITS)) assert.ok((APPLIED.get(name) ?? 0) > 0, `The row ${name} was never applied`);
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
  assert.ok(problems({ base, before: base, after, touched: new Set([id]), gone: true }).some((line) => line.startsWith('unresolved reference')));
});

it('edit property control: an edit to an element that is not in touched is a change', () => {
  const { base, index } = control();
  const after = setProperty(base, index, 'name', 'Renamed');
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  assert.deepEqual(problems({ base, before: base, after, touched: new Set([id]), gone: false }), []);
  assert.deepEqual(problems({ base, before: base, after, touched: new Set(), gone: false }), [`changed: ${id}`]);
});

it('edit property control: a value of the wrong type is a validation issue', () => {
  const { base, index } = control();
  const id = elementId(graphOf(base)[index] ?? {}) ?? '';
  const after = setProperty(base, index, 'name', 42);
  assert.ok(problems({ base, before: base, after, touched: new Set([id]), gone: false }).some((line) => line.startsWith('invalid')));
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
