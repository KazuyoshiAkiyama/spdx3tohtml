import { coder, hashId, NO_ID, OVERFLOW_CODE, TYPE_CODES, type PartDigest } from './digest.ts';
import { TAB_IDS, type TabId } from './tabs.ts';

const EMPTY_SLOT = -1;

// partOf and type are indexed by the position of the element in @graph, idHashPairs by twice it.
export interface Facts {
  count: number;
  partOf: Uint32Array;
  type: Uint16Array;
  typeNames: readonly string[];
  tabRows: Readonly<Record<TabId, Uint32Array>>;
  // The row after the last row of each relationship of tabRows.relationships on its tab.
  relationshipRowEnds: Float64Array;
  idHashPairs: Uint32Array;
  idTable: Int32Array;
}

const DOCUMENT = TAB_IDS.indexOf('document');
const OTHER = TAB_IDS.indexOf('other');

const tableSize = (count: number): number => 2 ** Math.ceil(Math.log2(Math.max(2, count * 2)));

const hashIs = (idHashPairs: Uint32Array, position: number, low: number, high: number): boolean => idHashPairs[position * 2] === low && idHashPairs[position * 2 + 1] === high;

const scratch = new Uint32Array(2);

// Linear probing from the low word, so the positions of one hash come in input order.
// The caller compares the id when it reads the element: two ids can share a hash.
export function positionsOf(facts: Pick<Facts, 'idHashPairs' | 'idTable'>, id: string): number[] {
  hashId(id, scratch, 0);
  const [low = NO_ID, high = 0] = scratch;
  const mask = facts.idTable.length - 1;
  const found: number[] = [];
  for (let slot = low & mask; ; slot = (slot + 1) & mask) {
    const position = facts.idTable[slot] ?? EMPTY_SLOT;
    if (position === EMPTY_SLOT) return found;
    if (hashIs(facts.idHashPairs, position, low, high)) found.push(position);
  }
}

export const relationshipRowCount = (facts: Facts): number => facts.relationshipRowEnds.at(-1) ?? 0;

export function typeCounts(facts: Facts): Map<string, number> {
  const perCode = new Float64Array(facts.typeNames.length);
  for (const code of facts.type) perCode[code] = (perCode[code] ?? 0) + 1;
  const counts = new Map<string, number>();
  facts.typeNames.forEach((name, code) => {
    if (perCode[code]) counts.set(name, perCode[code]);
  });
  return counts;
}

export function factsBuilder(count: number): { add(part: number, keys: Uint32Array, digest: PartDigest): void; done(): Facts } {
  const partOf = new Uint32Array(count);
  const type = new Uint16Array(count);
  const tab = new Uint8Array(count);
  const idHashPairs = new Uint32Array(count * 2);
  const relationshipRows = new Uint32Array(count);
  const types = coder(TYPE_CODES);

  return {
    add(part, keys, digest) {
      const codes = digest.partTypeNames.map(types.code);
      keys.forEach((position, at) => {
        partOf[position] = part;
        type[position] = codes[digest.type[at] ?? OVERFLOW_CODE] ?? OVERFLOW_CODE;
        tab[position] = digest.tab[at] ?? OTHER;
        idHashPairs[position * 2] = digest.idHashPairs[at * 2] ?? NO_ID;
        idHashPairs[position * 2 + 1] = digest.idHashPairs[at * 2 + 1] ?? 0;
        relationshipRows[position] = digest.relationshipRows[at] ?? 0;
      });
    },
    done() {
      const idTable = new Int32Array(tableSize(count)).fill(EMPTY_SLOT);
      const mask = idTable.length - 1;
      for (let position = 0; position < count; position += 1) {
        const low = idHashPairs[position * 2] ?? NO_ID;
        if (low === NO_ID) continue;
        let slot = low & mask;
        while ((idTable[slot] ?? EMPTY_SLOT) !== EMPTY_SLOT) slot = (slot + 1) & mask;
        idTable[slot] = position;
      }
      demoteLaterDocuments(tab);
      const tabRows = tabRowsOf(tab);
      let rows = 0;
      const relationshipRowEnds = Float64Array.from(tabRows.relationships, (position) => (rows += relationshipRows[position] ?? 0));
      return { count, partOf, type, typeNames: types.names, tabRows, relationshipRowEnds, idHashPairs, idTable };
    },
  };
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
