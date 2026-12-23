import { coder, FROM, hashId, NO_ID, TO, TYPE_CODES, type PartDigest } from './digest.ts';
import { TAB_IDS, type TabId } from './tabs.ts';

// The position of an id that the document does not define, and of an empty slot of idTable.
export const NO_POSITION = -1;

export interface CsrByPosition {
  start: Uint32Array;
  target: Int32Array;
  key: Uint8Array;
}

// Indexed by the position of the element in @graph, idHash by twice it.
export interface Facts {
  count: number;
  partOf: Uint32Array;
  type: Uint16Array;
  typeNames: readonly string[];
  tabRows: Readonly<Record<TabId, Uint32Array>>;
  idHash: Uint32Array;
  idTable: Int32Array;
  links: CsrByPosition;
}

const DOCUMENT = TAB_IDS.indexOf('document');
const OTHER = TAB_IDS.indexOf('other');

const tableSize = (count: number): number => 2 ** Math.ceil(Math.log2(Math.max(2, count * 2)));

// Linear probing from the low word, so the positions of one hash come in input order.
function matching(facts: Pick<Facts, 'idHash' | 'idTable'>, low: number, high: number, found: number[] | null): number {
  const mask = facts.idTable.length - 1;
  for (let slot = low & mask; ; slot = (slot + 1) & mask) {
    const position = facts.idTable[slot] ?? NO_POSITION;
    if (position === NO_POSITION) return NO_POSITION;
    if (facts.idHash[position * 2] !== low || facts.idHash[position * 2 + 1] !== high) continue;
    if (found === null) return position;
    found.push(position);
  }
}

const scratch = new Uint32Array(2);

// The caller compares the id when it reads the element: two ids can share a hash.
export function positionsOf(facts: Pick<Facts, 'idHash' | 'idTable'>, id: string): number[] {
  hashId(id, scratch, 0);
  const found: number[] = [];
  matching(facts, scratch[0] ?? 0, scratch[1] ?? 0, found);
  return found;
}

export function factsBuilder(count: number): { add(part: number, keys: Uint32Array, digest: PartDigest): void; done(): Facts } {
  const partOf = new Uint32Array(count);
  const type = new Uint16Array(count);
  const tab = new Uint8Array(count);
  const idHash = new Uint32Array(count * 2);
  const start = new Uint32Array(count + 1);
  const types = coder(TYPE_CODES);
  const pending: { keys: Uint32Array; digest: PartDigest }[] = [];

  return {
    add(part, keys, digest) {
      const codes = digest.typeNames.map(types.code);
      keys.forEach((position, at) => {
        partOf[position] = part;
        type[position] = codes[digest.type[at] ?? 0] ?? 0;
        tab[position] = digest.tab[at] ?? OTHER;
        idHash[position * 2] = digest.idHash[at * 2] ?? NO_ID;
        idHash[position * 2 + 1] = digest.idHash[at * 2 + 1] ?? 0;
        start[position + 1] = digest.linkCount[at] ?? 0;
      });
      pending.push({ keys, digest });
    },
    done() {
      const idTable = new Int32Array(tableSize(count)).fill(NO_POSITION);
      const mask = idTable.length - 1;
      for (let position = 0; position < count; position += 1) {
        const low = idHash[position * 2] ?? NO_ID;
        if (low === NO_ID) continue;
        let slot = low & mask;
        while ((idTable[slot] ?? NO_POSITION) !== NO_POSITION) slot = (slot + 1) & mask;
        idTable[slot] = position;
      }
      const lookup = { idHash, idTable };
      for (let position = 0; position < count; position += 1) start[position + 1] = (start[position + 1] ?? 0) + (start[position] ?? 0);
      const total = start[count] ?? 0;
      const links: CsrByPosition = { start, target: new Int32Array(total), key: new Uint8Array(total) };
      for (const { keys, digest } of pending.splice(0)) {
        let link = 0;
        keys.forEach((position, at) => {
          let into = start[position] ?? 0;
          for (let end = link + (digest.linkCount[at] ?? 0); link < end; link += 1, into += 1) {
            links.key[into] = digest.linkKey[link] ?? 0;
            links.target[into] = matching(lookup, digest.linkHash[link * 2] ?? 0, digest.linkHash[link * 2 + 1] ?? 0, null);
          }
        });
      }
      demoteLaterDocuments(tab);
      return { count, partOf, type, typeNames: types.names, tabRows: tabRowsOf(tab), idHash, idTable, links };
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
  return Object.fromEntries(TAB_IDS.map((id, code) => [id, rows[code] ?? new Uint32Array()])) as Record<TabId, Uint32Array>;
}

export function relationshipRows(facts: Facts): number {
  let rows = 0;
  for (const position of facts.tabRows.relationships) {
    let from = 0;
    let to = 0;
    for (let link = facts.links.start[position] ?? 0; link < (facts.links.start[position + 1] ?? 0); link += 1) {
      if (facts.links.key[link] === FROM) from += 1;
      else if (facts.links.key[link] === TO) to += 1;
    }
    rows += Math.max(1, from) * Math.max(1, to);
  }
  return rows;
}
