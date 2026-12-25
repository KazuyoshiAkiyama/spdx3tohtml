import { coder, hashId, NO_ID, OVERFLOW_CODE, TYPE_CODES, type PartIndex } from './part-index.ts';
import { withIncoming, type Edges, type Links } from './links.ts';
import { TAB_IDS, type TabId } from './tabs.ts';

const EMPTY_SLOT = -1;

export interface ElementColumns {
  partOf: Uint32Array;
  type: Uint16Array;
  typeNames: readonly string[];
  tabRows: Readonly<Record<TabId, Uint32Array>>;
  // The row after the last row of each relationship of tabRows.relationships on its tab.
  relationshipRowEnds: Float64Array;
  idHashPairs: Uint32Array;
  idTable: Int32Array;
  // A target is resolved by the 64-bit hash of its id, so two ids of one hash are one target. A consumer that shows the id
  // reads it from the source of the edge, and one that counts or names a target by position compares the id there first.
  // Null when memory did not suffice for the links: the rest of the document stays readable.
  links: Links | null;
}

interface PartEdges {
  keys: Uint32Array;
  edges: Edges;
  namedHashPairs: Uint32Array;
}

export interface UnresolvedEdges {
  idHashPairs: Uint32Array;
  parts: PartEdges[];
}

export type IdLookupAndLinks = Pick<ElementColumns, 'idHashPairs' | 'idTable' | 'links'>;

const DOCUMENT = TAB_IDS.indexOf('document');
const OTHER = TAB_IDS.indexOf('other');

const emptyTable = (count: number): Int32Array => new Int32Array(2 ** Math.ceil(Math.log2(Math.max(2, count * 2)))).fill(EMPTY_SLOT);

const hashIs = (hashPairs: Uint32Array, at: number, low: number, high: number): boolean => hashPairs[at * 2] === low && hashPairs[at * 2 + 1] === high;

// The slot of the first entry with this hash, or the empty slot where it would go.
function slotOf(table: Int32Array, hashPairs: Uint32Array, low: number, high: number): number {
  const mask = table.length - 1;
  let slot = low & mask;
  while (table[slot] !== EMPTY_SLOT && !hashIs(hashPairs, table[slot]!, low, high)) slot = (slot + 1) & mask;
  return slot;
}

const scratch = new Uint32Array(2);

// Linear probing from the low word, so the positions of one hash come in input order.
// The caller compares the id when it reads the element: two ids can share a hash.
export function positionsOf(columns: Pick<ElementColumns, 'idHashPairs' | 'idTable'>, id: string): number[] {
  hashId(id, scratch, 0);
  const [low = NO_ID, high = 0] = scratch;
  const mask = columns.idTable.length - 1;
  const found: number[] = [];
  for (let slot = low & mask; ; slot = (slot + 1) & mask) {
    const position = columns.idTable[slot] ?? EMPTY_SLOT;
    if (position === EMPTY_SLOT) return found;
    if (hashIs(columns.idHashPairs, position, low, high)) found.push(position);
  }
}

export const relationshipRowCount = (columns: ElementColumns): number => columns.relationshipRowEnds.at(-1) ?? 0;

export function typeCounts(columns: ElementColumns): Map<string, number> {
  const perCode = new Float64Array(columns.typeNames.length);
  for (const code of columns.type) perCode[code] = (perCode[code] ?? 0) + 1;
  const counts = new Map<string, number>();
  columns.typeNames.forEach((name, code) => {
    if (perCode[code]) counts.set(name, perCode[code]);
  });
  return counts;
}

export function elementColumnsBuilder(count: number): { add(part: number, keys: Uint32Array, partIndex: PartIndex): void; done(): { columns: Omit<ElementColumns, keyof IdLookupAndLinks>; unlinked: UnresolvedEdges } } {
  const partOf = new Uint32Array(count);
  const type = new Uint16Array(count);
  const tab = new Uint8Array(count);
  const idHashPairs = new Uint32Array(count * 2);
  const relationshipRows = new Uint32Array(count);
  const types = coder(TYPE_CODES);
  const parts: PartEdges[] = [];

  return {
    add(part, keys, partIndex) {
      const codes = partIndex.partTypeNames.map(types.code);
      keys.forEach((position, at) => {
        partOf[position] = part;
        type[position] = codes[partIndex.type[at] ?? OVERFLOW_CODE] ?? OVERFLOW_CODE;
        tab[position] = partIndex.tab[at] ?? OTHER;
        idHashPairs[position * 2] = partIndex.idHashPairs[at * 2] ?? NO_ID;
        idHashPairs[position * 2 + 1] = partIndex.idHashPairs[at * 2 + 1] ?? 0;
        relationshipRows[position] = partIndex.relationshipRows[at] ?? 0;
      });
      parts.push({ keys, edges: partIndex.edges, namedHashPairs: partIndex.namedHashPairs });
    },
    done() {
      demoteLaterDocuments(tab);
      const tabRows = tabRowsOf(tab);
      let rows = 0;
      const relationshipRowEnds = Float64Array.from(tabRows.relationships, (position) => (rows += relationshipRows[position] ?? 0));
      return { columns: { partOf, type, typeNames: types.names, tabRows, relationshipRowEnds }, unlinked: { idHashPairs, parts } };
    },
  };
}

export const unlinkedBuffers = ({ idHashPairs, parts }: UnresolvedEdges): ArrayBuffer[] =>
  [idHashPairs, ...parts.flatMap(({ keys, edges, namedHashPairs }) => [keys, edges.start, edges.target, edges.code, namedHashPairs])].map((array) => array.buffer as ArrayBuffer);

export const linkedBuffers = ({ idHashPairs, idTable, links }: IdLookupAndLinks): ArrayBuffer[] =>
  [idHashPairs, idTable, ...(links ? Object.values(links) : [])].map((array) => array.buffer as ArrayBuffer);

function idTableOf(idHashPairs: Uint32Array): Int32Array {
  const count = idHashPairs.length / 2;
  const idTable = emptyTable(count);
  const mask = idTable.length - 1;
  for (let position = 0; position < count; position += 1) {
    const low = idHashPairs[position * 2] ?? NO_ID;
    if (low === NO_ID) continue;
    let slot = low & mask;
    while ((idTable[slot] ?? EMPTY_SLOT) !== EMPTY_SLOT) slot = (slot + 1) & mask;
    idTable[slot] = position;
  }
  return idTable;
}

export function linked({ idHashPairs, parts }: UnresolvedEdges): IdLookupAndLinks {
  const idTable = idTableOf(idHashPairs);
  try {
    return { idHashPairs, idTable, links: linksOfParts(idHashPairs, idTable, parts) };
  } catch (error) {
    // An allocation that fails throws a RangeError.
    if (error instanceof RangeError) return { idHashPairs, idTable, links: null };
    throw error;
  }
}

// Empties parts as it goes, so that the edges of a part can leave memory once they are placed.
function linksOfParts(idHashPairs: Uint32Array, idTable: Int32Array, parts: PartEdges[]): Links {
  const count = idHashPairs.length / 2;
  const start = new Uint32Array(count + 1);
  for (const { keys, edges } of parts) keys.forEach((position, at) => { start[position + 1] = edges.start[at + 1]! - edges.start[at]!; });
  for (let position = 0; position < count; position += 1) start[position + 1]! += start[position]!;
  const target = new Uint32Array(start[count]!);
  const code = new Uint8Array(start[count]!);
  const missed: number[] = [];
  for (let part = parts.pop(); part !== undefined; part = parts.pop()) {
    const { keys, edges, namedHashPairs } = part;
    const targets = new Uint32Array(namedHashPairs.length / 2);
    for (let at = 0; at < targets.length; at += 1) {
      const low = namedHashPairs[at * 2]!;
      const high = namedHashPairs[at * 2 + 1]!;
      const position = idTable[slotOf(idTable, idHashPairs, low, high)]!;
      targets[at] = position === EMPTY_SLOT ? count + missed.push(low, high) / 2 - 1 : position;
    }
    keys.forEach((position, at) => {
      const first = edges.start[at]!;
      const end = edges.start[at + 1]!;
      const into = start[position]!;
      for (let edge = first; edge < end; edge += 1) {
        target[into + edge - first] = targets[edges.target[edge]!]!;
        code[into + edge - first] = edges.code[edge]!;
      }
    });
  }
  return withIncoming({ start, target, code }, numberUnknown(target, count, Uint32Array.from(missed)));
}

// Until here a target past the elements is one miss of one part. Gives the misses of one hash one number, in edge order,
// and returns the number of targets.
function numberUnknown(target: Uint32Array, count: number, missedHashPairs: Uint32Array): number {
  const table = emptyTable(missedHashPairs.length / 2);
  const numbers = new Uint32Array(missedHashPairs.length / 2);
  let targets = count;
  for (let edge = 0; edge < target.length; edge += 1) {
    const miss = target[edge]! - count;
    if (miss < 0) continue;
    const slot = slotOf(table, missedHashPairs, missedHashPairs[miss * 2]!, missedHashPairs[miss * 2 + 1]!);
    if (table[slot] === EMPTY_SLOT) {
      table[slot] = miss;
      numbers[miss] = targets++;
    }
    target[edge] = numbers[table[slot]!]!;
  }
  return targets;
}

// Only the first SpdxDocument is the Document tab. A later one is on Other.
function demoteLaterDocuments(tab: Uint8Array): void {
  const first = tab.indexOf(DOCUMENT);
  for (let position = first + 1; first >= 0 && position < tab.length; position += 1) if (tab[position] === DOCUMENT) tab[position] = OTHER;
}

function tabRowsOf(tab: Uint8Array): Record<TabId, Uint32Array> {
  const sizes = new Uint32Array(TAB_IDS.length);
  for (const code of tab) sizes[code] = (sizes[code] ?? 0) + 1;
  const rows = TAB_IDS.map((_, code) => new Uint32Array(sizes[code] ?? 0));
  const filled = new Uint32Array(TAB_IDS.length);
  tab.forEach((code, position) => {
    const row = filled[code] ?? 0;
    filled[code] = row + 1;
    const into = rows[code];
    if (into) into[row] = position;
  });
  const of = (id: TabId): Uint32Array => rows[TAB_IDS.indexOf(id)] ?? new Uint32Array();
  return { packages: of('packages'), vulnerabilities: of('vulnerabilities'), files: of('files'), licenses: of('licenses'), relationships: of('relationships'), document: of('document'), other: of('other') };
}
