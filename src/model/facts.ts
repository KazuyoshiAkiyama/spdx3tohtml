import { coder, hashId, KIND_CODES, LINK_KEYS, TYPE_CODES, type PartDigest } from './digest.ts';
import { TAB_IDS, type TabId } from './tables.ts';

// Compressed sparse rows: the entries of position p are start[p] to start[p + 1] - 1.
export interface Links {
  start: Uint32Array;
  target: Int32Array;
  key: Uint8Array;
}

// Every array is indexed by the position of the element in the input @graph. A target of -1 is an id that the document does not define.
export interface Facts {
  count: number;
  partOf: Uint32Array;
  type: Uint16Array;
  typeNames: readonly string[];
  kind: Uint8Array;
  kindNames: readonly string[];
  tabRows: Readonly<Record<TabId, Uint32Array>>;
  idHash: Uint32Array;
  idTable: Int32Array;
  links: Links;
  back: Links;
  labels: readonly Uint8Array[];
}

const FROM = LINK_KEYS.indexOf('from');
const TO = LINK_KEYS.indexOf('to');
const DOCUMENT = TAB_IDS.indexOf('document');
const OTHER = TAB_IDS.indexOf('other');

const tableSize = (count: number): number => 2 ** Math.ceil(Math.log2(Math.max(2, count * 2)));

// Linear probing from the low word, so the positions of one hash come in input order.
function matching(facts: Pick<Facts, 'idHash' | 'idTable'>, low: number, high: number, found: number[] | null): number {
  const mask = facts.idTable.length - 1;
  for (let slot = low & mask; ; slot = (slot + 1) & mask) {
    const position = facts.idTable[slot] ?? -1;
    if (position < 0) return -1;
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

export function factsBuilder(count: number, partCount: number): { add(part: number, keys: Uint32Array, digest: PartDigest): void; done(): Facts } {
  const partOf = new Uint32Array(count);
  const type = new Uint16Array(count);
  const kind = new Uint8Array(count);
  const tab = new Uint8Array(count);
  const idHash = new Uint32Array(count * 2);
  const start = new Uint32Array(count + 1);
  const typeNames: string[] = [''];
  const kindNames: string[] = [''];
  const typeCode = coder(typeNames, TYPE_CODES);
  const kindCode = coder(kindNames, KIND_CODES);
  const labels: Uint8Array[] = new Array(partCount);
  const pending: { keys: Uint32Array; digest: PartDigest }[] = [];

  return {
    add(part, keys, digest) {
      const types = digest.typeNames.map(typeCode);
      const kinds = digest.kindNames.map(kindCode);
      keys.forEach((position, at) => {
        partOf[position] = part;
        type[position] = types[digest.type[at] ?? 0] ?? 0;
        kind[position] = kinds[digest.kind[at] ?? 0] ?? 0;
        tab[position] = digest.tab[at] ?? OTHER;
        idHash[position * 2] = digest.idHash[at * 2] ?? 0;
        idHash[position * 2 + 1] = digest.idHash[at * 2 + 1] ?? 0;
        start[position + 1] = digest.linkCount[at] ?? 0;
      });
      labels[part] = digest.labels;
      pending.push({ keys, digest });
    },
    done() {
      const idTable = new Int32Array(tableSize(count)).fill(-1);
      const mask = idTable.length - 1;
      for (let position = 0; position < count; position += 1) {
        const low = idHash[position * 2] ?? 0;
        if (low === 0) continue;
        let slot = low & mask;
        while ((idTable[slot] ?? -1) >= 0) slot = (slot + 1) & mask;
        idTable[slot] = position;
      }
      const lookup = { idHash, idTable };
      for (let position = 0; position < count; position += 1) start[position + 1] = (start[position + 1] ?? 0) + (start[position] ?? 0);
      const total = start[count] ?? 0;
      const links: Links = { start, target: new Int32Array(total), key: new Uint8Array(total) };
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
      return { count, partOf, type, typeNames, kind, kindNames, tabRows: tabRowsOf(tab), idHash, idTable, links, back: reversed(links, count), labels };
    },
  };
}

function reversed(links: Links, count: number): Links {
  const start = new Uint32Array(count + 1);
  for (const target of links.target) if (target >= 0) start[target + 1] = (start[target + 1] ?? 0) + 1;
  for (let position = 0; position < count; position += 1) start[position + 1] = (start[position + 1] ?? 0) + (start[position] ?? 0);
  const fill = start.slice(0, count);
  const back: Links = { start, target: new Int32Array(start[count] ?? 0), key: new Uint8Array(start[count] ?? 0) };
  for (let source = 0; source < count; source += 1) {
    for (let link = links.start[source] ?? 0; link < (links.start[source + 1] ?? 0); link += 1) {
      const target = links.target[link] ?? -1;
      if (target < 0) continue;
      const into = fill[target] ?? 0;
      fill[target] = into + 1;
      back.target[into] = source;
      back.key[into] = links.key[link] ?? 0;
    }
  }
  return back;
}

// Only the first SpdxDocument is the Document tab. A later one is on Other.
function tabRowsOf(tab: Uint8Array): Record<TabId, Uint32Array> {
  const first = tab.indexOf(DOCUMENT);
  for (let position = first + 1; first >= 0 && position < tab.length; position += 1) if (tab[position] === DOCUMENT) tab[position] = OTHER;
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

// A relationship is one row for each pair of its ends, and at least one row.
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
