import { propertyCell, type Cell, type Chip } from '../../src/model/cell.ts';
import { classAssignment, isKindOf, primaryType } from '../../src/model/classify.ts';
import { elementId, endpoints, refIds, type SpdxDocument } from '../../src/model/document.ts';
import { openText } from '../../src/kernel/node.ts';
import { tableView } from '../../src/kernel/index.ts';
import { documentIndex, identifiersOf, inlineOrReferencedNodes, PACKAGE_URL_TYPES, type DocumentIndex, type NodeLookup } from '../../src/model/index.ts';
import { str, type JsonObject } from '../../src/model/json.ts';
import { otherOrder } from '../../src/model/tab-rules.ts';
import { chipFor, chips, documentSections, LICENSE_RELATIONSHIPS, profileTitle, propertyColumnId, strings, tabProperties, text, wholeText, withoutSource, type Cells, type DocumentSection, type PropertyKeys, type Row } from '../../src/model/tables.ts';
import { displayName, nodeLabel, type GridTab, type TabId } from '../../src/model/tabs.ts';
import { NO_VEX, detailsOfClaim, overriddenClaims, SPDX_SOURCE, vexFindings, type Finding, type VexFindings, type VexStatement } from '../../src/model/vex.ts';
import { LINK_PROPERTIES, webAddress } from '../../src/model/web-address.ts';
import { asRow, TableCells, type BuiltRow } from './table-cells.ts';
import { dependenciesOf, itemsOf, licenseUsers, positionsIn, relatedTargets, tabAt, tableIndexOf, type TableIndex } from './table-index.ts';

interface Related {
  tableIndex: TableIndex;
  security: VexFindings;
}

interface RowContext extends Related {
  within: ReadonlySet<number> | null;
  scope: number | null;
}

const rowsByRoot = new WeakMap<JsonObject, WeakMap<readonly VexStatement[], Map<string, readonly Row[]>>>();

const SCOPE_TABS: ReadonlySet<TabId> = new Set<TabId>(['packages', 'files', 'licenses']);

export function scopeIndex(doc: SpdxDocument, id: string | null): number | null {
  if (id === null) return null;
  const at = documentIndex(doc).first(id);
  return at !== undefined && SCOPE_TABS.has(tabAt(tableIndexOf(doc), at) ?? 'other') ? at : null;
}

function isPackageScope(doc: SpdxDocument, scope: number | null): boolean {
  return scope !== null && tabAt(tableIndexOf(doc), scope) === 'packages';
}

function scopeContents(doc: SpdxDocument, scope: number): ReadonlySet<number> {
  return new Set([scope, ...itemsOf(tableIndexOf(doc).contents, scope)]);
}

const NO_KEYS: PropertyKeys = { packages: [], vulnerabilities: [], files: [], licenses: [], relationships: [], other: [] };

export function tabCounts(doc: SpdxDocument, scope: number | null, keys: PropertyKeys = NO_KEYS, vex: readonly VexStatement[] = NO_VEX): Readonly<Record<TabId, number>> {
  const counts = { ...tableIndexOf(doc).counts, vulnerabilities: tabRows(doc, 'vulnerabilities', scope, keys.vulnerabilities, vex).length };
  if (scope === null) return counts;
  return { ...counts, files: tabRows(doc, 'files', scope, keys.files).length, relationships: tabRows(doc, 'relationships', scope, keys.relationships).length };
}

export function tabRows(doc: SpdxDocument, tab: GridTab, scope: number | null, keys: readonly string[] = [], vex: readonly VexStatement[] = NO_VEX): readonly Row[] {
  const byVex = rowsByRoot.get(doc.root) ?? new WeakMap<readonly VexStatement[], Map<string, readonly Row[]>>();
  rowsByRoot.set(doc.root, byVex);
  const cache = byVex.get(vex) ?? new Map<string, readonly Row[]>();
  byVex.set(vex, cache);
  const scoped = tab === 'other' ? null : scope;
  const wanted = [...new Set(keys)].sort();
  const key = `${tab}\u0000${scoped ?? ''}\u0000${wanted.join('\u0000')}`;
  const known = cache.get(key);
  if (known) return known;
  const built = buildRows(doc, tab, scoped, wanted, vex);
  cache.set(key, built);
  return built;
}

function propertyCells(lookup: NodeLookup, tab: GridTab, obj: JsonObject, at: number, keys: readonly string[]): Cells {
  const properties = tabProperties(tab);
  return Object.fromEntries(keys.map((key) => {
    const cell = propertyCell(obj, at, key, properties.get(key), (ids, source) => chips(lookup, ids, source));
    return [propertyColumnId(key), LINK_PROPERTIES.has(key) ? withAddress(cell) : cell];
  }));
}

function buildRows(doc: SpdxDocument, tab: GridTab, scope: number | null, keys: readonly string[], vex: readonly VexStatement[]): readonly Row[] {
  const index = documentIndex(doc);
  const tableIndex = tableIndexOf(doc);
  const within = scope !== null && isPackageScope(doc, scope) ? scopeContents(doc, scope) : null;
  if (tab === 'vulnerabilities') return vulnerabilityRows(doc, index, tableIndex, within, keys, vex).map(asRow);
  const context = { tableIndex, security: vexFindings(doc, vex), within, scope };
  const held = tab === 'relationships' ? index.relationships : positionsIn(tableIndex, tab);
  const order = tab === 'other' ? otherOrder(Uint32Array.from(held), (at) => primaryType(index.graph[at] ?? {})) : held;
  return new TableCells(order, (at) => placesOf(index, tab, at, context), (at) => builtRows(index, tab, at, keys, context)).rows;
}

function builtRows(lookup: NodeLookup, tab: Exclude<GridTab, 'vulnerabilities'>, at: number, keys: readonly string[], context: RowContext | null): BuiltRow[] {
  const obj = lookup.at(at);
  const places = placesOf(lookup, tab, at, context);
  if (obj === undefined || places.length === 0) return [];
  const own = propertyCells(lookup, tab, obj, at, keys);
  if (tab === 'relationships') return relationshipRows(lookup, obj, at, places, own);
  const cells = { ...cellsFor(tab, lookup, context, obj, at), comment: property(obj, at, 'comment', firstLine), ...own };
  return places.map(({ key, marked }) => ({ key, index: at, cells, marked }));
}

function cellsFor(tab: Exclude<GridTab, 'relationships' | 'vulnerabilities'>, lookup: NodeLookup, related: Related | null, obj: JsonObject, at: number): Cells {
  switch (tab) {
    case 'packages':
      return packageCells(lookup, related, obj, at);
    case 'files':
      return fileCells(lookup, related, obj, at);
    case 'licenses':
      return {
        ...(related && { usedBy: { kind: 'number', value: licenseUsers(lookup, related.tableIndex, at) } }),
        name: { kind: 'link', ...labelOf(obj, displayName(obj)) },
        kind: text(primaryType(obj)),
        text: text(typeof obj['simplelicensing_licenseText'] === 'string' ? 'licenseText' : typeof obj['expandedlicensing_additionText'] === 'string' ? 'additionText' : ''),
        id: identifier(obj, at),
      };
    case 'other': {
      const summary = SUMMARY_KEYS.find((key) => str(obj, key) !== '');
      return {
        name: { kind: 'text', ...labelOf(obj, nodeLabel(obj)), source: { index: at, key: 'name' } },
        type: text(primaryType(obj)),
        purpose: purpose(obj, at),
        profile: text(profileTitle(classAssignment(primaryType(obj))?.profile)),
        summary: summary === undefined ? text('') : property(obj, at, summary),
        id: identifier(obj, at),
      };
    }
    default: {
      const exhaustive: never = tab;
      return exhaustive;
    }
  }
}

function property(obj: JsonObject, at: number, key: string, shown: (value: string) => string = (value) => value): Cell {
  const whole = str(obj, key);
  const cut = shown(whole);
  const source = { index: at, key };
  return cut === whole ? text(whole, source) : { kind: 'text', text: cut, whole, source };
}

const DOWNLOAD = 'software_downloadLocation';

function withAddress(cell: Cell): Cell {
  const href = cell.kind === 'text' ? webAddress(wholeText(cell)) : null;
  return cell.kind === 'text' && href !== null ? { ...cell, href } : cell;
}

function identifier(obj: JsonObject, at: number): Cell {
  const key = ['spdxId', '@id'].find((name) => typeof obj[name] === 'string');
  const cell: Cell = { kind: 'text', text: elementId(obj) ?? '', identifier: true };
  return key === undefined ? cell : { ...cell, source: { index: at, key } };
}

function labelOf(obj: JsonObject, label: string): { text: string; identifier?: true } {
  return label === elementId(obj) ? { text: label, identifier: true } : { text: label };
}

const SUMMARY_KEYS = ['summary', 'statement', 'description', 'comment'];

function purpose(obj: JsonObject, at: number): Cell {
  return property(obj, at, 'software_primaryPurpose');
}

function references(lookup: NodeLookup, obj: JsonObject, at: number, key: string): Cell {
  return chips(lookup, refIds(obj[key]), { index: at, key });
}

function targetChips(lookup: NodeLookup, tableIndex: TableIndex, targets: readonly number[]): Cell {
  const n = tableIndex.tab.length;
  return { kind: 'chips', chips: targets.flatMap((target) => (target < n ? chipsAt(lookup, [target]) : chipFor(lookup, tableIndex.links.unknown[target - n]!))), withoutPackage: false };
}

function licenseChips(lookup: NodeLookup, tableIndex: TableIndex, at: number, type: (typeof LICENSE_RELATIONSHIPS)[number]): Cell {
  return targetChips(lookup, tableIndex, relatedTargets(tableIndex, at, [type]));
}

function chipsAt(lookup: NodeLookup, positions: readonly number[]): Chip[] {
  return positions.flatMap((at) => {
    const obj = lookup.at(at);
    return obj ? [{ index: at, id: elementId(obj) ?? '', label: displayName(obj) }] : [];
  });
}

const HASH_SHOWN = 12;

function hashes(lookup: NodeLookup, obj: JsonObject, at: number): Cell {
  const values: string[] = [];
  let brief = '';
  for (const item of inlineOrReferencedNodes(lookup, obj['verifiedUsing'])) {
    const hash = str(item, 'hashValue');
    if (hash === '') continue;
    const algorithm = str(item, 'algorithm');
    const lead = algorithm === '' ? '' : `${algorithm}: `;
    if (values.length === 0) brief = `${lead}${hash.length > HASH_SHOWN ? `${hash.slice(0, HASH_SHOWN)}…` : hash}`;
    values.push(`${lead}${hash}`);
  }
  return { kind: 'overflow', first: brief, values, source: { index: at, key: 'verifiedUsing' } };
}

const NO_TEXT = new Set(['', 'NONE', 'NOASSERTION']);

function noticeTexts(obj: JsonObject): string[] {
  return [...strings(obj['software_copyrightText']), ...strings(obj['software_attributionText'])];
}

function packageCells(lookup: NodeLookup, related: Related | null, obj: JsonObject, at: number): Cells {
  const purl = new Set([...strings(obj['software_packageUrl']), ...identifiersOf(lookup, obj['externalIdentifier'], PACKAGE_URL_TYPES)]);
  return {
    ...(related && relatedPackageCells(lookup, related, obj, at)),
    name: { kind: 'link', ...labelOf(obj, nodeLabel(obj)) },
    id: identifier(obj, at),
    type: text(primaryType(obj)),
    version: property(obj, at, 'software_packageVersion'),
    supplier: references(lookup, obj, at, 'suppliedBy'),
    originator: references(lookup, obj, at, 'originatedBy'),
    download: withAddress(property(obj, at, DOWNLOAD)),
    hashes: hashes(lookup, obj, at),
    homePage: withAddress(property(obj, at, 'software_homePage')),
    copyright: property(obj, at, 'software_copyrightText', firstLine),
    purl: text([...purl].join(', ')),
    cpe: text(identifiersOf(lookup, obj['externalIdentifier'], ['cpe22', 'cpe23']).join(', ')),
    purpose: purpose(obj, at),
  };
}

// Only the kernel has the package tree, whose cards this column counts.
const countsOf = new WeakMap<NodeLookup, ReadonlyMap<number, number>>();
function dependencyCount(lookup: NodeLookup, at: number): number {
  let counts = countsOf.get(lookup);
  if (!counts) {
    const view = tableView(openText(JSON.stringify({ '@context': 'c', '@graph': (lookup as DocumentIndex).graph })), { tab: 'packages' }), nodes = view.rows(0, view.count(), 0).rows[0]!;
    countsOf.set(lookup, counts = new Map(view.texts('dependencyCount').map((count, row) => [nodes[row]!, Number(count)])));
  }
  return counts.get(at)!;
}

function relatedPackageCells(lookup: NodeLookup, { tableIndex, security: { badges, byProduct } }: Related, obj: JsonObject, at: number): Cells {
  const own = [...itemsOf(tableIndex.contents, at)];
  const notices = new Set<string>();
  for (const holder of [obj, ...own.map((member) => lookup.at(member))]) {
    if (!holder) continue;
    for (const value of noticeTexts(holder)) if (!NO_TEXT.has(value.trim())) notices.add(value);
  }
  const notice = [...notices];
  const depends = dependenciesOf(tableIndex, at, (target) => { const found = lookup.at(target); return found && primaryType(found); });
  return {
    vex: { kind: 'statuses', statuses: badges.get(at) ?? [] },
    concluded: licenseChips(lookup, tableIndex, at, 'hasConcludedLicense'),
    declared: licenseChips(lookup, tableIndex, at, 'hasDeclaredLicense'),
    notice: { kind: 'overflow', first: firstLine(notice[0] ?? ''), values: notice },
    files: { kind: 'number', value: own.filter((member) => tabAt(tableIndex, member) === 'files').length },
    dependencyCount: { kind: 'number', value: dependencyCount(lookup, at) },
    dependencies: targetChips(lookup, tableIndex, depends),
    vulnerabilities: {
      kind: 'findings',
      findings: (byProduct.get(at) ?? []).map(({ key, vulnerability, claims }) => {
        const status = claims.at(-1)?.status;
        return { key, label: vulnerability, ...(status === undefined ? {} : { status }) };
      }),
    },
  };
}

function firstLine(value: string): string {
  return value.split(/\r?\n/, 1)[0] ?? '';
}

function fileCells(lookup: NodeLookup, related: Related | null, obj: JsonObject, at: number): Cells {
  const snippet = isKindOf(primaryType(obj), 'software_Snippet');
  const owners = related ? [...itemsOf(related.tableIndex.owners, at)] : [];
  return {
    ...(related && {
      package: { kind: 'chips', chips: chipsAt(lookup, owners), withoutPackage: owners.length === 0 },
      concluded: licenseChips(lookup, related.tableIndex, at, 'hasConcludedLicense'),
      declared: licenseChips(lookup, related.tableIndex, at, 'hasDeclaredLicense'),
    }),
    name: { kind: 'link', ...labelOf(obj, nodeLabel(obj)) },
    kind: text(snippet ? 'snippet' : str(obj, 'software_fileKind') === 'directory' ? 'directory' : 'file'),
    purpose: purpose(obj, at),
    fromFile: references(lookup, obj, at, 'software_snippetFromFile'),
    contentType: property(obj, at, 'contentType'),
    hashes: hashes(lookup, obj, at),
    copyright: property(obj, at, 'software_copyrightText', firstLine),
    id: identifier(obj, at),
  };
}

interface RowPlace {
  key: string;
  marked: boolean;
  from?: string;
  to?: string;
}

function placesOf(lookup: NodeLookup, tab: Exclude<GridTab, 'vulnerabilities'>, at: number, context: RowContext | null): RowPlace[] {
  const obj = lookup.at(at);
  const within = context?.within ?? null;
  if (obj === undefined || (tab === 'files' && within !== null && !within.has(at))) return [];
  if (tab !== 'relationships') return [{ key: String(at), marked: at === context?.scope }];
  const ends = endpoints(obj);
  const inScope = (id: string | undefined): boolean => {
    const end = id === undefined ? undefined : lookup.first(id);
    return end !== undefined && within !== null && within.has(end);
  };
  const places: RowPlace[] = [];
  const sources: (string | undefined)[] = ends.from.length > 0 ? ends.from : [undefined];
  const targets: (string | undefined)[] = ends.to.length > 0 ? ends.to : [undefined];
  sources.forEach((from, fromAt) => {
    targets.forEach((to, toAt) => {
      if (within === null || inScope(from) || inScope(to)) places.push({ key: `${at}:${fromAt}:${toAt}`, marked: false, from, to });
    });
  });
  return places;
}

function relationshipRows(lookup: NodeLookup, obj: JsonObject, at: number, places: readonly RowPlace[], generic: Cells): BuiltRow[] {
  const shared = {
    ...generic,
    relationshipType: property(obj, at, 'relationshipType'),
    scope: property(obj, at, 'scope'),
    class: text(primaryType(obj)),
    comment: property(obj, at, 'comment', firstLine),
    id: identifier(obj, at),
  };
  return places.map(({ key, marked, from, to }) => ({
    key,
    index: at,
    cells: {
      ...shared,
      from: chips(lookup, from === undefined ? [] : [from], { index: at, key: 'from' }),
      to: chips(lookup, to === undefined ? [] : [to], { index: at, key: 'to' }),
    },
    marked,
  }));
}

function productCell(lookup: NodeLookup, tableIndex: TableIndex, product: Finding['product']): Cell {
  if (product === null) return text('');
  if (product.kind === 'unmatched') return { kind: 'link', text: product.label, target: null };
  if (product.kind === 'external') return { kind: 'text', text: product.id, identifier: true };
  const obj = lookup.at(product.index);
  if (!obj) return text('');
  const shown = labelOf(obj, displayName(obj));
  return SCOPE_TABS.has(tabAt(tableIndex, product.index) ?? 'other') ? { kind: 'link', ...shown, target: product.index } : { kind: 'text', ...shown };
}

function listCell(values: readonly string[], first = values[0] ?? ''): Cell {
  return { kind: 'overflow', first, values };
}

function vulnerabilityRows(doc: SpdxDocument, lookup: NodeLookup, tableIndex: TableIndex, within: ReadonlySet<number> | null, keys: readonly string[], vex: readonly VexStatement[]): BuiltRow[] {
  const rows: BuiltRow[] = [];
  for (const finding of vexFindings(doc, vex).findings) {
    const { product, element } = finding;
    if (within !== null && !(product?.kind === 'element' && within.has(product.index))) continue;
    const obj = element === null ? undefined : lookup.at(element);
    const last = finding.claims.at(-1);
    const overridden = overriddenClaims(finding);
    const details = last ? detailsOfClaim(last) : [];
    const own = Object.fromEntries(Object.entries(propertyCells(lookup, 'vulnerabilities', obj ?? {}, element ?? -1, keys)).map(([id, cell]) => [id, cell && withoutSource(cell)]));
    rows.push({
      key: finding.key,
      index: element,
      cells: {
        ...own,
        vulnerability: text(finding.vulnerability),
        status: { kind: 'statuses', statuses: last ? [{ status: last.status }] : [] },
        conflict: listCell(overridden, overridden.length === 0 ? '' : `⚠ ${overridden[0]}`),
        product: productCell(lookup, tableIndex, product),
        justification: text(last?.justification ?? ''),
        details: listCell(details, firstLine(details[0] ?? '')),
        comment: withoutSource(property(obj ?? {}, element ?? -1, 'comment', firstLine)),
        assessments: listCell(finding.assessments),
        source: text(last ? last.source ?? SPDX_SOURCE : ''),
        id: { kind: 'text', text: (obj && elementId(obj)) ?? '', identifier: true },
      },
      marked: false,
    });
  }
  return rows;
}

const sectionsByRoot = new WeakMap<JsonObject, readonly DocumentSection[]>();

export function documentTabSections(doc: SpdxDocument): readonly DocumentSection[] {
  const known = sectionsByRoot.get(doc.root);
  if (known) return known;
  const index = documentIndex(doc);
  const document = tableIndexOf(doc).document;
  const typeCounts = new Map<string, number>();
  for (const item of index.graph) typeCounts.set(primaryType(item), (typeCounts.get(primaryType(item)) ?? 0) + 1);
  const built = documentSections({
    root: doc.root,
    document: document === null ? undefined : index.graph[document],
    lookup: index,
    typeCounts,
  });
  sectionsByRoot.set(doc.root, built);
  return built;
}
