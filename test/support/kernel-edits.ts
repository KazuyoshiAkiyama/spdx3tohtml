import type { Json } from '../../src/model/json.ts';
import { copiedOf, editing, legalClassesOf, legalTypesOf, readFindings, type Kernel } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import { PROTECTED } from '../../src/model/cell-edit.ts';
import { isReadOnly, primaryType } from '../../src/model/classify.ts';
import { elementId, graphOf, parseDocument, withGraph, type SpdxDocument } from '../../src/model/document.ts';
import { changesReadOnly, createElement, removeElementCascade, removeProperty, renameElement, setProperty } from '../../src/model/edit.ts';
import { copyFragment } from '../../src/model/fragment.ts';
import { documentIndex } from '../../src/model/index.ts';
import { legalRelationshipClasses, legalRelationshipTypes } from '../../src/model/relationship-rules.ts';
import { tableIndexOf } from '../../src/model/table-index.ts';
import { indented } from '../fixture.ts';
import { makeRandom } from '../random-edits.ts';
import { answersOf as answersOfKernel } from './kernel-answers.ts';
import { compareDetails } from './kernel-details.ts';
import { compareGraphs } from './kernel-graphs.ts';
import { compareViews, same } from './kernel-views.ts';
import { answersOf, nodesLeft } from './today.ts';

const idsOf = (document: SpdxDocument, id: unknown): readonly number[] => (typeof id === 'string' ? documentIndex(document).byId.get(id) ?? [] : []);

// By decision, a rename also changes the id in each object inside an element, as in {"@id": "a"} or {"spdxId": "a", "name": "x"}, which today's code leaves as it is.
function renameToday(document: SpdxDocument, index: number, key: 'spdxId' | '@id', id: string): SpdxDocument {
  const former = graphOf(document)[index]?.[key], { document: next } = renameElement(document, index, key, id, new Map());
  if (former === undefined || idsOf(document, former).some((at) => at !== index)) return next;
  const follow = (value: Json): Json => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(follow);
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, (key === '@id' || key === 'spdxId') && inner === former ? id : follow(inner)]));
  };
  // An element without such a reference stays the same object, because today's code compares elements by identity.
  return withGraph(next, graphOf(next).map((element) => { const changed = follow(element) as typeof element; return JSON.stringify(changed) === JSON.stringify(element) ? element : changed; }));
}

// editCell and setValue of src/app/edit-commands.ts. Null if the value is refused.
function setToday(document: SpdxDocument, index: number, key: string, value: Json): SpdxDocument | null {
  if (PROTECTED.has(key) && typeof value === 'string' && (value.trim() === '' || idsOf(document, value).some((at) => at !== index))) return null;
  const next = (key === 'spdxId' || key === '@id') && typeof value === 'string' ? renameToday(document, index, key, value) : setProperty(document, index, key, value);
  return changesReadOnly(document, next, index) ? null : next;
}

const KEYS = ['name', 'name', 'software_packageVersion', 'comment', 'software_copyrightText', 'software_downloadLocation', 'software_homePage', 'software_primaryPurpose', 'contentType', 'suppliedBy', 'suppliedBy', 'software_snippetFromFile', 'spdxId', 'spdxId'];
const TEXTS = ['', 'a', 'new text', 'line 1\nline 2', 'NOASSERTION', 'https://example.org/x y', 'Größe 日本', 'urn:unknown:1', '10.2'];
// Values that only the details panel gives.
const VALUES: readonly Json[] = [true, 7.5, null, [], ['a', { '@id': 'urn:unknown:4' }], { type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }, { type: 'security_Vulnerability', spdxId: 'inside' }, ''];
const SHOWN = ['software_Package', 'software_File', 'software_Snippet'];

// A small document whose elements refer to each other in every way: by few ids that several elements can have, in lists, in objects inside, to themselves, and to blank nodes. No end of a relationship stands in a list inside of a list, because the tables of the kernel count it and those of today do not.
export function tangled(seed: number): string {
  const { int, pick } = makeRandom(seed), any = <T>(items: readonly T[]): T => pick(items)!, ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'gone', '', '_:x', '_:y', '_:z'];
  const reference = (): unknown => any([any(ids), any(ids), any(ids), any(ids), { '@id': any(ids) }, { type: 'Person', spdxId: any(ids), createdBy: any(ids) }, { type: 'security_Vulnerability', name: 'inside', element: any(ids) }, null]);
  const value = (): unknown => (int(3) === 0 ? reference() : Array.from({ length: int(4) }, reference)), nested = (): unknown => [value(), [any(ids)]];
  const own = (at: number): object => any([{ spdxId: ids[at % 8] }, { spdxId: ids[at % 8] }, { spdxId: ids[at % 8] }, { spdxId: any(ids) }, { '@id': any(ids) }, { spdxId: any(ids), '@id': any(ids) }, {}]);
  const properties = ['suppliedBy', 'originatedBy', 'createdBy', 'subject', 'element', 'element', 'rootElement', 'rootElement', 'creationInfo', 'externalRef', 'x_own', 'from', 'comment'];
  const some = (): object => Object.fromEntries(Array.from({ length: int(4) }, () => { const key = any(properties); return [key, int(5) === 0 ? { creationInfo: any(ids), x_own: [any(ids)], suppliedBy: value() } : key !== 'from' && int(4) === 0 ? nested() : value()]; }));
  const element = (at: number): object => ({ type: any(['software_Package', 'software_File', 'Person', 'Bom', 'software_Sbom', 'Annotation', 'security_Vulnerability', 'x_Own', ['Person', 'x_Own']]), ...own(at), ...(int(2) === 0 && { name: `n${at}` }), ...some() });
  const relationship = (at: number): object => ({ type: any(['Relationship', 'Relationship', 'LifecycleScopedRelationship', 'security_VexFixedVulnAssessmentRelationship', ['Tool', 'x_Relationship']]), ...own(at), ...(int(8) > 0 && { from: value() }), ...(int(8) > 0 && { to: value() }), relationshipType: any(['contains', 'dependsOn', 'fixedIn', 7]), ...(int(3) === 0 && some()) });
  const info = (): object => ({ type: any(['CreationInfo', ['CreationInfo', 'x_Own']]), '@id': any(ids), created: '2026-01-01T00:00:00Z', createdBy: value(), ...(int(4) === 0 && { spdxId: any(ids) }) });
  const holder = (): object => ({ type: any(['SpdxDocument', 'SpdxDocument', ['SpdxDocument', 'x_Relationship']]), spdxId: any(['https://example.org/d/doc', 'a']), rootElement: value(), ...(int(2) === 0 && { element: [any(ids), any(ids)] }), ...(int(2) === 0 && { profileConformance: ['core'] }) });
  return JSON.stringify({ '@context': 'c', '@graph': Array.from({ length: 4 + int(14) }, (_, at) => any([element, element, element, relationship, relationship, relationship, info, holder])(at)) });
}

// What the page asks before it makes a relationship or a copy.
function compareQuestions(label: string, document: SpdxDocument, side: Kernel, nodes: readonly number[], random: (below: number) => number): void {
  const at = (): number => random(nodes.length), [source, target] = [at(), at()], places = Array.from({ length: random(5) }, at);
  same(`${label}: types from ${source} to ${target}`, legalRelationshipTypes(document, source, target), legalTypesOf(side, nodes[source]!, nodes[target]!));
  same(`${label}: classes from ${source} to ${target}`, legalRelationshipClasses(document, source, target), legalClassesOf(side, nodes[source]!, nodes[target]!));
  same(`${label}: copy of ${places}`, copyFragment(document, places), copiedOf(side, places.map((at) => nodes[at]!)));
}

// Compares random edits, undo and redo with today's code: the exported JSON, the counts and the questions before an edit after each step, the graphs after each five and after the last, and all views after each `every` steps.
export function compareEdits(name: string, text: string, { steps, every, seed }: { steps: number; every: number; seed: number }): void {
  const { int: random } = makeRandom(seed), pick = <T>(items: readonly T[]): T => items[random(items.length)]!;
  const first = parseDocument(text), side = openText(text), edits = editing(side, runThrough(readFindings(side)));
  const states = [{ document: first, nodes: graphOf(first).map((_, at) => at) }];
  let now = 0, known = states[0]!.nodes.length;
  for (let step = 0; step < steps; step++) {
    const { document, nodes } = states[now]!, graph = graphOf(document);
    const make = (document: SpdxDocument, nodes: number[]): void => { states.splice(now + 1); states.push({ document, nodes }); now++; };
    // Gives the nodes with those of the new elements, whose numbers go on, also after an undo.
    const append = (after: SpdxDocument): number[] => { const all = [...nodes, ...Array.from({ length: graphOf(after).length - nodes.length }, () => known++)]; make(after, all); return all; };
    let index = random(Math.max(1, graph.length));
    for (let tries = 0; tries < 20 && graph.length > 0 && random(4) > 0 && !SHOWN.includes(primaryType(graph[index]!)); tries++) index = random(graph.length);
    const action = graph.length === 0 ? 'add' : pick(['set', 'set', 'set', 'value', 'unset', 'add', 'remove', 'undo', 'undo', 'redo']), label = `${name}, seed ${seed}, step ${step}, ${action} ${index}`;
    if (action === 'set') {
      const ids = graph.map(elementId).filter((id) => id !== undefined), chosen = pick(KEYS);
      // The cell of the id edits the property that holds it.
      const key = chosen === 'spdxId' && graph[index]!['spdxId'] === undefined ? '@id' : chosen;
      const value = chosen === 'spdxId' ? pick([`urn:new:${step}`, `urn:new:${step}`, ids[0] ?? '', '']) : key === 'suppliedBy' || key === 'software_snippetFromFile' ? pick([...ids.slice(random(ids.length)).slice(0, 1), 'urn:unknown:2', 'urn:unknown:3']) : pick(TEXTS);
      const next = setToday(document, index, key, value);
      const isRefused = PROTECTED.has(key) && (value.trim() === '' || edits.isTaken(value, nodes[index]!));
      same(`${label}: is ${key} set`, next !== null, !isRefused && edits.set({ index: nodes[index]!, key }, value));
      if (next) make(next, nodes);
    } else if (action === 'value') {
      const key = pick(['x_own', 'comment', 'verifiedUsing', 'suppliedBy', 'type']), value = key === 'type' ? ['software_Package', 'x_Own'] : pick(VALUES), next = setToday(document, index, key, value);
      same(`${label}: is ${key} set`, next !== null, edits.set({ index: nodes[index]!, key }, value));
      if (next) make(next, nodes);
    } else if (action === 'unset') {
      const key = pick(Object.keys(graph[index]!).filter((key) => !PROTECTED.has(key)).concat('x_own')), removed = removeProperty(document, index, key), isRemoved = !changesReadOnly(document, removed, index);
      same(`${label}: is ${key} removed`, isRemoved, edits.unset(nodes[index]!, key));
      if (isRemoved) make(removed, nodes);
    } else if (action === 'add') {
      const type = pick(['software_Package', 'software_File']), id = (): string => `urn:added:${step}`;
      const node = edits.add(type, `New ${type}`, id);
      same(`${label}: its node`, append(createElement(document, { type, name: `New ${type}` }, id)).at(-1), node);
    } else if (action === 'remove') {
      const withReferrers = random(2) === 0, { document: after, withoutRootElement, ...counts } = removeElementCascade(document, index, withReferrers), left = nodesLeft(document, index, withReferrers, nodes);
      const removed = edits.removeCascade(nodes[index]!, withReferrers);
      same(`${label}: what is removed`, isReadOnly(graph[index]!) ? false : { ...counts, withoutRootElement: withoutRootElement.map((at) => left[at]) }, removed);
      if (removed) make(after, left);
    } else if (action === 'undo') { side.step(false); now = Math.max(0, now - 1); } else { side.step(true); now = Math.min(states.length - 1, now + 1); }

    const today = states[now]!, { document: at } = tableIndexOf(today.document), places = new Map(today.nodes.map((node, at) => [node, at]));
    const kernel = answersOfKernel(side, { placeOf: (node) => places.get(node) ?? -1, given: edits.given() });
    const facts = side.facts(), counts = answersOf(today.document).counts(null);
    same(`${label}: export`, indented(today.document), kernel.exported());
    same(`${label}: counts, document, undo and redo`, [counts, at === null ? null : today.nodes[at], now > 0, now < states.length - 1], [facts.counts, facts.document, facts.version !== facts.versions[0], facts.version !== facts.versions.at(-1)]);
    if (today.nodes.length > 0) for (let asked = 0; asked < 3; asked++) compareQuestions(label, today.document, side, today.nodes, random);
    if (step % every === every - 1) compareViews(label, today.document, kernel);
    if (step % 5 === 4 || step === steps - 1) compareDetails(label, today.document, side, today.nodes);
    if (step % 5 === 4 || step === steps - 1) compareGraphs(label, today.document, side, today.nodes, { asks: 12, seed: step });
  }
}

// Removes each element, with and without those that refer to it, from the document as it was read.
export function compareRemovals(name: string, text: string): void {
  const document = parseDocument(text), nodes = graphOf(document).map((_, at) => at), side = openText(text), edits = editing(side, runThrough(readFindings(side)));
  for (const at of nodes) for (const withReferrers of [false, true]) {
    const { document: after, withoutRootElement, ...counts } = removeElementCascade(document, at, withReferrers), left = nodesLeft(document, at, withReferrers, nodes);
    const removed = edits.removeCascade(at, withReferrers), label = `${name}: removal of ${at}, ${withReferrers}`;
    same(label, isReadOnly(graphOf(document)[at]!) ? false : { ...counts, withoutRootElement: withoutRootElement.map((at) => left[at]) }, removed);
    if (!removed) continue;
    same(`${label}, export`, indented(after), answersOfKernel(side).exported());
    side.step(false);
  }
}
