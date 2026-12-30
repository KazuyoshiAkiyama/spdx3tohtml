import type { Lang } from '../html/page.ts';
import type { CellEditor, CellValue } from '../model/cell-edit.ts';
import { activeColumns, cellSource, cellText, wholeText, COLUMN_LEVELS, COLUMN_PROPERTY, DEFAULT_COLUMN_WIDTH, filterActive, isPropertyColumn, offersDelete, offersValues, propertyKeyOf, visibleColumns, type Column, type ColumnLevel, type ColumnFilter, type ColumnFilters, type ColumnId, type Facet, type KnownColumnId, type DocumentSection, type DocumentSectionId, type Row, type TableLayout, type TableSort } from '../model/tables.ts';
import { PROTECTED } from '../model/cell-edit.ts';
import { GRID_TABS, TAB_IDS, type GridTab, type TabId } from '../model/tabs.ts';
import type { Cell, CellSource } from '../model/cell.ts';
import type { ChangeKind, MarkedChange } from '../model/diff.ts';
import type { VexStatus } from '../model/vex.ts';
import { openCellEditor, refusalText } from './cell-editor.ts';
import { pastedValue } from '../model/cell-edit.ts';
import { arrowKeyStops, focusIsFree, focusIsLost, tabStopsOf } from './focus.ts';
import { CHANGE_LABEL, drawCell, drawFullCell, diffLine, showEnd } from './cells.ts';
import { text, type CopyKey } from './i18n.ts';
import { icon, type IconName } from './icons.ts';
import type { Grid, GridColumn, GridMount, GridPoint, SelectHow } from './table.ts';
import { clipOf, type Clip } from '../model/tsv.ts';
import { folded, needleOf, type Filter } from '../model/query.ts';
import { action, el } from './dom.ts';
import { tablePager, type PagedRows } from './table-pager.ts';
import { tableStatus } from './table-status.ts';

export const TAB_LABEL = {
  packages: 'tabPackages',
  vulnerabilities: 'tabVulnerabilities',
  files: 'tabFiles',
  licenses: 'tabLicenses',
  relationships: 'tabRelationships',
  document: 'tabDocument',
  other: 'tabOther',
} as const satisfies Record<TabId, CopyKey>;

const COLUMN_LABEL = {
  name: 'columnName',
  version: 'columnVersion',
  supplier: 'columnSupplier',
  originator: 'columnOriginator',
  declared: 'columnDeclared',
  concluded: 'columnConcluded',
  purl: 'columnPurl',
  cpe: 'columnCpe',
  notice: 'columnNotice',
  download: 'columnDownload',
  hashes: 'columnHashes',
  files: 'columnFiles',
  dependencyCount: 'columnDependencyCount',
  dependencies: 'columnDependencies',
  vulnerabilities: 'tabVulnerabilities',
  purpose: 'columnPurpose',
  id: 'columnId',
  kind: 'columnKind',
  package: 'columnPackage',
  fromFile: 'columnFromFile',
  contentType: 'columnContentType',
  copyright: 'columnCopyright',
  text: 'columnText',
  usedBy: 'columnUsedBy',
  from: 'relationshipFrom',
  relationshipType: 'columnRelationshipType',
  to: 'relationshipTo',
  scope: 'columnScope',
  class: 'columnClass',
  comment: 'columnComment',
  type: 'columnType',
  profile: 'columnProfile',
  summary: 'columnSummary',
  homePage: 'columnHomePage',
  vex: 'columnVex',
  vulnerability: 'columnVulnerability',
  status: 'columnStatus',
  conflict: 'columnConflict',
  product: 'columnProduct',
  justification: 'columnJustification',
  details: 'columnDetails',
  assessments: 'columnAssessments',
  source: 'columnSource',
  change: 'columnChange',
} as const satisfies Record<KnownColumnId | 'change', CopyKey>;

const LEVEL_LABEL = {
  required: 'levelRequired',
  recommended: 'levelRecommended',
  optional: 'levelOptional',
} as const satisfies Record<ColumnLevel, CopyKey>;

export const columnLabel = (lang: Lang, column: KnownColumnId): string => text(lang, COLUMN_LABEL[column]);

export function columnTitle(lang: Lang, column: ColumnId): string {
  if (isPropertyColumn(column)) return propertyKeyOf(column);
  return (column === 'change' ? undefined : COLUMN_PROPERTY[column]) ?? text(lang, COLUMN_LABEL[column]);
}

function columnHint(lang: Lang, column: Column): string {
  const label = isPropertyColumn(column.id) ? propertyKeyOf(column.id) : text(lang, COLUMN_LABEL[column.id]);
  const head = column.level === undefined ? label : `${label} · ${text(lang, LEVEL_LABEL[column.level])}`;
  return column.help === undefined ? head : `${head}\n${column.help}`;
}

const SECTION_LABEL = {
  document: 'tabDocument',
  creation: 'sectionCreation',
  root: 'sectionRoot',
  profiles: 'sectionProfiles',
} as const satisfies Record<DocumentSectionId, CopyKey>;

const NARROW_SCREEN = 720;
const NARROW_FIRST = 150;

function clampWidth(width: number, { minWidth = 0, maxWidth = Infinity }: Column): number {
  return Math.min(Math.max(width, minWidth), maxWidth);
}
const FILTER_WIDTH = 288;
const FACET_LIMIT = 300;
const DOUBLE_CLICK = 600;

function inView(at: number, room: number, size: number): number {
  return Math.max(4, room > 0 ? Math.min(at, room - size) : at);
}

export type TabCounts = Readonly<Record<Exclude<TabId, 'vulnerabilities'>, number> & { vulnerabilities: number | null }>;

export interface TablePageModel {
  isShown: boolean;
  lang: Lang;
  tab: TabId;
  counts: TabCounts;
  rows: PagedRows;
  total: number;
  filters: ColumnFilters;
  search: string;
  facets(column: ColumnId): readonly Facet[];
  editor(source: CellSource): CellEditor;
  sort: TableSort | null;
  selected: number | null;
  selectedRowKey: string | null;
  scope: string | null;
  // The scope as a place in the document, which a new name leaves as it is.
  scopeAt: number | null;
  graphFilter: Filter;
  panel: readonly DocumentSection[];
  document: number | null;
  diff: { oldName: string; counts: Readonly<Record<MarkedChange, number>> } | null;
}

export interface TablePageHandlers {
  tab(id: TabId): void;
  select(index: number, how?: SelectHow): void;
  selectRow(row: Row, how?: SelectHow): void;
  finding(key: string, within: number | null): void;
  editing(): boolean;
  // Without a direction, each press turns the order around.
  sort(column: ColumnId, direction?: 'asc' | 'desc'): void;
  filter(column: ColumnId, filter: ColumnFilter | null): void;
  clearFilters(): void;
  search(query: string): void;
  searchNow(query: string): void;
  packageGraph?(index: number): void;
  scope(index: number): void;
  clearScope(): void;
  showInGraph?(index: number): void;
  showInPackages?(index: number): void;
  canEdit(): boolean;
  edit(source: CellSource, value: CellValue): boolean;
  copy(value: string, done: string): Promise<boolean>;
  copyClip(clip: Clip, done: string): Promise<boolean>;
  notify(message: string): void;
  paste(): Promise<string | null>;
  inspect(source: CellSource): void;
  add(tab: GridTab): void;
  rowCountOfElement(index: number): number;
  clearColumn(title: string, sources: readonly CellSource[]): void;
  remove(index: number): void;
}

export interface TablePage {
  update(model: TablePageModel): void;
  showRow(row: { at: number; key: string }, focus: boolean): void;
  focusRoot(field: string): void;
  focusIsFree(): boolean;
  redraw(): void;
  dismiss(): boolean;
}

export function panelView(owner: Document, lang: Lang, sections: readonly DocumentSection[], at: number | null, select: (index: number) => void): HTMLElement {
  const panel = el(owner, 'div', { className: 'document-tab', dataRole: 'document-tab' });
  for (const section of sections) {
    const part = el(owner, 'section');
    part.dataset['section'] = section.id;
    const heading = el(owner, 'h3', { text: text(lang, SECTION_LABEL[section.id]) });
    part.append(heading);
    if (section.id === 'document' && at !== null) part.append(action(owner, 'document-details', text(lang, 'details'), () => select(at)));
    const list = el(owner, 'dl');
    for (const row of section.rows) {
      const pair = el(owner, 'div');
      if (section.id === 'root') {
        pair.dataset['rootProperty'] = row.key;
        pair.tabIndex = -1;
      }
      const key = el(owner, 'dt');
      key.textContent = row.key;
      const value = el(owner, 'dd');
      value.append(drawFullCell(owner, row.cell, { lang, chip: select }));
      pair.append(key, value);
      list.append(pair);
    }
    part.append(list);
    panel.append(part);
  }
  return panel;
}

function tabPanel(owner: Document): HTMLElement {
  const body = el(owner, 'div', { className: 'table-body' });
  body.id = 'table-panel';
  body.setAttribute('role', 'tabpanel');
  return body;
}

interface TabBar {
  element: HTMLElement;
  draw(lang: Lang, selected: TabId, counts: TabCounts): void;
}

function tabBar(owner: Document, body: HTMLElement, select: (id: TabId) => void): TabBar {
  const tabs = el(owner, 'div', { className: 'tab-bar', dataRole: 'tabs' });
  tabs.setAttribute('role', 'tablist');
  const buttons = TAB_IDS.map((id) => {
    const tab = action(owner, 'tab', '', () => select(id), 'tab');
    tab.setAttribute('role', 'tab');
    tab.id = `tab-${id}`;
    tab.setAttribute('aria-controls', body.id);
    tab.dataset['tab'] = id;
    const label = el(owner, 'span');
    const count = el(owner, 'span', { className: 'tab-count' });
    tab.append(label, count);
    tabs.append(tab);
    return { id, tab, label, count };
  });
  arrowKeyStops(tabs, '[role="tab"]', 'row');
  return {
    element: tabs,
    draw(lang, selected, counts) {
      const number = new Intl.NumberFormat(lang);
      for (const { id, tab, label, count } of buttons) {
        tab.setAttribute('aria-selected', id === selected ? 'true' : 'false');
        if (!tabs.contains(owner.activeElement)) tab.tabIndex = id === selected ? 0 : -1;
        if (id === selected) body.setAttribute('aria-labelledby', tab.id);
        label.textContent = text(lang, TAB_LABEL[id]);
        const shown = counts[id];
        count.textContent = shown === null ? '' : number.format(shown);
      }
    },
  };
}

export function columnCheck(layout: TableLayout): (tab: GridTab, id: string) => id is ColumnId {
  return (tab, id): id is ColumnId => layout[tab].columns.some((column) => column.id === id);
}

function resetsPage(before: TablePageModel | null, next: TablePageModel): boolean {
  return before === null || before.tab !== next.tab || before.filters !== next.filters || before.search !== next.search || before.sort !== next.sort
    || (before.scope !== next.scope && before.scopeAt !== next.scopeAt) || before.graphFilter.query !== next.graphFilter.query || before.graphFilter.type !== next.graphFilter.type;
}

export function createTablePage(host: HTMLElement, mountGrid: GridMount, layout: TableLayout, handlers: TablePageHandlers): TablePage {
  const owner = host.ownerDocument;
  const isColumn = columnCheck(layout);
  const hidden = Object.fromEntries(GRID_TABS.map((tab) => [tab, new Set<ColumnId>()])) as Record<GridTab, Set<ColumnId>>;
  const collapsed = Object.fromEntries(GRID_TABS.map((tab) => [tab, new Set<ColumnId>()])) as Record<GridTab, Set<ColumnId>>;
  const hiddenOf = (tab: GridTab): ReadonlySet<ColumnId> => hidden[tab];
  let model: TablePageModel | null = null;
  let grid: { tab: GridTab; grid: Grid<Row> } | null = null;
  let arrowTurnEdge: { step: 1 | -1; column: string | undefined } | null = null;
  const pager = tablePager(owner, () => {
    if (!model) return;
    dismiss();
    draw(model);
  });
  const page = el(owner, 'div', { className: 'table-page' });
  const status = tableStatus(owner, pager, handlers, { hiddenOf, pick: openPicker });
  const body = tabPanel(owner);
  const tabs = tabBar(owner, body, handlers.tab);
  const floating = el(owner, 'div', { className: 'table-floating' });
  page.append(tabs.element, status.element, body, floating);
  host.append(page);

  let carried = 0;
  let closeFloating: (() => void) | null = null;
  let opener: (() => HTMLElement | null) | null = null;

  function viewSize(): { width: number; height: number } {
    const view = owner.defaultView;
    return { width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 };
  }

  function dismiss(): boolean {
    if (!closeFloating) return false;
    closeFloating();
    return true;
  }

  function close(): void {
    const back = opener;
    dismiss();
    back?.()?.focus({ preventScroll: true });
  }

  // A long press opens a menu and leaves the focus where it was, such as in the search field.
  function focusedInGrid(): Element | null {
    return body.contains(owner.activeElement) ? owner.activeElement : null;
  }

  function placeMenu(menu: HTMLElement, at: GridPoint): void {
    if (Number.isFinite(at.x) && Number.isFinite(at.y)) {
      const { width, height } = viewSize();
      menu.style.left = `${inView(at.x, width, 232)}px`;
      menu.style.top = `${inView(at.y, height, 24 + 38 * menu.children.length)}px`;
    }
    // The menu can be under the pointer, and a second right click would open the menu of the browser over it.
    menu.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  function float(box: HTMLElement, from: Element | null): void {
    dismiss();
    const role = from instanceof HTMLElement ? from.dataset['role'] : undefined;
    const find = (): HTMLElement | null => {
      if (from instanceof HTMLElement && from.isConnected) return from;
      return role === undefined ? null : status.element.querySelector<HTMLElement>(`[data-role="${role}"]`);
    };
    const outside = (event: Event): void => {
      if (event.target instanceof Node && box.contains(event.target)) return;
      dismiss();
      // The press moves the focus after this event, unless it hits nothing that takes the focus.
      const done = new AbortController();
      const { signal } = done;
      owner.addEventListener('pointerup', () => {
        done.abort();
        if (focusIsLost(owner)) find()?.focus({ preventScroll: true });
      }, { capture: true, signal });
      // A swipe ends so, and it opens or closes nothing else.
      owner.addEventListener('pointercancel', () => done.abort(), { capture: true, signal });
    };
    if (box.getAttribute('role') === 'menu') arrowKeyStops(box, '[role="menuitem"]', 'column');
    box.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') {
        const stops = tabStopsOf(box).filter((stop) => stop.tabIndex === 0);
        const edge = event.shiftKey ? stops[0] : stops.at(-1);
        if (event.target !== edge) return;
        event.preventDefault();
        (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
        return;
      }
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    });
    opener = find;
    floating.append(box);
    owner.addEventListener('pointerdown', outside, true);
    closeFloating = () => {
      closeFloating = null;
      opener = null;
      owner.removeEventListener('pointerdown', outside, true);
      box.remove();
    };
  }

  async function pasteCell(source: CellSource): Promise<void> {
    if (!model) return;
    const editor = model.editor(source);
    if (editor.kind === 'detailsPanel' || !handlers.canEdit()) return;
    const pasted = await handlers.paste();
    if (pasted === null || !model) return;
    const lang = model.lang;
    const parsed = pastedValue(editor, pasted);
    if (parsed.kind !== 'value') return handlers.notify(refusalText(lang, parsed));
    const { value } = parsed;
    if (value === editor.value) return handlers.notify(text(lang, 'cellPasteSame'));
    if (model.selected !== source.index) handlers.select(source.index);
    body.querySelector<HTMLElement>('.tabulator-tableholder')?.focus({ preventScroll: true });
    handlers.notify(text(lang, handlers.edit(source, value) ? 'cellPasted' : 'cellPasteIdentifier'));
  }

  function openMenu(row: Row, at: GridPoint, column?: string): void {
    const { index } = row;
    if (!model || index === null) return;
    const lang = model.lang;
    const menu = el(owner, 'div', { className: 'row-menu', dataRole: 'row-menu' });
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', text(lang, 'rowMenu'));
    const item = (dataRole: string, key: CopyKey, act: (index: number) => void, mark?: IconName, vars?: Readonly<Record<string, number>>): void => {
      const entry = action(owner, dataRole, text(lang, key, vars), () => {
        close();
        act(index);
      }, '');
      if (mark) entry.prepend(icon(owner, mark));
      entry.setAttribute('role', 'menuitem');
      menu.append(entry);
    };
    if (model.tab === 'packages') {
      const { packageGraph, showInPackages } = handlers;
      if (packageGraph) item('menu-package-graph', 'menuPackageGraph', packageGraph);
      if (showInPackages) item('menu-show-packages', 'showInPackages', showInPackages);
      item('menu-scope', 'menuScope', handlers.scope);
    }
    item('menu-details', 'details', handlers.select);
    const cell = column !== undefined && model.tab !== 'document' && isColumn(model.tab, column) ? column : undefined;
    if (cell !== undefined) {
      const lines = grid?.grid.rangeLinesAround(row.key, cell);
      const copied = wholeText(row.cells()[cell]);
      if (lines) {
        item('menu-copy-cells', 'menuCopyBlock', () => {
          const clip = clipOf(lines);
          void handlers.copyClip(clip, text(lang, 'blockCopied', { count: clip.count }));
        });
      } else if (copied !== '') item('menu-copy-cell', 'menuCopyCell', () => void handlers.copy(copied, text(lang, 'cellCopied')));
      const source = cellSource(row.cells()[cell]);
      if (source && handlers.editing() && model.editor(source).kind !== 'detailsPanel') item('menu-paste-cell', 'menuPasteCell', () => void pasteCell(source));
    }
    const { showInGraph } = handlers;
    if (model.tab !== 'packages' && showInGraph) item('menu-show-graph', 'showInGraph', showInGraph);
    const { tab } = model;
    if (tab !== 'document' && handlers.editing()) {
      item('menu-add-row', 'addRow', () => handlers.add(tab), 'plus');
      if (offersDelete(tab)) {
        const rows = handlers.rowCountOfElement(index);
        item('menu-delete-row', rows > 1 ? 'deleteRows' : 'deleteRow', handlers.remove, 'trash', { count: rows });
      }
    }
    placeMenu(menu, at);
    float(menu, focusedInGrid());
    menu.querySelector('button')?.focus();
  }

  function openPopup(row: Row, column: ColumnId, cell: Extract<Cell, { kind: 'overflow' | 'change' }>): void {
    if (!model) return;
    const lang = model.lang;
    const popup = el(owner, 'div', { className: 'cell-popup', dataRole: 'cell-popup' });
    popup.setAttribute('role', 'dialog');
    const title = el(owner, 'h3', { text: columnTitle(lang, column) });
    const cells = row.cells();
    const name = el(owner, 'p', { className: 'cell-popup-row', text: cellText(cells.name ?? cells.vulnerability ?? cells.id) });
    popup.setAttribute('aria-label', `${title.textContent} · ${name.textContent}`);
    const list = el(owner, 'ul');
    if (cell.kind === 'change') for (const line of cell.details.flat()) list.append(diffLine(owner, line, 'li'));
    else {
      for (const value of cell.values) {
        const entry = el(owner, 'li', { text: value });
        list.append(entry);
      }
    }
    const done = action(owner, 'cell-popup-close', text(lang, 'close'), close);
    popup.append(title, name, list, done);
    // The first click of a double click opens the popup, and the popup may
    // then lie under the pointer and take the double click from the cell.
    const opened = Date.now();
    popup.addEventListener('dblclick', () => {
      const source = cellSource(cell);
      if (!source || Date.now() - opened > DOUBLE_CLICK) return;
      dismiss();
      handlers.inspect(source);
    });
    float(popup, focusedInGrid());
    done.focus();
  }

  function openFilter(column: ColumnId, at: GridPoint, anchor: HTMLElement): void {
    if (!model || model.tab === 'document') return;
    const lang = model.lang;
    const definition = layout[model.tab].columns.find((entry) => entry.id === column);
    if (!definition) return;
    const current = model.filters[column];
    const facets = offersValues(definition) ? model.facets(column) : [];
    const checked = new Set(facets.map((facet) => facet.value).filter((value) => !current?.values || current.values.includes(value)));
    const box = el(owner, 'form', { className: 'filter-popup', dataRole: 'filter-popup' });
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', text(lang, 'filterColumn', { column: columnTitle(lang, column) }));
    box.dataset['column'] = column;
    const { width, height } = viewSize();
    if (Number.isFinite(at.x) && Number.isFinite(at.y)) {
      const top = inView(at.y, height, 260);
      box.style.left = `${inView(at.x, width, FILTER_WIDTH + 4)}px`;
      box.style.top = `${top}px`;
      if (height > 0) box.style.maxHeight = `${Math.max(200, height - top - 8)}px`;
    }
    const title = el(owner, 'h3', { text: columnTitle(lang, column) });
    const contains = el(owner, 'input', { dataRole: 'filter-contains' });
    contains.type = 'search';
    contains.value = current?.contains ?? '';
    contains.placeholder = text(lang, 'filterContains');
    contains.setAttribute('aria-label', text(lang, 'filterContains'));
    box.append(title, contains);

    const all = el(owner, 'input', { dataRole: 'filter-all' });
    all.type = 'checkbox';
    const entries: { value: string; item: HTMLElement; check: HTMLInputElement }[] = [];
    const syncAll = (): void => {
      all.checked = checked.size === facets.length;
      all.indeterminate = checked.size > 0 && checked.size < facets.length;
    };
    const narrow = (): void => {
      const needle = needleOf(contains.value);
      for (const entry of entries) entry.item.hidden = needle !== '' && !folded(entry.value).includes(needle);
    };
    if (facets.length > 0) {
      const allLabel = el(owner, 'label', { className: 'check filter-all' });
      const allText = el(owner, 'span', { text: text(lang, 'filterSelectAll') });
      allLabel.append(all, allText);
      all.addEventListener('change', () => {
        checked.clear();
        if (all.checked) for (const facet of facets) checked.add(facet.value);
        for (const entry of entries) entry.check.checked = all.checked;
        syncAll();
      });
      const list = el(owner, 'ul', { className: 'filter-values', dataRole: 'filter-values' });
      const number = new Intl.NumberFormat(lang);
      for (const facet of facets.slice(0, FACET_LIMIT)) {
        const item = el(owner, 'li');
        const label = el(owner, 'label', { className: 'check' });
        const check = el(owner, 'input', { dataRole: 'filter-value' });
        check.type = 'checkbox';
        check.dataset['value'] = facet.value;
        check.checked = checked.has(facet.value);
        check.addEventListener('change', () => {
          if (check.checked) checked.add(facet.value);
          else checked.delete(facet.value);
          syncAll();
        });
        const name = el(owner, 'span', { className: facet.value === '' ? 'filter-name cell-muted' : 'filter-name' });
        name.textContent = facet.value === '' ? text(lang, 'filterBlank') : column === 'change' ? text(lang, CHANGE_LABEL[facet.value as ChangeKind]) : facet.value;
        name.title = name.textContent;
        if (facet.identifier) showEnd(name);
        const count = el(owner, 'span', { className: 'tab-count' });
        count.textContent = number.format(facet.count);
        label.append(check, name, count);
        item.append(label);
        list.append(item);
        entries.push({ value: facet.value, item, check });
      }
      box.append(allLabel, list);
      if (facets.length > FACET_LIMIT) {
        const more = el(owner, 'p', { className: 'filter-more', dataRole: 'filter-more', text: text(lang, 'filterMore', { count: facets.length - FACET_LIMIT }) });
        box.append(more);
      }
      syncAll();
      narrow();
      contains.addEventListener('input', narrow);
    }

    const finish = (filter: ColumnFilter | null): void => {
      close();
      handlers.filter(column, filter);
    };
    const apply = el(owner, 'button', { className: 'primary', dataRole: 'filter-apply' });
    apply.type = 'submit';
    apply.textContent = text(lang, 'filterApply');
    const clear = action(owner, 'filter-clear', text(lang, 'filterClear'), () => finish(null));
    clear.disabled = !filterActive(current);
    const buttons = el(owner, 'div', { className: 'filter-actions' });
    buttons.append(apply, clear);
    box.append(buttons);
    box.addEventListener('submit', (event) => {
      event.preventDefault();
      finish({ contains: contains.value, values: checked.size === facets.length ? null : facets.filter((facet) => checked.has(facet.value)).map((facet) => facet.value) });
    });
    float(box, anchor);
    contains.focus();
  }

  function rebuild(tab: GridTab): void {
    if (grid?.tab === tab) {
      carried = grid.grid.scrollLeft();
      grid.grid.destroy();
      grid = null;
    }
    if (!model) return;
    draw(model);
  }

  function setShown(tab: GridTab, column: ColumnId, shown: boolean): void {
    collapsed[tab].delete(column);
    if (shown) hidden[tab].delete(column);
    else {
      hidden[tab].add(column);
      if (filterActive(model?.filters[column])) handlers.filter(column, null);
    }
  }

  function setCollapsed(tab: GridTab, column: ColumnId, shut: boolean): void {
    if (shut) collapsed[tab].add(column);
    else collapsed[tab].delete(column);
    rebuild(tab);
    grid?.grid.focusHead(column);
  }

  function openColumnMenu(tab: GridTab, column: ColumnId, at: GridPoint, anchor: HTMLElement): void {
    if (!model) return;
    const lang = model.lang;
    const menu = el(owner, 'div', { className: 'row-menu', dataRole: 'column-menu' });
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', text(lang, 'columnMenu', { column: columnTitle(lang, column) }));
    const item = (dataRole: string, key: CopyKey, act: () => void, mark?: IconName): HTMLButtonElement => {
      const entry = action(owner, dataRole, text(lang, key), act, '');
      if (mark) entry.prepend(icon(owner, mark));
      entry.setAttribute('role', 'menuitem');
      menu.append(entry);
      return entry;
    };
    const { rows, filters } = model;
    const sort = (direction: 'asc' | 'desc') => (): void => {
      close();
      handlers.sort(column, direction);
    };
    item('column-menu-sort-asc', 'columnSortAscending', sort('asc'));
    item('column-menu-sort-desc', 'columnSortDescending', sort('desc'));
    item('column-menu-filter', 'columnFilter', () => {
      dismiss();
      openFilter(column, at, anchor);
    });
    if (filters[column]) {
      item('column-menu-filter-clear', 'filterClear', () => {
        close();
        handlers.filter(column, null);
      });
    }
    item('column-menu-copy', 'columnCopy', () => {
      close();
      const clip = clipOf(rows.texts(column).map((value) => [value]));
      void handlers.copyClip(clip, text(lang, 'blockCopied', { count: clip.count }));
    }).disabled = rows.length === 0;
    item('column-menu-select', 'columnSelect', () => {
      dismiss();
      grid?.grid.selectColumn(column);
    });
    const hide = item('column-menu-hide', 'columnHide', () => {
      dismiss();
      setCollapsed(tab, column, true);
    });
    if (layout[tab].columns[0]?.id === column) {
      hide.disabled = true;
      hide.setAttribute('aria-disabled', 'true');
      hide.title = text(lang, 'columnHideFirst');
    }
    item('column-menu-columns', 'columnsPickMenu', () => {
      dismiss();
      openPicker(tab, anchor);
    });
    if (handlers.editing()) {
      item('column-menu-add-row', 'addRow', () => {
        close();
        handlers.add(tab);
      }, 'plus');
      // Summary shows one of several properties, so a clear would bring up the next one.
      const isCleared = pager.rows(rows).some((row) => {
        const source = cellSource(row.cells()[column]);
        return source !== undefined && column !== 'summary' && source.key !== 'name' && !PROTECTED.has(source.key);
      });
      if (isCleared) {
        item('column-menu-clear', 'columnClear', () => {
          close();
          handlers.clearColumn(columnTitle(lang, column), rows.sources(column));
        }, 'trash');
      }
    }
    placeMenu(menu, at);
    float(menu, anchor);
    menu.querySelector('button')?.focus();
  }

  function openPicker(tab: GridTab, anchor: HTMLElement): void {
    if (!model) return;
    const lang = model.lang;
    const box = el(owner, 'div', { className: 'filter-popup column-picker', dataRole: 'column-picker' });
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', text(lang, 'columnsPick'));
    const at = anchor.getBoundingClientRect();
    const { width, height } = viewSize();
    if (Number.isFinite(at.left) && Number.isFinite(at.bottom)) {
      box.style.left = `${inView(at.left, width, FILTER_WIDTH + 4)}px`;
      box.style.top = `${at.bottom}px`;
      if (height > 0) box.style.maxHeight = `${Math.max(200, height - at.bottom - 8)}px`;
    }
    const title = el(owner, 'h3', { text: text(lang, 'columnsPick') });
    const list = el(owner, 'ul', { className: 'filter-values', dataRole: 'column-list' });
    const checks: HTMLInputElement[] = [];
    layout[tab].columns.slice(1).forEach((column) => {
      const item = el(owner, 'li');
      const label = el(owner, 'label', { className: 'check' });
      const check = el(owner, 'input', { dataRole: 'column-toggle' });
      check.type = 'checkbox';
      check.dataset['column'] = column.id;
      check.checked = !hidden[tab].has(column.id);
      check.addEventListener('change', () => {
        setShown(tab, column.id, check.checked);
        rebuild(tab);
      });
      const name = el(owner, 'span', { className: 'filter-name', text: columnTitle(lang, column.id) });
      name.title = columnHint(lang, column);
      if (column.level) name.dataset['level'] = column.level;
      label.append(check, name);
      item.append(label);
      list.append(item);
      checks.push(check);
    });
    const legend = el(owner, 'p', { className: 'column-legend', dataRole: 'column-legend' });
    for (const level of COLUMN_LEVELS) {
      const entry = el(owner, 'span');
      entry.dataset['level'] = level;
      entry.textContent = text(lang, LEVEL_LABEL[level]);
      legend.append(entry);
    }
    const all = action(owner, 'columns-all', text(lang, 'columnsShowAll'), () => {
      for (const check of checks) {
        if (check.checked) continue;
        check.checked = true;
        setShown(tab, check.dataset['column'] as ColumnId, true);
      }
      collapsed[tab].clear();
      rebuild(tab);
    });
    const done = action(owner, 'columns-close', text(lang, 'close'), close);
    const buttons = el(owner, 'div', { className: 'filter-actions' });
    buttons.append(all, done);
    box.append(title, list, legend, buttons);
    float(box, anchor);
    checks[0]?.focus();
  }

  function editCell(row: Row, column: ColumnId, holder: HTMLElement): void {
    if (!model || holder.classList.contains('cell-editing')) return;
    const label = text(model.lang, 'editCell', { column: columnTitle(model.lang, column) });
    const source = cellSource(row.cells()[column]);
    if (!source) return;
    const editor = model.editor(source);
    dismiss();
    if (editor.kind === 'detailsPanel') {
      handlers.inspect(source);
      return;
    }
    if (!handlers.canEdit()) return;
    if (model.selected !== source.index) handlers.select(source.index);
    openCellEditor(holder, editor, {
      lang: model.lang,
      label,
      listHost: floating,
      commit: (value) => handlers.edit(source, value),
      notify: handlers.notify,
    });
  }

  const readPage = (next: TablePageModel): readonly Row[] => (next.tab === 'document' ? [] : pager.rows(next.rows));

  function draw(next: TablePageModel): void {
    status.draw(next);
    drawGrid(next, readPage(next));
  }

  function openStatus(row: Row, status: VexStatus): void {
    const cell = row.cells().vulnerabilities;
    const first = cell?.kind === 'findings' ? cell.findings.find((finding) => finding.status === status)?.key : undefined;
    if (first) handlers.finding(first, row.index);
  }

  function gridFor(tab: GridTab): Grid<Row> {
    if (grid?.tab === tab) return grid.grid;
    grid?.grid.destroy();
    body.replaceChildren();
    const holder = el(owner, 'div', { className: 'grid-host' });
    body.append(holder);
    const narrow = (owner.defaultView?.innerWidth ?? NARROW_SCREEN + 1) <= NARROW_SCREEN;
    const columns: GridColumn[] = visibleColumns(layout[tab].columns, hiddenOf(tab)).map((column, place) => ({
      id: column.id,
      width: clampWidth(place === 0 && narrow ? NARROW_FIRST : column.width ?? DEFAULT_COLUMN_WIDTH, column),
      numeric: column.kind === 'number',
      level: column.level ?? '',
      monospace: column.monospace === true,
      wrap: column.wrap === true,
      collapsed: place > 0 && collapsed[tab].has(column.id),
      ...(column.align === undefined ? {} : { align: column.align }),
      ...(column.minWidth === undefined ? {} : { minWidth: column.minWidth }),
      ...(column.maxWidth === undefined ? {} : { maxWidth: column.maxWidth }),
    }));
    const made = mountGrid<Row>(holder, { pinned: layout[tab].pinned, columns, scrollLeft: carried }, {
      select(row, how) {
        if (tab === 'vulnerabilities' || row.index === null) handlers.selectRow(row, how);
        else handlers.select(row.index, how);
      },
      focusBeyondPage(step, column) {
        arrowTurnEdge = { step, column };
        if (!model || !pager.turnBy(model.rows, step)) arrowTurnEdge = null;
      },
      sort(column) {
        if (isColumn(tab, column)) handlers.sort(column);
      },
      menu: openMenu,
      filter(column, at, anchor) {
        if (isColumn(tab, column)) openFilter(column, at, anchor);
      },
      columnMenu(column, at, anchor) {
        if (isColumn(tab, column)) openColumnMenu(tab, column, at, anchor);
      },
      expand(column) {
        if (isColumn(tab, column)) setCollapsed(tab, column, false);
      },
      edit(row, column, holder) {
        if (isColumn(tab, column)) editCell(row, column, holder);
      },
      text(row, column) {
        return isColumn(tab, column) ? wholeText(row.cells()[column]) : '';
      },
      cell(row, column) {
        if (!isColumn(tab, column)) return owner.createTextNode('');
        const cell = row.cells()[column];
        const { packageGraph } = handlers;
        const aimed = cell?.kind === 'link' ? cell.target : undefined;
        const target = aimed === undefined ? row.index : aimed;
        const open = packageGraph ?? (aimed === undefined ? undefined : handlers.select);
        return drawCell(owner, cell, {
          lang: model?.lang ?? 'en',
          chip: handlers.select,
          finding: (key, narrowed) => handlers.finding(key, narrowed ? row.index : null),
          editing: handlers.editing,
          ...(tab === 'packages' ? { status: (status: VexStatus) => openStatus(row, status) } : {}),
          ...(open && target !== null ? { openLink: () => open(target) } : {}),
          overflow() {
            if (cell?.kind === 'overflow' || cell?.kind === 'change') openPopup(row, column, cell);
          },
        });
      },
    });
    carried = 0;
    grid = { tab, grid: made };
    return made;
  }

  function drawGrid(next: TablePageModel, rows: readonly Row[], keepsPlace = false): void {
    if (next.tab === 'document') return;
    const titles: Record<string, string> = {};
    const hints: Record<string, string> = {};
    const filterTitles: Record<string, string> = {};
    const stripTitles: Record<string, string> = {};
    for (const column of layout[next.tab].columns) {
      const title = columnTitle(next.lang, column.id);
      titles[column.id] = title;
      hints[column.id] = columnHint(next.lang, column);
      filterTitles[column.id] = text(next.lang, 'filterColumn', { column: title });
      stripTitles[column.id] = text(next.lang, 'columnShow', { column: title });
    }
    const made = gridFor(next.tab);
    made.update({
      rows,
      wholeColumn: next.rows.texts,
      keepsPlace,
      selected: next.selected,
      selectedRowKey: next.selectedRowKey,
      sort: next.sort,
      titles,
      hints,
      filtered: new Set(activeColumns(next.filters)),
      filterTitles,
      stripTitles,
      menuLabel: text(next.lang, 'rowMenu'),
    });
    if (!arrowTurnEdge) return;
    const { step, column } = arrowTurnEdge;
    arrowTurnEdge = null;
    const target = step === 1 ? rows[0] : rows.at(-1);
    if (target) made.scrollToElement(target.key, true, column);
  }

  return {
    update(next) {
      // Tabulator moves a table that was made while hidden back to its top after it is shown.
      if (!next.isShown) return tabs.draw(next.lang, next.tab, next.counts);
      const before = model;
      const relabeled = before?.lang !== next.lang;
      if (before?.tab !== next.tab || before.rows !== next.rows || relabeled) {
        dismiss();
        arrowTurnEdge = null;
      }
      const isReset = resetsPage(before, next);
      if (isReset) pager.reset();
      model = next;
      tabs.draw(next.lang, next.tab, next.counts);
      status.draw(next);
      if (grid && (relabeled || next.tab === 'document')) {
        grid.grid.destroy();
        grid = null;
      }
      if (next.tab === 'document') {
        if (before?.tab === 'document' && before.panel === next.panel && !relabeled) return;
        body.replaceChildren(panelView(owner, next.lang, next.panel, next.document, handlers.select));
        return;
      }
      drawGrid(next, readPage(next), !isReset);
    },
    showRow({ at, key }, focus) {
      if (model) pager.turnToRow(model.rows, at);
      grid?.grid.scrollToElement(key, focus);
    },
    focusRoot(field) {
      [...body.querySelectorAll<HTMLElement>('[data-root-property]')].find((pair) => pair.dataset['rootProperty'] === field)?.focus();
    },
    focusIsFree: () => focusIsFree(body),
    redraw() {
      grid?.grid.redraw();
    },
    dismiss,
  };
}
