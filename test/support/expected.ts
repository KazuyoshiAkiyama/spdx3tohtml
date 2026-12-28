import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { olderEdition } from '../../scripts/gen-yocto-like-sample-old.mjs';
import type { DiffLine } from '../../src/model/diff.ts';
import type { DeleteImpact } from '../../src/model/edit.ts';
import type { Inspected } from '../../src/model/inspect.ts';
import type { Json } from '../../src/model/json.ts';
import type { popupModel, RelatedKind, RelatedList } from '../../src/model/popup.ts';
import type { GraphElements, GraphStyle } from '../../src/model/presentation.ts';
import type { Candidate } from '../../src/model/suggest.ts';
import { offersValues, propertyColumnId, TAB_CELL_KINDS, tabProperties, type ColumnFilters, type ColumnId, type DocumentSection, type Facet, type Row, type TableSort } from '../../src/model/tables.ts';
import { GRID_TABS, type GridTab, type TabId } from '../../src/model/tabs.ts';
import type { Findings } from '../../src/model/validate.ts';
import type { UnmatchedProduct } from '../../src/model/vex.ts';
import { fixture, repoPath } from '../fixture.ts';
import { canonical } from '../normalized.ts';
import { DOCUMENTS, HALVES, HEAVY } from './kernel-documents.ts';

// Every number that names an element is its place in @graph at that time.
export type Edit =
  | { do: 'create'; type: string; name: string; about?: number }
  | { do: 'relate'; from: string; to: string[]; relationshipType: string; type: string }
  | { do: 'assign'; selected: number[]; target: number; relationshipType: string; direction: 'out' | 'in' }
  | { do: 'delete'; at: number; withReferrers: boolean }
  | { do: 'set'; at: number; key: string; value: Json }
  | { do: 'removeProperty'; at: number; key: string }
  | { do: 'paste'; text: string };

// The same elements by numbers that last: the places when the document was read, and then a number for each element that was added.
export type NumberedEdit = Edit & { nodes: number[] };

// A paste names what it copies: places in the document as it was read, or as it is.
export type KeptEdit = Exclude<Edit, { do: 'paste' }> | { do: 'paste'; of: 'first' | 'now'; places: number[] };

export type Step = KeptEdit & { nodes: number[] };

export interface Run {
  seed: number;
  steps: Step[];
}

export interface GraphAsk {
  style?: GraphStyle;
  scope?: number;
  center?: number;
  query?: string;
  type?: string;
  depth?: number;
  // The key is the place of a node, which can be followed by \0, 'in' or 'out', \0 and a relationship type.
  expanded?: Readonly<Record<string, number>>;
  pinned?: readonly number[];
}

export interface TableAsk {
  scope?: number;
  // The properties whose columns are shown.
  keys?: readonly string[];
  query?: string;
  type?: string;
  within?: string;
  sort?: TableSort;
  filters?: ColumnFilters;
}

export interface Details {
  inspected: Inspected | null;
  popup: ReturnType<typeof popupModel>;
  related: Record<RelatedKind, RelatedList>;
  change: readonly DiffLine[];
  removal: { impact: DeleteImpact; referrers: { index: number; keys: string[] }[] };
}

// What the page and the command ask of one open document.
export interface Answers {
  size(): number;
  // Whether the tabs can be limited to the element.
  offersScope(at: number): boolean;
  counts(scope: number | null): Readonly<Record<TabId, number>>;
  rows(tab: GridTab, scope?: number | null, keys?: readonly string[]): readonly Row[];
  // The keys of the rows that the search finds, and of those that the filters leave.
  view(tab: GridTab, ask: TableAsk): { searched: readonly string[]; shown: readonly string[] };
  // The values of a column in the rows that the filters of the other columns leave.
  facets(tab: GridTab, ask: TableAsk, column: ColumnId): readonly Facet[];
  // What a copy of the column has.
  texts(tab: GridTab, ask: TableAsk, column: ColumnId): readonly string[];
  documentTab(): readonly DocumentSection[];
  details(at: number): Details;
  suggestions(type: string, key: string): readonly Candidate[];
  graph(ask: GraphAsk): GraphElements;
  ancestors(node: string, scope: number | null): readonly string[];
  issues(): Findings;
  unmatchedProducts(): readonly UnmatchedProduct[];
  exported(): string;
  // The export with the new CreationInfo, or null when the document is the one that was read.
  editedExport(now: Date, version: string): string | null;
  copy(places: readonly number[]): string;
  // Whether the edit was made. A refused one leaves nothing to undo. An element is created at CREATED_AT.
  // Each call of crypto.randomUUID gives one new identifier: first for each new element in the order of the result, then for each blank node.
  // A paste asks for all that it was given, also for what it then leaves out.
  edit(edit: NumberedEdit): boolean;
  undo(): void;
  redo(): void;
}

export interface Extra {
  vex?: readonly { name: string; text: string }[];
  before?: string;
}

// Null for a document that is refused. Any other failure is an error.
export type Open = (text: string, extra?: Extra) => Promise<Answers | null>;

export const CREATED_AT = '2026-01-01T00:00:00Z';

export interface ExpectedDocument extends Extra {
  name: string;
  text: string;
  // Too large for the light tests: it has files of its own and fewer questions.
  heavy?: true;
}

const element = (type: string, spdxId: string, more: object = {}): object => ({ type, spdxId, name: spdxId, ...more });
const relationship = (spdxId: string, from: string, to: string[], relationshipType: string): object => ({ type: 'Relationship', spdxId, from, to, relationshipType });
const users = Array.from({ length: 120 }, (_, at) => `u${at}`);
const hub = [element('software_Package', 'hub'), ...users.map((id) => element('software_Package', id))];

const named = (type: string, names: string[]): object[] => names.map((name, at) => element(type, `${type}-${at}`, { name, summary: names.at(-1 - at) }));

const MADE: Record<string, object[]> = {
  // A target that is named inside an object before it is named directly.
  'rare-order-in': [
    element('software_Package', 'x'),
    { type: 'Annotation', spdxId: 'n1', subject: { type: 'x', subject: 'x' }, rootElement: 'x' },
    { type: 'Annotation', spdxId: 'n2', createdBy: { type: 'Person', spdxId: 'q', subject: 'x' }, rootElement: ['x'], subject: 'x' },
    { type: 'Annotation', spdxId: 'n3', subject: ['x'], rootElement: 'x' },
    { type: 'Annotation', spdxId: 'n4', rootElement: { spdxId: 'z', rootElement: 'x' }, subject: 'x' },
  ],
  'rare-order-out': [
    ...['a', 'b', 'c'].map((id) => element('software_Package', id)),
    element('software_Sbom', 's', { createdBy: { type: 'Person', spdxId: 'q', subject: 'c', rootElement: ['c'] }, rootElement: [{ type: 'software_Package', spdxId: 'in', rootElement: 'c', subject: 'b' }, 'b', 'a', 'c'] }),
  ],
  // More than the 100 nodes of one expansion and the 50 of a list of related elements.
  'hub-120-in': [...hub, ...users.map((id, at) => relationship(`r${at}`, id, ['hub'], at % 2 ? 'dependsOn' : 'contains'))],
  'hub-120-one-relationship': [...hub, relationship('r', 'hub', [...users].reverse(), 'contains'), relationship('r2', 'hub', users, 'dependsOn')],
  'hub-root-elements': [...hub, ...users.map((id, at) => element('software_Sbom', `s${at}`, { rootElement: ['hub', id] })), ...users.map((_, at) => ({ type: 'Annotation', spdxId: `a${at}`, subject: 'hub', annotationType: 'other', statement: 'x' }))],
  // Texts that the collator holds equal, alone and beside others. Only the files have characters far from ASCII.
  'equal-names': [
    ...named('software_Package', ['zurich', 'Zürich', 'eb', 'Zurich', 'EA', 'Éa', 'ea', 'v01', 'V1', 'v1', 'a b', 'A B', 'a-b']),
    ...named('software_File', ['カ', 'か', 'Ａ', 'a', 'A', 'e\u0301', 'é', 'E', 'ß', 'SS', 'ss', 'æ', 'ae', '١', '1', '01', 'a\u0001b', 'AB', 'ab']),
  ],
};

const READABLE: Readonly<Record<string, string>> = {
  'minimum-elements.spdx.json': 'minimum-elements',
  'incomplete-sample.spdx.json': 'incomplete-sample',
  'corpus/spdx-examples/software/example14/spdx3.0/examplemaven-0.0.1-enriched.spdx3.json': 'examplemaven',
};
const EDITS_READABLE = ['minimum-elements.spdx.json', 'incomplete-sample.spdx.json'];

const NOT_SPDX = ['corpus/manifest.json', 'vex/vendor.openvex.json', 'vex/distributor.openvex.json'];

function pairs(): ExpectedDocument[] {
  const vendor = { name: 'vendor', text: fixture('vex/vendor.openvex.json') };
  const distributor = { name: 'distributor', text: fixture('vex/distributor.openvex.json') };
  const vex = [vendor, distributor];
  const before = fixture('diff/before.spdx.json');
  const after = fixture('diff/after.spdx.json');
  const sbom = fixture('vex/sbom.spdx.json');
  const sample = fixture('yocto-like-sample.spdx.json');
  return [
    { name: 'sbom+vendor', text: sbom, vex: [vendor] },
    { name: 'sbom+vendor+distributor', text: sbom, vex },
    { name: 'sbom+distributor+vendor', text: sbom, vex: [distributor, vendor] },
    { name: 'before>after', text: after, before },
    { name: 'after>before', text: before, before: after },
    { name: 'before>sbom+vendor+distributor', text: sbom, before, vex },
    { name: 'yocto-like-sample-old>yocto-like-sample', text: sample, before: JSON.stringify(olderEdition(JSON.parse(sample))) },
  ];
}

export function aglDocument(): ExpectedDocument | null {
  const [file] = globSync('external/agl/*.json', { cwd: repoPath('fixtures') });
  return file === undefined ? null : { name: file.replaceAll('\\', '/'), text: fixture(file), heavy: true };
}

export function documents(): ExpectedDocument[] {
  const files = globSync('**/*.{json,jsonld}', { cwd: repoPath('fixtures') }).map((name) => name.replaceAll('\\', '/')).filter((name) => !name.startsWith('external/') && !NOT_SPDX.includes(name)).sort();
  return [
    // The lone surrogate of hostile-strings.json is read as U+FFFD.
    ...files.map((name) => ({ name, text: fixture(name).replace(/^\ufeff/, '').replaceAll('\\ud800', '\\ufffd') })),
    ...Object.entries(MADE).map(([name, graph]) => ({ name, text: JSON.stringify({ '@context': 'c', '@graph': graph }) })),
    ...Object.entries(DOCUMENTS).filter(([name]) => !HEAVY.includes(name) && name !== HALVES).map(([name, text]) => ({ name, text })),
    ...pairs(),
  ];
}

const columnsOf = (tab: GridTab): ColumnId[] => Object.keys(TAB_CELL_KINDS[tab]) as ColumnId[];
const places = (doc: Answers): number[] => Array.from({ length: doc.size() }, (_, at) => at);
const propertiesOf = (tab: GridTab): string[] => [...tabProperties(tab).keys()];
const DIRECTIONS = ['asc', 'desc'] as const;

function* rowsOf(rows: readonly Row[], tab: GridTab, showsCell = (_column: string): boolean => true): Generator<string> {
  for (const row of rows) {
    yield `${tab} ${row.key} ${canonical({ index: row.index, marked: row.marked, change: row.change })}`;
    const cells: Record<string, unknown> = row.cells();
    for (const column of Object.keys(cells).filter(showsCell).sort()) yield `  ${column} ${canonical(cells[column])}`;
  }
}

function* graphOf(doc: Answers, ask: GraphAsk): Generator<string> {
  yield `graph ${canonical(ask)}`;
  const { nodes, edges } = doc.graph(ask);
  for (const { data } of nodes) yield `  node ${canonical(data)}`;
  for (const { data } of edges) yield `  edge ${canonical(data)}`;
}

function* viewOf(doc: Answers, tab: GridTab, ask: TableAsk): Generator<string> {
  const { searched, shown } = doc.view(tab, ask);
  yield `${tab} ${canonical(ask)}`;
  yield `  searched ${searched.join(' ')}`;
  yield `  shown ${shown.join(' ')}`;
}

function facetsOf(doc: Answers, tab: GridTab, ask: TableAsk, column: ColumnId): string {
  return `${tab} values of ${column} ${canonical(ask)} ${canonical(doc.facets(tab, ask, column))}`;
}

const scopesOf = (doc: Answers): number[] => GRID_TABS.flatMap((tab) => {
  const found = doc.rows(tab).flatMap(({ index }) => (index !== null && doc.offersScope(index) ? [index] : []));
  return [...new Set([...found.slice(0, 3), ...found.slice(-1)])];
});

type Question = (doc: Answers) => Iterable<string>;

const TEXTS: Record<string, Question> = {
  * rows(doc) {
    yield `counts ${canonical(doc.counts(null))}`;
    for (const tab of GRID_TABS) yield* rowsOf(doc.rows(tab), tab);
  },
  * 'document-tab'(doc) {
    for (const { id, rows } of doc.documentTab()) for (const { key, cell } of rows) yield `${id} ${key} ${canonical(cell)}`;
  },
  * details(doc) {
    for (const at of places(doc)) {
      const { inspected, popup, related, change, removal } = doc.details(at);
      yield `element ${at} ${canonical(inspected?.element)}`;
      yield `  linked ${canonical(inspected?.linked)}`;
      yield `  popup ${canonical(popup)}`;
      yield `  referencedBy ${canonical(related.referencedBy)}`;
      yield `  references ${canonical(related.references)}`;
      yield `  removal ${canonical(removal)}`;
      if (change.length > 0) yield `  change ${canonical(change)}`;
    }
  },
  * graph(doc) {
    for (const ask of [{}, { depth: 1 }, { style: 'full' }] as const) yield* graphOf(doc, ask);
  },
  * issues(doc) {
    const { issues, modelIssues } = doc.issues();
    for (const issue of issues) yield `schema ${canonical(issue)}`;
    for (const issue of modelIssues) yield `model ${canonical(issue)}`;
  },
};

const HASHED: Record<string, Question> = {
  * export(doc) {
    yield doc.exported();
  },
  * 'property-columns'(doc) {
    for (const tab of GRID_TABS) yield* rowsOf(doc.rows(tab, null, propertiesOf(tab)), tab, (column) => column.startsWith('property:'));
  },
  * suggestions(doc) {
    const asked = new Set(places(doc).flatMap((at) => {
      const { inspected } = doc.details(at);
      return Object.keys(inspected?.element ?? {}).map((key) => `${String(inspected?.element['type'])} ${key}`);
    }));
    for (const pair of asked) {
      const [type = '', key = ''] = pair.split(' ');
      yield `${pair} ${canonical(doc.suggestions(type, key))}`;
    }
  },
  * scopes(doc) {
    for (const scope of scopesOf(doc)) {
      yield `scope ${scope} ${canonical(doc.counts(scope))}`;
      for (const tab of GRID_TABS) {
        yield* rowsOf(doc.rows(tab, scope), tab, () => false);
        for (const column of columnsOf(tab)) {
          yield* viewOf(doc, tab, { scope, query: 'a', sort: { column, direction: 'desc' } });
          yield facetsOf(doc, tab, { scope }, column);
        }
      }
      for (const ask of [{ scope }, { scope, depth: 1 }, { scope, style: 'full' }] as const) yield* graphOf(doc, ask);
    }
  },
  * sorts(doc) {
    for (const tab of GRID_TABS) for (const column of columnsOf(tab)) for (const direction of DIRECTIONS) yield* viewOf(doc, tab, { sort: { column, direction } });
  },
  * 'property-views'(doc) {
    for (const tab of GRID_TABS) {
      const keys = propertiesOf(tab);
      yield* viewOf(doc, tab, { keys, query: 'a' });
      for (const column of keys.map(propertyColumnId)) {
        for (const direction of DIRECTIONS) yield* viewOf(doc, tab, { keys, sort: { column, direction } });
        yield* viewOf(doc, tab, { keys, filters: { [column]: { contains: 'a', values: null } } });
        yield facetsOf(doc, tab, { keys }, column);
        const value = doc.facets(tab, { keys }, column)[0]?.value;
        if (value) yield* viewOf(doc, tab, { keys, within: value });
      }
    }
  },
  * searches(doc) {
    const types = [...new Set(places(doc).map((at) => doc.details(at).popup?.type ?? ''))];
    for (const tab of GRID_TABS) {
      for (const needle of ['a', ' LIB ', '1', 'https://', 'contains', 'no such text']) {
        yield* viewOf(doc, tab, { query: needle });
        yield* viewOf(doc, tab, { within: needle, query: 'e' });
      }
      for (const type of types) yield* viewOf(doc, tab, { type });
    }
  },
  * filters(doc) {
    for (const tab of GRID_TABS) for (const [id, kind] of Object.entries(TAB_CELL_KINDS[tab])) {
      const column = id as ColumnId;
      const values = offersValues({ id: column, kind }) ? doc.facets(tab, {}, column).map(({ value }) => value) : [];
      yield facetsOf(doc, tab, {}, column);
      const sort: TableSort = { column: 'id', direction: 'desc' };
      for (const filter of [{ contains: ' A ', values: null }, { contains: '', values: [''] }, { contains: '', values: values.slice(0, 1) }, { contains: 'e', values: values.filter((_, at) => at % 2 === 0) }]) {
        yield* viewOf(doc, tab, { filters: { [column]: filter } });
        const both = { filters: { [column]: filter, comment: { contains: '', values: [''] } }, query: 'e', sort };
        yield* viewOf(doc, tab, both);
        yield facetsOf(doc, tab, both, column);
      }
    }
  },
  * 'graph-levels'(doc) {
    const { nodes } = doc.graph({});
    const levels = Math.max(0, ...nodes.map(({ data }) => data.depth ?? 0));
    for (let depth = 0; depth <= levels; depth += 1) yield* graphOf(doc, { depth });
    for (const { data } of nodes) yield `ancestors ${data.id} ${doc.ancestors(data.id, null).join(' ')}`;
  },
  * 'graph-expansions'(doc) {
    const collapsed = doc.graph({ depth: 1 }).nodes.filter(({ data }) => data.collapsed !== undefined).slice(0, 5);
    for (const { data: { index, collapsedBy = [] } } of collapsed) {
      yield* graphOf(doc, { depth: 1, expanded: { [index]: 100 } });
      for (const { type, direction } of collapsedBy.slice(0, 2)) yield* graphOf(doc, { depth: 1, expanded: { [`${index}\0${direction}\0${type}`]: 100 } });
    }
    const last = places(doc).slice(-2);
    yield* graphOf(doc, { depth: 1, pinned: last });
    yield* graphOf(doc, { depth: 0, pinned: last, expanded: Object.fromEntries(collapsed.map(({ data }) => [data.index, 100])) });
  },
  * 'graph-filters'(doc) {
    const types = [...new Set(doc.graph({}).nodes.flatMap(({ data }) => data.type ?? []))].slice(0, 6);
    const scope = scopesOf(doc)[0];
    for (const style of ['simplified', 'full'] as const) {
      for (const query of ['a', ' LIB ', 'contains', 'no such text']) yield* graphOf(doc, { style, query });
      for (const type of types) yield* graphOf(doc, { style, type });
      if (scope !== undefined) yield* graphOf(doc, { style, scope, query: 'a', depth: 2 });
    }
  },
  * neighbors(doc) {
    for (const center of places(doc)) yield* graphOf(doc, { center });
  },
  * 'unmatched-products'(doc) {
    for (const product of doc.unmatchedProducts()) yield canonical(product);
  },
};

const QUESTIONS: Readonly<Record<string, Question>> = { ...TEXTS, ...HASHED };

function sha(lines: Iterable<string>): string {
  const hash = createHash('sha256');
  for (const line of lines) hash.update(line).update('\n');
  return hash.digest('hex');
}

// The edits. A line that starts with "> " is a step, and the lines below it are its result.

const EXPORTED_AT = new Date('2026-02-03T04:05:06Z');
const STEP = '> ';

function parseRuns(text: string): Run[] {
  const runs: Run[] = [];
  for (const line of text.split('\n')) {
    const seed = /^seed (\d+)$/.exec(line)?.[1];
    if (seed !== undefined) runs.push({ seed: Number(seed), steps: [] });
    else if (line.startsWith(STEP)) runs.at(-1)?.steps.push(JSON.parse(line.slice(STEP.length)));
  }
  return runs;
}

// New identifiers count from the number of the step, so each run gives the same.
export function withKnownIds<T>(step: number, run: () => T): T {
  let issued = 0;
  Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: () => `00000000-0000-4000-8000-${String(step * 1000 + (issued += 1)).padStart(12, '0')}` });
  try {
    return run();
  } finally {
    // Uncovers the method of the prototype.
    Reflect.deleteProperty(crypto, 'randomUUID');
  }
}

export function apply(first: Answers, doc: Answers, kept: Step, step: number): boolean {
  const edit: Edit = kept.do === 'paste' ? { do: 'paste', text: (kept.of === 'first' ? first : doc).copy(kept.places) } : kept;
  return withKnownIds(step, () => doc.edit({ ...edit, nodes: kept.nodes }));
}

// The lines that the others do not have, or have fewer times.
function without(lines: readonly string[], others: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const line of others) left.set(line, (left.get(line) ?? 0) + 1);
  return lines.filter((line) => {
    const count = left.get(line) ?? 0;
    left.set(line, count - 1);
    return count <= 0;
  });
}

function changedLines(before: string, after: string): string[] {
  const [old, now] = [before.split('\n'), after.split('\n')];
  return [...without(old, now).map((line) => `- ${line}`), ...without(now, old).map((line) => `+ ${line}`)];
}

// Below each step is the hash of the export, and also the changed lines if the answer is to be read.
async function* editsOf(open: Open, { text }: ExpectedDocument, runs: readonly Run[], readable: boolean): AsyncGenerator<string> {
  for (const { seed, steps } of runs) {
    yield `seed ${seed}`;
    const [first, doc] = [await open(text), await open(text)];
    assert.ok(first && doc, 'a document that was opened once is opened again');
    let last = doc.exported();
    const states = [sha([last])];
    function* result(after: string): Generator<string, string> {
      const hash = sha([after]);
      yield hash;
      if (readable) yield* changedLines(last, after);
      last = after;
      return hash;
    }
    for (const [at, step] of steps.entries()) {
      yield `${STEP}${JSON.stringify(step)}`;
      if (apply(first, doc, step, at + 1)) states.push(yield* result(doc.exported()));
      else yield 'refused';
    }
    yield 'export with a new CreationInfo';
    yield* result(doc.editedExport(EXPORTED_AT, '1.0.0') ?? 'none');
    const forward = states.map((_, at) => at).slice(1);
    const back = forward.map((at) => at - 1).reverse();
    for (const [move, order] of [['undo', back], ['redo', forward]] as const) {
      for (const at of order) {
        doc[move]();
        if (sha([doc.exported()]) !== states[at]) yield `${move} to state ${at} gives another document`;
      }
    }
  }
}

// The files. A readable one holds one answer. HASHES has a line for each other answer, and EDITS a part for each other document with edits. The AGL image has its own two.

const fileOf = (name: string): string => repoPath('test', 'expected', name);
const kept = (name: string): string => (existsSync(fileOf(name)) ? readFileSync(fileOf(name), 'utf8') : '');
const inFiles = (heavy: boolean | undefined, name: string): string => (heavy ? `agl-${name}` : name);
const HASHES = 'hashes.txt';
const EDITS = 'edits.txt';

function readableFile(name: string, question: string): string | null {
  const folder = READABLE[name];
  return folder !== undefined && (Object.hasOwn(TEXTS, question) || (question === 'edits' && EDITS_READABLE.includes(name))) ? `${folder}/${question}.txt` : null;
}

function readKept(heavy: boolean): Map<string, Map<string, string>> {
  const found = new Map<string, Map<string, string>>();
  const add = (name: string, question: string, text: string): void => {
    found.set(name, (found.get(name) ?? new Map<string, string>()).set(question, text));
  };
  for (const line of kept(inFiles(heavy, HASHES)).split('\n')) {
    const [, hash, name, question] = /^(\S+) (.+) (\S+)$/.exec(line) ?? [];
    if (hash && name && question) add(name, question, hash);
  }
  for (const part of kept(inFiles(heavy, EDITS)).split(/^(?=document )/m)) {
    const head = /^document (.*)\n/.exec(part);
    if (head?.[1]) add(head[1], 'edits', part.slice(head[0].length));
  }
  if (!heavy) for (const [name, folder] of Object.entries(READABLE)) {
    for (const file of globSync('*.txt', { cwd: fileOf(folder) })) add(name, file.replace(/\.txt$/, ''), kept(`${folder}/${file}`));
  }
  return found;
}

const keptAnswers = { light: readKept(false), heavy: readKept(true) };
const keptOf = ({ name, heavy }: ExpectedDocument): ReadonlyMap<string, string> => keptAnswers[heavy ? 'heavy' : 'light'].get(name) ?? new Map();
export const keptDocuments = (heavy = false): string[] => [...keptAnswers[heavy ? 'heavy' : 'light'].keys()].sort();

export type Choose = (document: ExpectedDocument, seed: number) => Run[];

function runsOf(document: ExpectedDocument, choose: Choose = () => []): Run[] {
  const runs = parseRuns(keptOf(document).get('edits') ?? '');
  if (runs.length > 0) return runs;
  return (EDITS_READABLE.includes(document.name) ? [1, 2, 3] : [parseInt(sha([document.name]).slice(0, 8), 16)]).flatMap((seed) => choose(document, seed));
}

export function questionsOf({ heavy, vex, before }: ExpectedDocument): string[] {
  if (heavy) return ['rows', 'document-tab', 'graph', 'export', 'edits'];
  return [...Object.keys(QUESTIONS), ...(vex || before ? [] : ['edits'])];
}

async function textOf(lines: Iterable<string> | AsyncIterable<string>): Promise<string> {
  let text = '';
  for await (const line of lines) text += `${line}\n`;
  return text;
}

async function* answers(open: Open, document: ExpectedDocument, choose?: Choose, questions: readonly string[] = questionsOf(document)): AsyncGenerator<{ question: string; now: string }> {
  const doc = await open(document.text, document);
  if (!doc) {
    yield { question: 'open', now: 'refused' };
    return;
  }
  for (const question of questions) {
    const readable = readableFile(document.name, question) !== null;
    const ask = QUESTIONS[question];
    if (ask && !readable) yield { question, now: sha(ask(doc)) };
    else yield { question, now: await textOf(ask?.(doc) ?? editsOf(open, document, runsOf(document, choose), readable)) };
  }
}

export async function writeExpected(open: Open, choose: Choose, documents: readonly ExpectedDocument[]): Promise<void> {
  const files = new Map<string, string>();
  const add = (name: string, text: string): void => { files.set(name, `${files.get(name) ?? ''}${text}`); };
  for (const document of documents) {
    for await (const { question, now } of answers(open, document, choose)) {
      const readable = readableFile(document.name, question);
      if (readable !== null) add(readable, now);
      else if (question === 'edits') add(inFiles(document.heavy, EDITS), `document ${document.name}\n${now}`);
      else add(inFiles(document.heavy, HASHES), `${now} ${document.name} ${question}\n`);
    }
  }
  for (const [name, text] of files) {
    mkdirSync(dirname(fileOf(name)), { recursive: true });
    writeFileSync(fileOf(name), text);
  }
}

// The edits of the AGL image stay hashes, because the lines of its export do not fit in the memory of a test.
export async function answerText(open: Open, document: ExpectedDocument, question: string): Promise<string> {
  const doc = await open(document.text, document);
  if (!doc) return 'refused\n';
  return textOf(QUESTIONS[question]?.(doc) ?? editsOf(open, document, runsOf(document), !document.heavy));
}

const MOST_LINES = 40;

/** The place, because `changedLines` does not show a changed order. Of an edit, also the step. */
function firstDifference(was: string, now: string): string {
  const [before, after] = [was.split('\n'), now.split('\n')];
  const at = after.findIndex((line, index) => line !== before[index]);
  const first = at < 0 ? after.length : at;
  const step = after.slice(0, first + 1).filter((line) => line.startsWith('> ')).at(-1);
  return `line ${first + 1}${step ? ` in the step ${step.slice(2)}` : ''}: was ${JSON.stringify(before[first])}, is ${JSON.stringify(after[first])}`;
}

export async function differences(open: Open, document: ExpectedDocument, questions?: readonly string[]): Promise<string[]> {
  const found: string[] = [];
  const unasked = new Set(questions ? [] : keptOf(document).keys());
  for await (const { question, now } of answers(open, document, undefined, questions)) {
    unasked.delete(question);
    const was = keptOf(document).get(question);
    if (now === was) continue;
    const file = join(tmpdir(), 'spdx3tohtml-expected', document.name.replaceAll('/', '_'), `${question}.txt`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, await answerText(open, document, question));
    const what = was === undefined ? `no answer to "${question}" is kept` : `the answer to "${question}" is not the kept one`;
    const lines = was?.includes('\n') ? [firstDifference(was, now), ...changedLines(was, now)] : [];
    found.push([`${document.name}: ${what}. The new answer is in ${file}`, ...lines.slice(0, MOST_LINES), ...(lines.length > MOST_LINES ? [`and ${lines.length - MOST_LINES} more lines`] : [])].join('\n'));
  }
  return [...found, ...[...unasked].map((question) => `${document.name}: nothing asked the kept question "${question}"`)];
}
