import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { olderEdition } from '../../scripts/gen-rich-sample-old.mjs';
import { offersValues, TAB_CELL_KINDS, tabProperties, type ColumnId, type PropertyKeys, type Row, type TableSort } from '../../src/model/tables.ts';
import { GRID_TABS, type GridTab } from '../../src/model/tabs.ts';
import { fixture, repoPath } from '../fixture.ts';
import { lineDiff } from '../golden.ts';
import { chooseDelete, choosePaste, chooseRename, makeRandom, nextEdit, type KeptEdit } from '../random-edits.ts';
import { openToday, placesOf, type Answers, type Edit, type Extra, type GraphAsk, type TableAsk } from './today.ts';

export type Open = (text: string, extra?: Extra) => Answers;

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
  const rich = fixture('rich-sample.spdx.json');
  return [
    { name: 'sbom+vendor', text: sbom, vex: [vendor] },
    { name: 'sbom+vendor+distributor', text: sbom, vex },
    { name: 'sbom+distributor+vendor', text: sbom, vex: [distributor, vendor] },
    { name: 'before>after', text: after, before },
    { name: 'after>before', text: before, before: after },
    { name: 'before>sbom+vendor+distributor', text: sbom, before, vex },
    { name: 'rich-sample-old>rich-sample', text: rich, before: JSON.stringify(olderEdition(JSON.parse(rich))) },
  ];
}

// The AGL image is not in git: scripts/measure-samples.json says where it comes from.
export function aglDocument(): ExpectedDocument | null {
  const [file] = globSync('external/agl/*.json', { cwd: repoPath('fixtures') });
  return file === undefined ? null : { name: file.replaceAll('\\', '/'), text: fixture(file), heavy: true };
}

export function documents(): ExpectedDocument[] {
  const files = globSync('**/*.{json,jsonld}', { cwd: repoPath('fixtures') }).map((name) => name.replaceAll('\\', '/')).filter((name) => !name.startsWith('external/') && !NOT_SPDX.includes(name)).sort();
  return [
    ...files.map((name) => ({ name, text: fixture(name).replace(/^\ufeff/, '') })),
    ...Object.entries(MADE).map(([name, graph]) => ({ name, text: JSON.stringify({ '@context': 'c', '@graph': graph }) })),
    ...pairs(),
  ];
}

const byKey = ([left]: readonly [string, unknown], [right]: readonly [string, unknown]): number => (left < right ? -1 : 1);

// JSON with the keys of each object in order, so the text does not depend on who built the value.
function plain(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(plain).join()}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? 'null';
  return `{${Object.entries(value).filter(([, held]) => held !== undefined).sort(byKey).map(([key, held]) => `${JSON.stringify(key)}:${plain(held)}`).join()}}`;
}

const columnsOf = (tab: GridTab): ColumnId[] => Object.keys(TAB_CELL_KINDS[tab]) as ColumnId[];
const places = (doc: Answers): number[] => Array.from({ length: doc.size() }, (_, at) => at);
const NO_KEYS = Object.fromEntries(GRID_TABS.map((tab) => [tab, []])) as unknown as PropertyKeys;

function* rowsOf(rows: readonly Row[], tab: GridTab, showsCell = (_column: string): boolean => true): Generator<string> {
  for (const row of rows) {
    yield `${tab} ${row.key} ${plain({ index: row.index, marked: row.marked, change: row.change })}`;
    for (const [column, cell] of Object.entries(row.cells()).sort(byKey)) if (showsCell(column)) yield `  ${column} ${plain(cell)}`;
  }
}

function* graphOf(doc: Answers, ask: GraphAsk): Generator<string> {
  yield `graph ${plain(ask)}`;
  const { nodes, edges } = doc.graph(ask);
  for (const { data } of nodes) yield `  node ${plain(data)}`;
  for (const { data } of edges) yield `  edge ${plain(data)}`;
}

function* viewOf(doc: Answers, tab: GridTab, ask: TableAsk): Generator<string> {
  const { searched, shown } = doc.view(tab, ask);
  yield `${tab} ${plain(ask)}`;
  yield `  searched ${searched.join(' ')}`;
  yield `  shown ${shown.join(' ')}`;
}

function facetsOf(doc: Answers, tab: GridTab, ask: TableAsk, column: ColumnId): string {
  return `${tab} values of ${column} ${plain(ask)} ${plain(doc.facets(tab, ask, column))}`;
}

// A few scopes of each tab that offers one.
const scopesOf = (doc: Answers): number[] => (['packages', 'files', 'licenses'] as const).flatMap((tab) => {
  const found = doc.rows(tab).flatMap(({ index }) => (index === null ? [] : [index]));
  return [...new Set([...found.slice(0, 3), ...found.slice(-1)])];
});

type Question = (doc: Answers) => Iterable<string>;

// The questions whose answers are kept as text for the documents of READABLE.
const TEXTS: Record<string, Question> = {
  * rows(doc) {
    yield `counts ${plain(doc.counts(null, NO_KEYS))}`;
    for (const tab of GRID_TABS) yield* rowsOf(doc.rows(tab), tab);
  },
  * 'document-tab'(doc) {
    for (const { id, rows } of doc.documentTab()) for (const { key, cell } of rows) yield `${id} ${key} ${plain(cell)}`;
  },
  * details(doc) {
    for (const at of places(doc)) {
      const { inspected, popup, related, change, removal } = doc.details(at);
      yield `element ${at} ${plain(inspected?.element)}`;
      yield `  linked ${plain(inspected?.linked)}`;
      yield `  popup ${plain(popup)}`;
      yield `  referencedBy ${plain(related.referencedBy)}`;
      yield `  references ${plain(related.references)}`;
      yield `  removal ${plain(removal)}`;
      if (change.length > 0) yield `  change ${plain(change)}`;
    }
  },
  * graph(doc) {
    for (const ask of [{}, { depth: 1 }, { style: 'full' }] as const) yield* graphOf(doc, ask);
  },
  * issues(doc) {
    const { issues, modelIssues } = doc.issues();
    for (const issue of issues) yield `schema ${plain(issue)}`;
    for (const issue of modelIssues) yield `model ${plain(issue)}`;
  },
};

// The others are kept as a hash for every document.
const HASHED: Record<string, Question> = {
  * export(doc) {
    yield doc.exported();
  },
  * 'property-columns'(doc) {
    for (const tab of GRID_TABS) yield* rowsOf(doc.rows(tab, null, [...tabProperties(tab).keys()]), tab, (column) => column.startsWith('property:'));
  },
  * suggestions(doc) {
    const asked = new Set(places(doc).flatMap((at) => {
      const { inspected } = doc.details(at);
      return Object.keys(inspected?.element ?? {}).map((key) => `${String(inspected?.element['type'])} ${key}`);
    }));
    for (const pair of asked) {
      const [type = '', key = ''] = pair.split(' ');
      yield `${pair} ${plain(doc.suggestions(type, key))}`;
    }
  },
  * scopes(doc) {
    for (const scope of scopesOf(doc)) {
      yield `scope ${scope} ${plain(doc.counts(scope, NO_KEYS))}`;
      for (const tab of GRID_TABS) yield* rowsOf(doc.rows(tab, scope), tab, () => false);
      for (const ask of [{ scope }, { scope, depth: 1 }, { scope, style: 'full' }] as const) yield* graphOf(doc, ask);
    }
  },
  * sorts(doc) {
    for (const tab of GRID_TABS) for (const column of columnsOf(tab)) for (const direction of ['asc', 'desc'] as const) yield* viewOf(doc, tab, { sort: { column, direction } });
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
    for (const product of doc.unmatchedProducts()) yield plain(product);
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

type Step = KeptEdit & { nodes: number[] };

interface Run {
  seed: number;
  steps: Step[];
}

function keptRuns(text: string): Run[] {
  const runs: Run[] = [];
  for (const line of text.split('\n')) {
    const seed = /^seed (\d+)$/.exec(line)?.[1];
    if (seed !== undefined) runs.push({ seed: Number(seed), steps: [] });
    else if (line.startsWith(STEP)) runs.at(-1)?.steps.push(JSON.parse(line.slice(STEP.length)));
  }
  return runs;
}

// The identifiers that an edit makes are the same in each run: they count from the number of the step.
function withKnownIds<T>(step: number, run: () => T): T {
  let issued = 0;
  Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: () => `00000000-0000-4000-8000-${String(step * 1000 + (issued += 1)).padStart(12, '0')}` });
  try {
    return run();
  } finally {
    // The method of the prototype is there again.
    Reflect.deleteProperty(crypto, 'randomUUID');
  }
}

function apply(first: Answers, doc: Answers, kept: Step, step: number): boolean {
  const edit: Edit = kept.do === 'paste' ? { do: 'paste', text: (kept.of === 'first' ? first : doc).copy(kept.places) } : kept;
  return withKnownIds(step, () => doc.edit({ ...edit, nodes: kept.nodes }));
}

const STEPS = 20;

function chooseRun({ text }: ExpectedDocument, seed: number): Run {
  const [first, doc, random] = [openToday(text), openToday(text), makeRandom(seed)];
  const steps: Step[] = [];
  while (steps.length < STEPS) {
    const kind = random.int(10);
    const chosen = kind < 2 ? [chooseRename(doc.doc, random)]
      : kind < 4 ? [chooseDelete(doc.doc, random)]
      : kind < 5 ? [choosePaste(first.doc, doc.doc, random)]
      : nextEdit(doc.doc, random)?.applied.kept;
    if (!chosen) break;
    for (const edit of chosen) {
      if (!edit) continue;
      const nodes = placesOf(edit).map((at) => (edit.do === 'paste' && edit.of === 'first' ? at : doc.nodes[at] ?? -1));
      const step = { ...edit, nodes };
      apply(first, doc, step, steps.push(step));
    }
  }
  return { seed, steps };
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

const MOST_PAIRS = 4e6;

// The lines that differ, each with its number. What both texts start and end with is left out first, because lineDiff compares each line with each.
function changedLines(before: string, after: string): string[] {
  const [old, now] = [before.split('\n'), after.split('\n')];
  let start = 0;
  while (start < Math.min(old.length, now.length) && old[start] === now[start]) start += 1;
  let end = 0;
  while (end < Math.min(old.length, now.length) - start && old.at(-1 - end) === now.at(-1 - end)) end += 1;
  const [was, is] = [old.slice(start, old.length - end), now.slice(start, now.length - end)];
  if (was.length * is.length > MOST_PAIRS) return [...without(was, is).map((line) => `- ${line}`), ...without(is, was).map((line) => `+ ${line}`)];
  return lineDiff(was, is, start);
}

function answerEdits(open: Open, { text }: ExpectedDocument, runs: readonly Run[], readable: boolean): string {
  const lines: string[] = [];
  const held = (exported: string): string => (readable ? exported : sha([exported]));
  for (const { seed, steps } of runs) {
    lines.push(`seed ${seed}`);
    const [first, doc] = [open(text), open(text)];
    const states = [held(doc.exported())];
    const result = (after: string): string[] => (readable ? changedLines(states.at(-1) ?? '', after) : [after]);
    steps.forEach((step, at) => {
      lines.push(`${STEP}${JSON.stringify(step)}`);
      if (!apply(first, doc, step, at + 1)) {
        lines.push('refused');
        return;
      }
      const after = held(doc.exported());
      lines.push(...result(after));
      states.push(after);
    });
    lines.push('export with a new CreationInfo', ...result(held(doc.editedExport(EXPORTED_AT, '1.0.0') ?? 'none')));
    const forward = states.map((_, at) => at).slice(1);
    const back = forward.map((at) => at - 1).reverse();
    for (const [move, order] of [['undo', back], ['redo', forward]] as const) {
      for (const at of order) {
        doc[move]();
        if (held(doc.exported()) !== states[at]) lines.push(`${move} to state ${at} gives another document`);
      }
    }
  }
  return `${lines.join('\n')}\n`;
}

// The files. A readable one holds one answer. HASHES holds a line for each other answer, and EDITS a part for each document.

const fileOf = (name: string): string => repoPath('test', 'expected', name);
const kept = (name: string): string => (existsSync(fileOf(name)) ? readFileSync(fileOf(name), 'utf8') : '');
const inFiles = (heavy: boolean | undefined, name: string): string => (heavy ? `agl-${name}` : name);
const HASHES = 'hashes.txt';
const EDITS = 'edits.txt';

function readableFile(name: string, question: string): string | null {
  const folder = READABLE[name];
  return folder !== undefined && (Object.hasOwn(TEXTS, question) || (question === 'edits' && EDITS_READABLE.includes(name))) ? `${folder}/${question}.txt` : null;
}

// Every answer that the files hold: by document, and then by question.
function readKept(heavy: boolean): Map<string, Map<string, string>> {
  const found = new Map<string, Map<string, string>>();
  const add = (name: string, question: string, text: string): void => {
    found.set(name, (found.get(name) ?? new Map<string, string>()).set(question, text));
  };
  for (const line of kept(inFiles(heavy, HASHES)).split('\n')) {
    const [hash, name, question] = line.split(' ');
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

function runsOf(document: ExpectedDocument): Run[] {
  const runs = keptRuns(keptOf(document).get('edits') ?? '');
  if (runs.length > 0) return runs;
  return (EDITS_READABLE.includes(document.name) ? [1, 2, 3] : [parseInt(sha([document.name]).slice(0, 8), 16)]).map((seed) => chooseRun(document, seed));
}

const AGL_QUESTIONS = ['rows', 'document-tab', 'graph', 'export'];

// Each answer in the form in which it is kept.
function* answers(open: Open, document: ExpectedDocument): Generator<{ question: string; now: string }> {
  let doc: Answers;
  try {
    doc = open(document.text, document);
  } catch {
    yield { question: 'open', now: 'refused' };
    return;
  }
  for (const [question, ask] of Object.entries(QUESTIONS)) {
    if (document.heavy && !AGL_QUESTIONS.includes(question)) continue;
    yield { question, now: readableFile(document.name, question) === null ? sha(ask(doc)) : `${[...ask(doc)].join('\n')}\n` };
  }
  if (!document.vex && !document.before) yield { question: 'edits', now: answerEdits(open, document, runsOf(document), EDITS_READABLE.includes(document.name)) };
}

export function writeExpected(open: Open, documents: readonly ExpectedDocument[]): void {
  const files = new Map<string, string>();
  for (const document of documents) {
    for (const { question, now } of answers(open, document)) {
      const add = (name: string, text: string): void => { files.set(name, `${files.get(name) ?? ''}${text}`); };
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

// The answer as text, also when a hash is kept.
export function* answerText(open: Open, document: ExpectedDocument, question: string): Generator<string> {
  if (question === 'edits') yield answerEdits(open, document, runsOf(document), !document.heavy);
  else for (const line of QUESTIONS[question]?.(open(document.text, document)) ?? []) yield `${line}\n`;
}

const MOST_LINES = 40;

// A message for each answer that is not the kept one.
export function differences(open: Open, document: ExpectedDocument): string[] {
  const found: string[] = [];
  const unasked = new Set(keptOf(document).keys());
  for (const { question, now } of answers(open, document)) {
    unasked.delete(question);
    const was = keptOf(document).get(question) ?? '';
    if (now === was) continue;
    const file = join(tmpdir(), 'spdx3tohtml-expected', document.name.replaceAll('/', '_'), `${question}.txt`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, question === 'open' ? now : [...answerText(open, document, question)].join(''));
    const lines = was.includes('\n') ? changedLines(was, now) : [];
    found.push([`${document.name}: the answer to "${question}" is not the kept one. The new answer is in ${file}`, ...lines.slice(0, MOST_LINES), ...(lines.length > MOST_LINES ? [`and ${lines.length - MOST_LINES} more lines`] : [])].join('\n'));
  }
  return [...found, ...[...unasked].map((question) => `${document.name}: nothing asked the kept question "${question}"`)];
}
