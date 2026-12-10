import type { Lang } from '../html/page.ts';
import type { CellEditor, CellValue } from '../model/cell-edit.ts';
import { activeColumns, cellSource, cellText, COLUMN_LEVELS, COLUMN_PROPERTY, filterActive, offersValues, TAB_COLUMNS, TAB_IDS, visibleColumns, type Cell, type ColumnLevel, type CellSource, type ColumnFilter, type ColumnFilters, type ColumnId, type Facet, type GridTab, type PanelSection, type PanelSectionId, type Row, type TabId, type TableSort } from '../model/tables.ts';
import { openCellEditor } from './cell-editor.ts';
import { drawCell, drawFullCell } from './cells.ts';
import { text, type CopyKey } from './i18n.ts';
import { icon } from './icons.ts';
import { mountPlainGrid, mountTabulator, type Grid, type GridColumn, type GridPoint } from './table.ts';

export const TAB_LABEL = {
  packages: 'tabPackages',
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
} as const satisfies Record<ColumnId, CopyKey>;

const LEVEL_LABEL = {
  required: 'levelRequired',
  recommended: 'levelRecommended',
  optional: 'levelOptional',
} as const satisfies Record<ColumnLevel, CopyKey>;

// The heading of a column: the SPDX name in every language, or the label of
// the interface for a column that the page derives.
export function columnTitle(lang: Lang, column: ColumnId): string {
  return COLUMN_PROPERTY[column] ?? text(lang, COLUMN_LABEL[column]);
}

// The tooltip of a heading: what the SPDX name means in the interface
// language, and how much the column is expected to be filled.
function columnHint(lang: Lang, column: ColumnId, level: ColumnLevel | undefined): string {
  const label = text(lang, COLUMN_LABEL[column]);
  return level === undefined ? label : `${label} · ${text(lang, LEVEL_LABEL[level])}`;
}

const SECTION_LABEL = {
  document: 'tabDocument',
  creation: 'sectionCreation',
  profiles: 'sectionProfiles',
} as const satisfies Record<PanelSectionId, CopyKey>;

const WIDE = 260;
const COLUMN_WIDTH: Partial<Record<ColumnId, number>> = {
  name: 200, version: 210, fromFile: 220, declared: 200, concluded: 200, purl: 240, cpe: 240, notice: WIDE, download: WIDE,
  hashes: 190, homePage: 240, files: 72, dependencyCount: 110, dependencies: WIDE, purpose: 210, id: WIDE, kind: 90,
  contentType: 130, copyright: WIDE, text: 110, usedBy: 90, from: 220, to: 220, relationshipType: 180,
  scope: 100, class: 220, comment: WIDE, type: 220, profile: 140, summary: 320,
};
const DEFAULT_WIDTH = 170;
const NARROW_SCREEN = 720;
const NARROW_FIRST = 150;
const FILTER_WIDTH = 288;
// The most values a filter lists. The text input narrows a longer list.
const FACET_LIMIT = 300;
// The longest time between the two clicks of a double click.
const DOUBLE_CLICK = 600;

export interface TablePageModel {
  lang: Lang;
  tab: TabId;
  counts: Readonly<Record<TabId, number>>;
  // The rows after the search, the type filter, and the sort.
  rows: readonly Row[];
  // The number of rows of the tab before the search and the filters.
  total: number;
  // The column filters of the tab.
  filters: ColumnFilters;
  // The text of the search inside the shown tab.
  search: string;
  // The distinct values of a column among the rows that the search and the
  // filters of the other columns leave.
  facets(column: ColumnId): readonly Facet[];
  // How the property behind a cell is edited, as the document holds it now.
  editor(source: CellSource): CellEditor;
  sort: TableSort | null;
  selected: number | null;
  // The element that is the scope.
  scope: ScopeName | null;
  panel: readonly PanelSection[];
  document: number | null;
}

export interface TablePageHandlers {
  tab(id: TabId): void;
  select(index: number): void;
  sort(column: ColumnId): void;
  // Sets the filter of a column of the shown tab. Null clears it.
  filter(column: ColumnId, filter: ColumnFilter | null): void;
  clearFilters(): void;
  // Narrows the shown tab to the rows with the text in a cell.
  search(query: string): void;
  // Opens the graph page scoped to a package, a file, or a license.
  packageGraph(index: number): void;
  // Scopes the tables to a package and stays on the table page.
  scope(index: number): void;
  clearScope(): void;
  showInGraph(index: number): void;
  // False while the page is in View. The page then shows its notice.
  canEdit(): boolean;
  // Sets the property behind a cell.
  edit(source: CellSource, value: CellValue): void;
  // Selects the element and puts the focus in the inspector field of the property.
  inspect(source: CellSource): void;
}

export interface TablePage {
  update(model: TablePageModel): void;
  // Scrolls the first row of an element into view.
  reveal(index: number): void;
  redraw(): void;
  // Closes the row menu or the cell popup. False when neither was open.
  dismiss(): boolean;
}

function node<K extends keyof HTMLElementTagNameMap>(owner: Document, tag: K, className = '', role = ''): HTMLElementTagNameMap[K] {
  const made = owner.createElement(tag);
  if (className !== '') made.className = className;
  if (role !== '') made.dataset['role'] = role;
  return made;
}

function action(owner: Document, role: string, label: string, act: () => void, className = 'action'): HTMLButtonElement {
  const made = node(owner, 'button', className, role);
  made.type = 'button';
  made.textContent = label;
  made.addEventListener('click', act);
  return made;
}

function isColumn(tab: GridTab, id: string): id is ColumnId {
  return TAB_COLUMNS[tab].some((column) => column.id === id);
}

// The name of the element that is the scope. A scope that is not a package
// narrows the graph alone, and its chip does not call it a package.
export interface ScopeName {
  name: string;
  package: boolean;
}

// The chip that names the scope, with the button that clears it.
export function scopeChip(owner: Document, lang: Lang, scope: ScopeName, onClear: () => void): HTMLElement {
  const chip = node(owner, 'span', 'scope-chip', 'scope-chip');
  const label = node(owner, 'span');
  label.textContent = text(lang, scope.package ? 'scopeLabel' : 'scopeLabelElement', { name: scope.name });
  const clear = action(owner, 'scope-clear', '×', onClear, 'scope-clear');
  const hint = text(lang, scope.package ? 'clearScope' : 'clearScopeElement');
  clear.setAttribute('aria-label', hint);
  clear.title = hint;
  chip.append(label, clear);
  return chip;
}

export function createTablePage(host: HTMLElement, live: boolean, handlers: TablePageHandlers): TablePage {
  const owner = host.ownerDocument;
  const page = node(owner, 'div', 'table-page');
  const tabs = node(owner, 'div', 'tab-bar', 'tabs');
  tabs.setAttribute('role', 'tablist');
  const status = node(owner, 'div', 'table-status');
  // The status line is drawn again on every update, and the search field
  // must keep its focus and its caret, so it stays between two parts that
  // are drawn again around it.
  const statusLead = node(owner, 'span', 'table-status-part');
  const statusTrail = node(owner, 'span', 'table-status-part');
  const search = node(owner, 'input', 'table-search', 'table-search');
  search.type = 'search';
  search.addEventListener('input', (event) => {
    if ('isComposing' in event && event.isComposing === true) return;
    handlers.search(search.value);
  });
  search.addEventListener('compositionend', () => handlers.search(search.value));
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || search.value === '') return;
    event.stopPropagation();
    search.value = '';
    handlers.search('');
  });
  status.append(statusLead, search, statusTrail);
  const body = node(owner, 'div', 'table-body');
  const floating = node(owner, 'div', 'table-floating');
  page.append(tabs, status, body, floating);
  host.append(page);

  let model: TablePageModel | null = null;
  let grid: { tab: GridTab; grid: Grid<Row> } | null = null;
  // The columns that the person hid. The choice belongs to the screen, not
  // to the document, and it lasts until the page is closed.
  const hidden: Record<GridTab, Set<ColumnId>> = { packages: new Set(), files: new Set(), licenses: new Set(), relationships: new Set(), other: new Set() };
  const hiddenOf = (tab: GridTab): ReadonlySet<ColumnId> => hidden[tab];
  let closeFloating: (() => void) | null = null;

  function dismiss(): boolean {
    if (!closeFloating) return false;
    closeFloating();
    return true;
  }

  // Shows a menu or a popup over the grid. Escape and a press outside close it.
  function float(box: HTMLElement, returnTo: Element | null): void {
    dismiss();
    const outside = (event: Event): void => {
      if (event.target instanceof Node && box.contains(event.target)) return;
      dismiss();
    };
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      dismiss();
      if (returnTo instanceof HTMLElement) returnTo.focus();
    });
    floating.append(box);
    owner.addEventListener('pointerdown', outside, true);
    closeFloating = () => {
      closeFloating = null;
      owner.removeEventListener('pointerdown', outside, true);
      box.remove();
    };
  }

  function openMenu(row: Row, at: GridPoint): void {
    if (!model) return;
    const lang = model.lang;
    const menu = node(owner, 'div', 'row-menu', 'row-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', text(lang, 'rowMenu'));
    if (Number.isFinite(at.x) && Number.isFinite(at.y)) {
      const view = owner.defaultView;
      const width = view?.innerWidth ?? 0;
      const height = view?.innerHeight ?? 0;
      menu.style.left = `${Math.max(4, width > 0 ? Math.min(at.x, width - 232) : at.x)}px`;
      menu.style.top = `${Math.max(4, height > 0 ? Math.min(at.y, height - 140) : at.y)}px`;
    }
    const item = (role: string, key: CopyKey, act: (index: number) => void): void => {
      const entry = action(owner, role, text(lang, key), () => {
        dismiss();
        act(row.index);
      }, '');
      entry.setAttribute('role', 'menuitem');
      menu.append(entry);
    };
    if (model.tab === 'packages') {
      item('menu-package-graph', 'menuPackageGraph', handlers.packageGraph);
      item('menu-scope', 'menuScope', handlers.scope);
    }
    item('menu-details', 'details', handlers.select);
    if (model.tab !== 'packages') item('menu-show-graph', 'showInGraph', handlers.showInGraph);
    const focused = owner.activeElement;
    float(menu, focused);
    menu.querySelector('button')?.focus();
  }

  function openPopup(row: Row, column: ColumnId, cell: Extract<Cell, { kind: 'overflow' }>): void {
    if (!model) return;
    const lang = model.lang;
    const popup = node(owner, 'div', 'cell-popup', 'cell-popup');
    popup.setAttribute('role', 'dialog');
    const title = node(owner, 'h3');
    title.textContent = columnTitle(lang, column);
    const name = node(owner, 'p', 'cell-popup-row');
    name.textContent = cellText(row.cells.name ?? row.cells.id);
    popup.setAttribute('aria-label', `${title.textContent} · ${name.textContent}`);
    const list = node(owner, 'ul');
    for (const value of cell.values) {
      const entry = node(owner, 'li');
      entry.textContent = value;
      list.append(entry);
    }
    const close = action(owner, 'cell-popup-close', text(lang, 'close'), () => dismiss());
    popup.append(title, name, list, close);
    // The first click of a double click opens the popup, and the popup may
    // then lie under the pointer and take the double click from the cell.
    const opened = Date.now();
    popup.addEventListener('dblclick', () => {
      const source = cellSource(cell);
      if (!source || Date.now() - opened > DOUBLE_CLICK) return;
      dismiss();
      handlers.inspect(source);
    });
    float(popup, owner.activeElement);
    close.focus();
  }

  // The filter of one column, in the manner of a spreadsheet: a text that
  // the cell must contain, and the distinct values with a box for each.
  // Apply sets the filter, and Escape leaves it as it was.
  function openFilter(column: ColumnId, at: GridPoint, anchor: HTMLElement): void {
    if (!model || model.tab === 'document') return;
    const lang = model.lang;
    const definition = TAB_COLUMNS[model.tab].find((entry) => entry.id === column);
    if (!definition) return;
    const current = model.filters[column];
    const facets = offersValues(definition) ? model.facets(column) : [];
    const checked = new Set(facets.map((facet) => facet.value).filter((value) => !current?.values || current.values.includes(value)));
    const box = node(owner, 'form', 'filter-popup', 'filter-popup');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', text(lang, 'filterColumn', { column: columnTitle(lang, column) }));
    box.dataset['column'] = column;
    const view = owner.defaultView;
    const width = view?.innerWidth ?? 0;
    const height = view?.innerHeight ?? 0;
    if (Number.isFinite(at.x) && Number.isFinite(at.y)) {
      const top = Math.max(4, height > 0 ? Math.min(at.y, height - 260) : at.y);
      box.style.left = `${Math.max(4, width > 0 ? Math.min(at.x, width - FILTER_WIDTH - 4) : at.x)}px`;
      box.style.top = `${top}px`;
      if (height > 0) box.style.maxHeight = `${Math.max(200, height - top - 8)}px`;
    }
    const title = node(owner, 'h3');
    title.textContent = columnTitle(lang, column);
    const contains = node(owner, 'input', '', 'filter-contains');
    contains.type = 'search';
    contains.value = current?.contains ?? '';
    contains.placeholder = text(lang, 'filterContains');
    contains.setAttribute('aria-label', text(lang, 'filterContains'));
    box.append(title, contains);

    const all = node(owner, 'input', '', 'filter-all');
    all.type = 'checkbox';
    const entries: { value: string; item: HTMLElement; check: HTMLInputElement }[] = [];
    const syncAll = (): void => {
      all.checked = checked.size === facets.length;
      all.indeterminate = checked.size > 0 && checked.size < facets.length;
    };
    const narrow = (): void => {
      const needle = contains.value.trim().toLowerCase();
      for (const entry of entries) entry.item.hidden = needle !== '' && !entry.value.toLowerCase().includes(needle);
    };
    if (facets.length > 0) {
      const allLabel = node(owner, 'label', 'check filter-all');
      const allText = node(owner, 'span');
      allText.textContent = text(lang, 'filterSelectAll');
      allLabel.append(all, allText);
      all.addEventListener('change', () => {
        checked.clear();
        if (all.checked) for (const facet of facets) checked.add(facet.value);
        for (const entry of entries) entry.check.checked = all.checked;
        syncAll();
      });
      const list = node(owner, 'ul', 'filter-values', 'filter-values');
      const number = new Intl.NumberFormat(lang);
      for (const facet of facets.slice(0, FACET_LIMIT)) {
        const item = node(owner, 'li');
        const label = node(owner, 'label', 'check');
        const check = node(owner, 'input', '', 'filter-value');
        check.type = 'checkbox';
        check.dataset['value'] = facet.value;
        check.checked = checked.has(facet.value);
        check.addEventListener('change', () => {
          if (check.checked) checked.add(facet.value);
          else checked.delete(facet.value);
          syncAll();
        });
        const name = node(owner, 'span', facet.value === '' ? 'filter-name cell-muted' : 'filter-name');
        name.textContent = facet.value === '' ? text(lang, 'filterBlank') : facet.value;
        name.title = name.textContent;
        const count = node(owner, 'span', 'tab-count');
        count.textContent = number.format(facet.count);
        label.append(check, name, count);
        item.append(label);
        list.append(item);
        entries.push({ value: facet.value, item, check });
      }
      box.append(allLabel, list);
      if (facets.length > FACET_LIMIT) {
        const more = node(owner, 'p', 'filter-more', 'filter-more');
        more.textContent = text(lang, 'filterMore', { count: facets.length - FACET_LIMIT });
        box.append(more);
      }
      syncAll();
      narrow();
      contains.addEventListener('input', narrow);
    }

    const finish = (filter: ColumnFilter | null): void => {
      dismiss();
      handlers.filter(column, filter);
      if (anchor.isConnected) anchor.focus();
    };
    const apply = node(owner, 'button', 'primary', 'filter-apply');
    apply.type = 'submit';
    apply.textContent = text(lang, 'filterApply');
    const clear = action(owner, 'filter-clear', text(lang, 'filterClear'), () => finish(null));
    clear.disabled = !filterActive(current);
    const buttons = node(owner, 'div', 'filter-actions');
    buttons.append(apply, clear);
    box.append(buttons);
    box.addEventListener('submit', (event) => {
      event.preventDefault();
      finish({ contains: contains.value, values: checked.size === facets.length ? null : facets.filter((facet) => checked.has(facet.value)).map((facet) => facet.value) });
    });
    float(box, anchor);
    contains.focus();
  }

  // Draws the grid again with the chosen columns and leaves the picker open.
  function applyColumns(tab: GridTab, column: ColumnId, shown: boolean): void {
    if (shown) hidden[tab].delete(column);
    else {
      hidden[tab].add(column);
      // A filter that nobody can see would narrow the rows without a mark.
      if (filterActive(model?.filters[column])) handlers.filter(column, null);
    }
    if (grid?.tab === tab) {
      grid.grid.destroy();
      grid = null;
    }
    if (!model) return;
    drawStatus(model);
    drawGrid(model);
  }

  // The column picker: one box for each column but the first, tinted as its
  // heading is, with the three levels named below.
  function openPicker(tab: GridTab, anchor: HTMLElement): void {
    if (!model) return;
    const lang = model.lang;
    const box = node(owner, 'div', 'filter-popup column-picker', 'column-picker');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', text(lang, 'columnsPick'));
    const at = anchor.getBoundingClientRect();
    const view = owner.defaultView;
    const width = view?.innerWidth ?? 0;
    const height = view?.innerHeight ?? 0;
    if (Number.isFinite(at.left) && Number.isFinite(at.bottom)) {
      box.style.left = `${Math.max(4, width > 0 ? Math.min(at.left, width - FILTER_WIDTH - 4) : at.left)}px`;
      box.style.top = `${at.bottom}px`;
      if (height > 0) box.style.maxHeight = `${Math.max(200, height - at.bottom - 8)}px`;
    }
    const title = node(owner, 'h3');
    title.textContent = text(lang, 'columnsPick');
    const list = node(owner, 'ul', 'filter-values', 'column-list');
    const checks: HTMLInputElement[] = [];
    TAB_COLUMNS[tab].slice(1).forEach((column) => {
      const item = node(owner, 'li');
      const label = node(owner, 'label', 'check');
      const check = node(owner, 'input', '', 'column-toggle');
      check.type = 'checkbox';
      check.dataset['column'] = column.id;
      check.checked = !hidden[tab].has(column.id);
      check.addEventListener('change', () => applyColumns(tab, column.id, check.checked));
      const name = node(owner, 'span', 'filter-name');
      name.textContent = columnTitle(lang, column.id);
      name.title = columnHint(lang, column.id, column.level);
      if (column.level) name.dataset['level'] = column.level;
      label.append(check, name);
      item.append(label);
      list.append(item);
      checks.push(check);
    });
    const legend = node(owner, 'p', 'column-legend', 'column-legend');
    for (const level of COLUMN_LEVELS) {
      const entry = node(owner, 'span');
      entry.dataset['level'] = level;
      entry.textContent = text(lang, LEVEL_LABEL[level]);
      legend.append(entry);
    }
    const all = action(owner, 'columns-all', text(lang, 'columnsShowAll'), () => {
      for (const check of checks) {
        if (check.checked) continue;
        check.checked = true;
        applyColumns(tab, check.dataset['column'] as ColumnId, true);
      }
    });
    const close = action(owner, 'columns-close', text(lang, 'close'), () => {
      dismiss();
      const again = status.querySelector('[data-role="columns-open"]');
      if (again instanceof HTMLElement) again.focus();
    });
    const buttons = node(owner, 'div', 'filter-actions');
    buttons.append(all, close);
    box.append(title, list, legend, buttons);
    float(box, anchor);
    checks[0]?.focus();
  }

  // A double click on a cell. A single-valued property opens its editor in
  // the cell, and any other property is edited in the inspector.
  function editCell(row: Row, column: ColumnId, holder: HTMLElement): void {
    if (!model || holder.classList.contains('cell-editing')) return;
    const label = text(model.lang, 'editCell', { column: columnTitle(model.lang, column) });
    const source = cellSource(row.cells[column]);
    if (!source) return;
    const editor = model.editor(source);
    dismiss();
    if (editor.kind === 'inspector') {
      handlers.inspect(source);
      return;
    }
    if (!handlers.canEdit()) return;
    // A click on a chip selects the element it names, so the row is selected again.
    if (model.selected !== source.index) handlers.select(source.index);
    openCellEditor(holder, editor, {
      lang: model.lang,
      label,
      listHost: floating,
      commit: (value) => handlers.edit(source, value),
    });
  }

  const tabButtons = TAB_IDS.map((id) => {
    const tab = action(owner, 'tab', '', () => handlers.tab(id), 'tab');
    tab.setAttribute('role', 'tab');
    tab.dataset['tab'] = id;
    const label = node(owner, 'span');
    const count = node(owner, 'span', 'tab-count');
    tab.append(label, count);
    tabs.append(tab);
    return { id, tab, label, count };
  });

  function drawTabs(next: TablePageModel): void {
    const number = new Intl.NumberFormat(next.lang);
    for (const { id, tab, label, count } of tabButtons) {
      tab.setAttribute('aria-selected', id === next.tab ? 'true' : 'false');
      label.textContent = text(next.lang, TAB_LABEL[id]);
      count.textContent = number.format(next.counts[id]);
    }
  }

  function drawStatus(next: TablePageModel): void {
    statusLead.replaceChildren();
    statusTrail.replaceChildren();
    search.hidden = next.tab === 'document';
    // "This table" tells the field from the search of the header, which
    // reads the whole document.
    search.placeholder = text(next.lang, 'tableSearch');
    search.setAttribute('aria-label', text(next.lang, 'tableSearch'));
    search.title = text(next.lang, 'tableSearchHint');
    if (search.value !== next.search) search.value = next.search;
    if (next.scope !== null) statusLead.append(scopeChip(owner, next.lang, next.scope, handlers.clearScope));
    if (next.tab === 'document') return;
    const shown = node(owner, 'p', '', 'table-shown');
    shown.textContent = text(next.lang, 'showing', { shown: next.rows.length, total: next.total });
    statusLead.append(shown);
    if (activeColumns(next.filters).length > 0) {
      statusLead.append(action(owner, 'filters-clear', text(next.lang, 'clearFilters'), handlers.clearFilters, 'action filters-clear'));
    }
    const tab = next.tab;
    // An icon button like those of the toolbars: the name is the tooltip,
    // and it stays in the button for a screen reader.
    const hint = text(next.lang, 'columnsPickHint');
    const open = action(owner, 'columns-open', '', () => openPicker(tab, open), 'action tool columns-open');
    const name = node(owner, 'span', 'tool-label sr-only');
    name.textContent = hint;
    open.append(icon(owner, 'columns'), name);
    open.title = hint;
    open.setAttribute('aria-label', hint);
    open.setAttribute('aria-haspopup', 'dialog');
    statusLead.append(open);
    if (hidden[tab].size === 0) return;
    const count = node(owner, 'span', 'columns-hidden', 'columns-hidden');
    count.textContent = text(next.lang, 'columnsHidden', { count: hidden[tab].size });
    statusTrail.append(count);
  }

  function drawPanel(next: TablePageModel): void {
    const panel = node(owner, 'div', 'document-panel', 'document-panel');
    for (const section of next.panel) {
      const part = node(owner, 'section');
      part.dataset['section'] = section.id;
      const heading = node(owner, 'h3');
      heading.textContent = text(next.lang, SECTION_LABEL[section.id]);
      part.append(heading);
      const at = next.document;
      if (section.id === 'document' && at !== null) {
        part.append(action(owner, 'document-details', text(next.lang, 'details'), () => handlers.select(at)));
      }
      const list = node(owner, 'dl');
      for (const row of section.rows) {
        const pair = node(owner, 'div');
        const key = node(owner, 'dt');
        key.textContent = row.key;
        const value = node(owner, 'dd');
        value.append(drawFullCell(owner, row.cell, { lang: next.lang, chip: handlers.select }));
        pair.append(key, value);
        list.append(pair);
      }
      part.append(list);
      panel.append(part);
    }
    body.append(panel);
  }

  function gridFor(tab: GridTab): Grid<Row> {
    if (grid?.tab === tab) return grid.grid;
    grid?.grid.destroy();
    body.replaceChildren();
    const holder = node(owner, 'div', 'grid-host');
    body.append(holder);
    // The first column stays in place, so a phone gives it less of its width.
    const narrow = (owner.defaultView?.innerWidth ?? NARROW_SCREEN + 1) <= NARROW_SCREEN;
    const columns: GridColumn[] = visibleColumns(tab, hiddenOf(tab)).map((column, place) => ({
      id: column.id,
      width: place === 0 && narrow ? NARROW_FIRST : COLUMN_WIDTH[column.id] ?? DEFAULT_WIDTH,
      numeric: column.kind === 'number',
      level: column.level ?? '',
    }));
    const made = (live ? mountTabulator<Row> : mountPlainGrid<Row>)(holder, columns, {
      select: (row) => handlers.select(row.index),
      sort(column) {
        if (isColumn(tab, column)) handlers.sort(column);
      },
      menu: openMenu,
      filter(column, at, anchor) {
        if (isColumn(tab, column)) openFilter(column, at, anchor);
      },
      edit(row, column, holder) {
        if (isColumn(tab, column)) editCell(row, column, holder);
      },
      cell(row, column) {
        if (!isColumn(tab, column)) return owner.createTextNode('');
        const cell = row.cells[column];
        return drawCell(owner, cell, {
          lang: model?.lang ?? 'en',
          chip: handlers.select,
          jump: () => handlers.packageGraph(row.index),
          overflow() {
            if (cell?.kind === 'overflow') openPopup(row, column, cell);
          },
        });
      },
    });
    grid = { tab, grid: made };
    return made;
  }

  function drawGrid(next: TablePageModel): void {
    if (next.tab === 'document') return;
    const titles: Record<string, string> = {};
    const hints: Record<string, string> = {};
    const filterTitles: Record<string, string> = {};
    for (const column of TAB_COLUMNS[next.tab]) {
      titles[column.id] = columnTitle(next.lang, column.id);
      hints[column.id] = columnHint(next.lang, column.id, column.level);
      filterTitles[column.id] = text(next.lang, 'filterColumn', { column: titles[column.id] ?? column.id });
    }
    gridFor(next.tab).update({
      rows: next.rows,
      selected: next.selected,
      sort: next.sort,
      titles,
      hints,
      filtered: new Set(activeColumns(next.filters)),
      filterTitles,
      menuLabel: text(next.lang, 'rowMenu'),
    });
  }

  return {
    update(next) {
      const before = model;
      const relabeled = before?.lang !== next.lang;
      if (before?.tab !== next.tab || before.rows !== next.rows || relabeled) dismiss();
      model = next;
      drawTabs(next);
      drawStatus(next);
      // A cell holds text in the interface language, so a new language draws the grid again.
      if (grid && (relabeled || next.tab === 'document')) {
        grid.grid.destroy();
        grid = null;
      }
      if (next.tab === 'document') {
        if (before?.tab === 'document' && before.panel === next.panel && !relabeled) return;
        body.replaceChildren();
        drawPanel(next);
        return;
      }
      drawGrid(next);
    },
    reveal(index) {
      const row = model?.rows.find((entry) => entry.index === index);
      if (row) grid?.grid.reveal(row.key);
    },
    redraw() {
      grid?.grid.redraw();
    },
    dismiss,
  };
}
