import { mock } from 'node:test';
import type { Json } from '../../src/model/json.ts';
import { copiedOf, editing, exportPieces, graphNodes, legalClassesOf, legalTypesOf, newCreationInfo, readFindings, relationshipEndsOf, type Kernel } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import { PALETTE_CLASSES, RELATIONSHIP_CLASSES } from '../../src/model/catalog.ts';
import { PROTECTED } from '../../src/model/cell-edit.ts';
import { isReadOnly, primaryType } from '../../src/model/classify.ts';
import { elementId, graphOf, parseDocument, withGraph, type SpdxDocument } from '../../src/model/document.ts';
import { assignRelationships, changesReadOnly, createElement, createRelationship, removeProperty, renameElement, setProperty } from '../../src/model/edit.ts';
import type { ExportedEdits, Renames } from '../../src/model/edited-export.ts';
import { CLIPBOARD_KEY, copyFragment, pasteFragment } from '../../src/model/fragment.ts';
import { documentIndex } from '../../src/model/index.ts';
import { legalRelationshipClasses, legalRelationshipTypes } from '../../src/model/relationship-rules.ts';
import { indented } from '../fixture.ts';
import { makeRandom } from '../random-edits.ts';
import { answersOf as answersOfKernel } from './kernel-answers.ts';
import { compareDetails } from './kernel-details.ts';
import { withKnownIds, type Extra } from './expected.ts';
import { compareGraphs } from './kernel-graphs.ts';
import { compareViews, same } from './kernel-views.ts';
import { answersOf, nodesLeft, statementsOf } from './today.ts';
import { relationshipEnds, removeElementCascade } from '../today/edit.ts';
import { withNewCreationInfo } from '../today/edited-export.ts';
import { tableIndexOf } from '../today/table-index.ts';

const idsOf = (document: SpdxDocument, id: unknown): readonly number[] => (typeof id === 'string' ? documentIndex(document).byId.get(id) ?? [] : []);

// By decision, a rename also changes the id in each object inside an element, as in {"@id": "a"} or {"spdxId": "a", "name": "x"}, which today's code leaves as it is.
function renameInside(document: SpdxDocument, names: ReadonlyMap<Json | undefined, string>): SpdxDocument {
  const follow = (value: Json): Json => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(follow);
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, key === '@id' || key === 'spdxId' ? names.get(inner) ?? follow(inner) : follow(inner)]));
  };
  // An element without such a reference stays the same object, because today's code compares elements by identity.
  return withGraph(document, graphOf(document).map((element) => { const changed = Object.fromEntries(Object.entries(element).map(([key, value]) => [key, follow(value)])); return JSON.stringify(changed) === JSON.stringify(element) ? element : changed; }));
}

interface Renamed { document: SpdxDocument; renames: Renames }

function renameToday({ document, renames }: Renamed, index: number, key: 'spdxId' | '@id', id: string): Renamed {
  const former = graphOf(document)[index]?.[key], next = renameElement(document, index, key, id, renames);
  return typeof former !== 'string' || idsOf(document, former).some((at) => at !== index) ? next : { ...next, document: renameInside(next.document, new Map([[former, id]])) };
}

// The export gives the SpdxDocument and each Sbom another id, which is a rename too.
function exportToday(first: SpdxDocument, { document, renames }: Renamed): (ExportedEdits & { text: string }) | null {
  const edited = withNewCreationInfo(first, document, { ...CLOCK, renames });
  if (!edited) return null;
  const { document: written, edits } = edited, before = graphOf(document), names = new Map(graphOf(written).flatMap((element, at): [string, string][] => { const [former, id] = [before[at] && elementId(before[at]), elementId(element)]; return former !== undefined && id !== undefined && former !== id ? [[former, id]] : []; }));
  return { ...edits, text: indented(renameInside(written, names)) };
}

function exportNow(side: Kernel): (ExportedEdits & { text: string }) | null {
  const edited = newCreationInfo(side, CLOCK);
  return edited && { ...edited.edits, text: Buffer.concat([...exportPieces(side, edited.operations)]).toString() };
}

// The edit of a cell and of a value in the page before 0.14.0. Null if the value is refused.
function setToday(state: Renamed, index: number, key: string, value: Json): Renamed | null {
  const { document, renames } = state;
  if (PROTECTED.has(key) && typeof value === 'string' && (value.trim() === '' || idsOf(document, value).some((at) => at !== index))) return null;
  const next = (key === 'spdxId' || key === '@id') && typeof value === 'string' ? renameToday(state, index, key, value) : { document: setProperty(document, index, key, value), renames };
  return changesReadOnly(document, next.document, index) ? null : next;
}

const KEYS = ['name', 'name', 'software_packageVersion', 'comment', 'software_copyrightText', 'software_downloadLocation', 'software_homePage', 'software_primaryPurpose', 'software_packageUrl', 'contentType', 'suppliedBy', 'suppliedBy', 'software_snippetFromFile', 'spdxId', 'spdxId'];
const PURLS = ['pkg:npm/a@1', 'pkg:npm/b@2', 'pkg:NPM/A@1?arch=x', 'pkg:npm/c'];
const TEXTS = [...PURLS, '', 'a', 'new text', 'line 1\nline 2', 'NOASSERTION', 'https://example.org/x y', 'Größe 日本', 'urn:unknown:1', '10.2'];
// Values that only the details panel gives.
const VALUES: readonly Json[] = [[{ type: 'ExternalIdentifier', externalIdentifierType: 'purl', identifier: 'pkg:npm/b@2' }, 'i'], true, 7.5, null, [], ['a', { '@id': 'urn:unknown:4' }], { type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }, { type: 'security_Vulnerability', spdxId: 'inside' }, ''];
const SHOWN = ['software_Package', 'software_File', 'software_Snippet'];

const CLOCK = { now: new Date('2026-02-03T04:05:06Z'), version: '1.0.0' };

// Runs an edit with new ids that count from the number of the step, and at one time.
function repeatable<T>(step: number, run: () => T): T {
  mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) });
  try {
    return withKnownIds(step, run);
  } finally {
    mock.timers.reset();
  }
}

// A small document whose elements refer to each other in every way: by few ids that several elements can have, in lists, in objects inside, to themselves, and to blank nodes. No end of a relationship stands in a list inside of a list, because the tables of the kernel count it and those of today do not.
export function tangled(seed: number): string {
  const { int, pick } = makeRandom(seed), any = <T>(items: readonly T[]): T => pick(items)!, ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'gone', '', '_:x', '_:y', '_:z'];
  const reference = (): unknown => any([any(ids), any(ids), any(ids), any(ids), { '@id': any(ids) }, { type: 'Person', spdxId: any(ids), createdBy: any(ids) }, { type: 'security_Vulnerability', name: 'inside', element: any(ids) }, null]);
  const value = (): unknown => (int(3) === 0 ? reference() : Array.from({ length: int(4) }, reference)), nested = (): unknown => [value(), [any(ids)]];
  const own = (at: number): object => any([{ spdxId: ids[at % 8] }, { spdxId: ids[at % 8] }, { spdxId: ids[at % 8] }, { spdxId: any(ids) }, { '@id': any(ids) }, { spdxId: any(ids), '@id': any(ids) }, {}]);
  const properties = ['suppliedBy', 'originatedBy', 'createdBy', 'subject', 'element', 'element', 'rootElement', 'rootElement', 'creationInfo', 'externalRef', 'x_own', 'from', 'comment', 'externalIdentifier'];
  const some = (): object => Object.fromEntries(Array.from({ length: int(4) }, () => { const key = any(properties); return [key, int(5) === 0 ? { creationInfo: any(ids), x_own: [any(ids)], suppliedBy: value() } : key !== 'from' && int(4) === 0 ? nested() : value()]; }));
  const element = (at: number): object => ({ type: any(['software_Package', 'software_Package', 'software_Package', 'software_File', 'Person', 'Bom', 'software_Sbom', 'Annotation', 'security_Vulnerability', 'x_Own', ['Person', 'x_Own']]), ...own(at), ...(int(2) === 0 && { name: `n${at}` }), ...(int(2) === 0 && { software_packageUrl: any(PURLS) }), ...some() });
  const relationship = (at: number): object => ({ type: any(['Relationship', 'Relationship', 'LifecycleScopedRelationship', 'security_VexFixedVulnAssessmentRelationship', ['Tool', 'x_Relationship']]), ...own(at), ...(int(8) > 0 && { from: value() }), ...(int(8) > 0 && { to: value() }), relationshipType: any(['contains', 'dependsOn', 'fixedIn', 7]), ...(int(3) === 0 && some()) });
  const identifier = (at: number): object => ({ type: 'ExternalIdentifier', ...own(at), externalIdentifierType: any(['purl', 'packageUrl', 'cve']), identifier: any([...PURLS, 'CVE-2026-0001']) });
  const info = (): object => ({ type: any(['CreationInfo', ['CreationInfo', 'x_Own']]), '@id': any(ids), created: '2026-01-01T00:00:00Z', createdBy: value(), ...(int(4) === 0 && { spdxId: any(ids) }) });
  const holder = (): object => ({ type: any(['SpdxDocument', 'SpdxDocument', ['SpdxDocument', 'x_Relationship']]), spdxId: any(['https://example.org/d/doc', 'a']), rootElement: value(), ...(int(2) === 0 && { element: [any(ids), any(ids)] }), ...(int(2) === 0 && { profileConformance: ['core'] }) });
  return JSON.stringify({ '@context': 'c', '@graph': Array.from({ length: 4 + int(14) }, (_, at) => any([element, element, element, relationship, relationship, relationship, identifier, info, holder])(at)) });
}

// An OpenVEX file about the packages and the vulnerabilities of tangled().
export function tangledVex(seed: number): { name: string; text: string }[] {
  const { int, pick } = makeRandom(seed), any = <T>(items: readonly T[]): T => pick(items)!, names = ['n0', 'n1', 'n2', 'n3', 'CVE-2026-0001', 'CVE-2026-0002', 'GHSA-1'];
  const statements = Array.from({ length: 1 + int(6) }, (_, at) => ({ vulnerability: { name: any(names), aliases: int(2) === 0 ? [any(names)] : [] }, products: [{ '@id': any(PURLS) }, { identifiers: { purl: any([...PURLS, 'pkg:npm/none@1']) } }], status: any(['affected', 'fixed', 'under_investigation']), action_statement: `Action ${at}` }));
  return [{ name: 'tangled.json', text: JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements }) }];
}

// What the page asks before it makes a relationship or a copy.
function compareQuestions(label: string, document: SpdxDocument, side: Kernel, nodes: readonly number[], random: (below: number) => number): void {
  const at = (): number => random(nodes.length), [source, target] = [at(), at()], places = Array.from({ length: random(5) }, at);
  same(`${label}: types from ${source} to ${target}`, legalRelationshipTypes(document, source, target), legalTypesOf(side, nodes[source]!, nodes[target]!));
  same(`${label}: classes from ${source} to ${target}`, legalRelationshipClasses(document, source, target), legalClassesOf(side, nodes[source]!, nodes[target]!));
  same(`${label}: what a relationship can join`, relationshipEnds(document).map((end) => ({ ...end, index: nodes[end.index] })), runThrough(relationshipEndsOf(side)));
  same(`${label}: copy of ${places}`, copyFragment(document, places), copiedOf(side, places.map((at) => nodes[at]!)));
}

// A copy of some elements of a document, or a text that no copy gives.
function textToPaste(documents: readonly SpdxDocument[], random: (below: number) => number, seed: number): string {
  const document = documents[random(documents.length)]!, { length } = graphOf(document), kind = random(10);
  const copied = copyFragment(document, Array.from({ length: 1 + random(6) }, () => random(Math.max(1, length)))).text, whole = JSON.stringify({ ...JSON.parse(tangled(seed)) as object, [CLIPBOARD_KEY]: { version: 1 } });
  if (kind < 4) return copied;
  if (kind < 7) return whole;
  return [copied.replace('"version": 1', '"version": 2'), 'no JSON', '{}', '[]', whole.replace(/"name":"n\d+"/, '"x_number":12345678901234567890'), whole.replace('@graph', '@graphs')][random(6)]!;
}

// Compares random edits, undo and redo with today's code: the exported JSON, the counts and the questions before an edit after each step, the graphs after each five and after the last, and all views after each `every` steps.
export function compareEdits(name: string, text: string, { steps, every, seed, vex }: { steps: number; every: number; seed: number } & Extra): void {
  const { int: random } = makeRandom(seed), pick = <T>(items: readonly T[]): T => items[random(items.length)]!;
  const extra = { vex }, first = parseDocument(text), side = openText(text), edits = editing(side, runThrough(readFindings(side, statementsOf(extra))));
  const states: (Renamed & { nodes: readonly number[] })[] = [{ document: first, nodes: graphOf(first).map((_, at) => at), renames: new Map() }];
  let now = 0, known = states[0]!.nodes.length;
  for (let step = 0; step < steps; step++) {
    const { document, nodes, renames } = states[now]!, graph = graphOf(document);
    const make = (document: SpdxDocument, nodes: readonly number[], next = renames): void => { states.splice(now + 1); states.push({ document, nodes, renames: next }); now++; };
    // Gives the nodes with those of the new elements, whose numbers go on, also after an undo.
    const append = (after: SpdxDocument): number[] => { const all = [...nodes, ...Array.from({ length: graphOf(after).length - nodes.length }, () => known++)]; make(after, all); return all; };
    let index = random(Math.max(1, graph.length));
    for (let tries = 0; tries < 20 && graph.length > 0 && random(4) > 0 && !SHOWN.includes(primaryType(graph[index]!)); tries++) index = random(graph.length);
    const action = graph.length === 0 ? 'add' : pick(['set', 'set', 'set', 'value', 'unset', 'add', 'about', 'relate', 'assign', 'paste', 'remove', 'undo', 'undo', 'redo']), label = `${name}, seed ${seed}, step ${step}, ${action} ${index}`;
    if (action === 'set') {
      const ids = graph.map(elementId).filter((id) => id !== undefined), chosen = pick(KEYS);
      // The cell of the id edits the property that holds it. The panel also edits an `@id` beside an `spdxId`, which today's page renames as the spdxId if both are the same.
      const { spdxId, '@id': atId } = graph[index]!, isBeside = step % 2 === 0 && atId !== undefined && atId !== spdxId;
      const key = chosen === 'spdxId' && (spdxId === undefined || isBeside) ? '@id' : chosen;
      const value = chosen === 'spdxId' ? pick([`urn:new:${step}`, `urn:new:${step}`, ids[0] ?? '', '']) : key === 'suppliedBy' || key === 'software_snippetFromFile' ? pick([...ids.slice(random(ids.length)).slice(0, 1), 'urn:unknown:2', 'urn:unknown:3']) : pick(TEXTS);
      const next = setToday(states[now]!, index, key, value);
      const isRefused = PROTECTED.has(key) && (value.trim() === '' || edits.isTaken(value, nodes[index]!));
      same(`${label}: is ${key} set`, next !== null, !isRefused && edits.set({ index: nodes[index]!, key }, value));
      if (next) make(next.document, nodes, next.renames);
    } else if (action === 'value') {
      const key = pick(['x_own', 'comment', 'verifiedUsing', 'externalIdentifier', 'suppliedBy', 'type']), value = key === 'type' ? ['software_Package', 'x_Own'] : pick(VALUES), next = setToday(states[now]!, index, key, value);
      same(`${label}: is ${key} set`, next !== null, edits.set({ index: nodes[index]!, key }, value));
      if (next) make(next.document, nodes, next.renames);
    } else if (action === 'unset') {
      const key = pick(Object.keys(graph[index]!).filter((key) => !PROTECTED.has(key)).concat('x_own')), removed = removeProperty(document, index, key), isRemoved = !changesReadOnly(document, removed, index);
      same(`${label}: is ${key} removed`, isRemoved, edits.unset(nodes[index]!, key));
      if (isRemoved) make(removed, nodes);
    } else if (action === 'add') {
      const type = pick(['software_Package', 'software_File']), id = (): string => `urn:added:${step}`;
      const node = edits.add(type, `New ${type}`, id);
      same(`${label}: its node`, append(createElement(document, { type, name: `New ${type}` }, id)).at(-1), node);
    } else if (action === 'about') {
      const type = pick(PALETTE_CLASSES), name = pick(['', ' x '].concat(type === 'security_Vulnerability' ? 'v' : ''));
      const [today, node] = [() => createElement(document, { type, name, about: index }), () => edits.add(type, name, undefined, nodes[index]!)].map((run) => repeatable(step, () => { try { return run(); } catch (error) { return String(error); } }));
      same(`${label}: its node`, typeof today === 'string' ? today : append(today as SpdxDocument).at(-1), node);
    } else if (action === 'relate') {
      const ids = [...graph.map(elementId).filter((id) => id !== undefined), 'urn:unknown:5', 'inside'], input = { from: pick(ids), to: Array.from({ length: random(8) === 0 ? 0 : 1 + random(3) }, () => pick(ids)), relationshipType: pick(['contains', 'contains', 'dependsOn', '']), type: pick(RELATIONSHIP_CLASSES) };
      const [today, node] = [() => createRelationship(document, input), () => edits.relate(input)].map((run) => repeatable(step, () => { try { return run(); } catch (error) { return String(error); } }));
      same(`${label}: its node`, typeof today === 'string' ? today : append(today as SpdxDocument).at(-1), node);
    } else if (action === 'assign') {
      const request = { selected: Array.from({ length: random(6) }, () => random(graph.length)), target: index, relationshipType: pick(['contains', ' contains ', 'dependsOn', 'fixedIn']), direction: pick(['in', 'out'] as const) };
      const { document: after, ...counts } = repeatable(step, () => assignRelationships(document, request));
      same(`${label}: what is assigned`, counts, repeatable(step, () => edits.assign({ ...request, selected: request.selected.map((at) => nodes[at]!), target: nodes[index]! })));
      if (after !== document) append(after);
    } else if (action === 'paste') {
      const text = textToPaste([first, document], random, seed * 1000 + step), today = repeatable(step, () => pasteFragment(document, text)), pasted = repeatable(step, () => edits.paste(text));
      if ('refused' in today) same(`${label}: is it refused`, today, pasted);
      else {
        const { document: after, added, ...counts } = today, all = append(after);
        same(`${label}: what is pasted`, { ...counts, added: added.map((at) => all[at]) }, pasted);
      }
    } else if (action === 'remove') {
      const withReferrers = random(2) === 0, { document: after, withoutRootElement, ...counts } = removeElementCascade(document, index, withReferrers), left = nodesLeft(document, index, withReferrers, nodes);
      const removed = edits.remove(nodes[index]!, withReferrers);
      same(`${label}: what is removed`, isReadOnly(graph[index]!) ? false : { ...counts, withoutRootElement: withoutRootElement.map((at) => left[at]) }, removed);
      if (removed) make(after, left);
    } else if (action === 'undo') { side.step(false); now = Math.max(0, now - 1); } else { side.step(true); now = Math.min(states.length - 1, now + 1); }

    const today = states[now]!, { document: at } = tableIndexOf(today.document), places = new Map(today.nodes.map((node, at) => [node, at]));
    const kernel = answersOfKernel(side, { placeOf: (node) => places.get(node) ?? -1, given: edits.given() });
    const facts = side.facts(), counts = answersOf(today.document, extra).counts(null);
    same(`${label}: export`, indented(today.document), kernel.exported());
    same(`${label}: export of an edited document`, exportToday(first, today), exportNow(side));
    same(`${label}: counts, document, undo and redo`, [counts, at === null ? null : today.nodes[at], now > 0, now < states.length - 1], [facts.counts, facts.document, facts.version !== facts.versions[0], facts.version !== facts.versions.at(-1)]);
    if (today.nodes.length > 0) for (let asked = 0; asked < 3; asked++) compareQuestions(label, today.document, side, today.nodes, random);
    if (step % every === every - 1) compareViews(label, today.document, kernel, undefined, extra);
    if (step % 5 === 4 || step === steps - 1) {
      same(`${label}: issues`, answersOf(today.document).issues(), kernel.issues());
      same(`${label}: node of each place`, today.nodes, [...graphNodes(side)]);
    }
    if (step % 5 === 4 || step === steps - 1) compareDetails(label, today.document, side, today.nodes);
    if (step % 5 === 4 || step === steps - 1) compareGraphs(label, today.document, side, today.nodes, { asks: 12, seed: step });
  }
}

// Removes each element, with and without those that refer to it, from the document as it was read.
export function compareRemovals(name: string, text: string): void {
  const document = parseDocument(text), nodes = graphOf(document).map((_, at) => at), side = openText(text), edits = editing(side, runThrough(readFindings(side)));
  for (const at of nodes) for (const withReferrers of [false, true]) {
    const { document: after, withoutRootElement, ...counts } = removeElementCascade(document, at, withReferrers), left = nodesLeft(document, at, withReferrers, nodes);
    const removed = edits.remove(at, withReferrers), label = `${name}: removal of ${at}, ${withReferrers}`;
    same(label, isReadOnly(graphOf(document)[at]!) ? false : { ...counts, withoutRootElement: withoutRootElement.map((at) => left[at]) }, removed);
    if (!removed) continue;
    same(`${label}, export`, indented(after), answersOfKernel(side).exported());
    side.step(false);
  }
}

// Makes chosen edits in both, by the place of an element. exported() compares what an export writes of them.
export function bothEdited(text: string) {
  const first = parseDocument(text), side = openText(text), edits = editing(side, runThrough(readFindings(side)));
  let state = { document: first, renames: new Map() as Renames, nodes: graphOf(first).map((_, at) => at) as readonly number[] }, known = state.nodes.length;
  const past: (typeof state)[] = [], make = (next: Partial<typeof state>): void => { past.push(state); state = { ...state, ...next }; };
  return {
    set(at: number, key: string, value: Json): void {
      edits.set({ index: state.nodes[at]!, key }, value);
      make(setToday(state, at, key, value)!);
    },
    add(type: string, name: string, id: string): void {
      edits.add(type, name, () => id);
      make({ document: createElement(state.document, { type, name }, () => id), nodes: [...state.nodes, known++] });
    },
    remove(at: number, withReferrers = false): void {
      edits.remove(state.nodes[at]!, withReferrers);
      make({ document: removeElementCascade(state.document, at, withReferrers).document, nodes: nodesLeft(state.document, at, withReferrers, state.nodes) });
    },
    undo(): void { side.step(false); state = past.pop()!; },
    exported() {
      const now = exportNow(side);
      same('export of an edited document', exportToday(first, state), now);
      return now;
    },
  };
}
