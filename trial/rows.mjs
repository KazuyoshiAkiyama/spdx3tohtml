// The rows of a view as the table page reads them. Cells are made when they are drawn.
import { TAB_CELL_KINDS } from '../src/model/tables.ts';
import { parseDocument } from '../src/model/document.ts';
import { vexFindings } from '../src/model/vex.ts';
import { webAddress } from '../src/model/web-address.ts';
import { decodeLone, NONE } from './format.mjs';

// The order of COLUMNS in trial/kernel/src/cells.rs, each with the property that it shows.
const PROPERTY = {
  name: '', id: '', type: '', version: 'software_packageVersion', supplier: 'suppliedBy', originator: 'originatedBy', download: 'software_downloadLocation', hashes: 'verifiedUsing',
  homePage: 'software_homePage', concluded: '', declared: '', copyright: 'software_copyrightText', purl: '', cpe: '', notice: '', comment: 'comment', purpose: 'software_primaryPurpose',
  files: '', dependencyCount: '', dependencies: '', vex: '', vulnerabilities: '', kind: '', package: '', fromFile: 'software_snippetFromFile', contentType: 'contentType',
};
export const COLUMNS = Object.keys(PROPERTY);
const HASH_SHOWN = 12;

const columnsOf = (tab) => COLUMNS.filter((id) => TAB_CELL_KINDS[tab][id] !== undefined);
const firstLine = (text) => text.split(/\r?\n/, 1)[0];

function cellOf(id, kind, index, parts) {
  const key = PROPERTY[id], source = key === '' ? {} : { source: { index, key } };
  const [{ text, number } = { text: '', number: 0 }] = parts;
  if (kind === 'number') return { kind, value: number };
  if (kind === 'chips') return { kind, chips: parts.map(({ text, second, number }) => ({ index: number === NONE ? null : number, id: second, label: text })), withoutPackage: id === 'package' && parts.length === 0, ...source };
  if (id === 'notice') return { kind, first: firstLine(text), values: parts.map((part) => part.text) };
  if (id === 'hashes') return { kind, first: text.length > number + HASH_SHOWN ? `${text.slice(0, number + HASH_SHOWN)}…` : text, values: parts.map((part) => part.text), ...source };
  if (id === 'id') return { kind, text, identifier: true, ...(number === 0 ? {} : { source: { index, key: number === 1 ? 'spdxId' : '@id' } }) };
  if (id === 'name') return number === 1 ? { kind, text, identifier: true } : { kind, text };
  if (id === 'copyright' || id === 'comment') { const cut = firstLine(text); return { kind, text: cut, ...(cut === text ? {} : { whole: text }), ...source }; }
  if (id === 'download') { const href = webAddress(text); return { kind, text, ...(href === null ? {} : { href }), ...source }; }
  return { kind, text, ...source };
}

// given: the cells of vex and vulnerabilities, a map for each by element.
export function rowsOf(tab, { words, bytes }, count, given) {
  const ids = columnsOf(tab), kinds = TAB_CELL_KINDS[tab], ends = words.subarray(count, count + count * ids.length), parts = words.subarray(count + ends.length);
  const partAt = (at) => {
    const [text, second, number] = parts.subarray(at * 3, at * 3 + 3), start = at === 0 ? 0 : parts[at * 3 - 2];
    return { text: decodeLone(bytes.subarray(start, text)), second: decodeLone(bytes.subarray(text, second)), number };
  };
  return Array.from({ length: count }, (_, row) => {
    const index = words[row];
    let made;
    const make = () => Object.fromEntries(ids.map((id, column) => {
      if (given[id]) return [id, given[id](index)];
      const at = row * ids.length + column, from = at === 0 ? 0 : ends[at - 1];
      return [id, cellOf(id, kinds[id], index, Array.from({ length: ends[at] - from }, (_, i) => partAt(from + i)))];
    }));
    return { key: String(index), index, marked: false, cells: () => (made ??= make()) };
  });
}

// The cells of the two columns that only TypeScript computes, for the kernel and for the rows. The rule of today runs on the part of the document that it reads.
export function givenCells(side) {
  const { positions, graph } = side.security();
  const found = vexFindings(parseDocument(`{"@graph":${graph}}`)), inWhole = (map) => new Map(Array.from(map, ([at, value]) => [positions[at], value]));
  const badges = inWhole(found.badges), byProduct = inWhole(found.byProduct);
  const statuses = (index) => ({ kind: 'statuses', statuses: badges.get(index) ?? [] });
  const findings = (index) => ({ kind: 'findings', findings: (byProduct.get(index) ?? []).map(({ key, vulnerability, claims }) => {
    const status = claims.at(-1)?.status;
    return { key, label: vulnerability, ...(status === undefined ? {} : { status }) };
  }) });
  const cells = [
    ...Array.from(badges.keys(), (element) => ({ column: COLUMNS.indexOf('vex'), element, items: statuses(element).statuses.map(({ status, count }) => ({ value: status, shown: `${status} ${count}` })) })),
    ...Array.from(byProduct.keys(), (element) => ({ column: COLUMNS.indexOf('vulnerabilities'), element, items: findings(element).findings.map(({ label, status }) => ({ value: label, shown: status === undefined ? label : `${label} ${status}` })) })),
  ];
  return { cells, vex: statuses, vulnerabilities: findings };
}
