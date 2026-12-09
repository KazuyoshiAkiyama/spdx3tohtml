import { assignRelationships, createElement, createRelationship, EditError, removeElement, removeProperty, setProperty, type AssignmentResult } from '../model/edit.ts';
import { elementId, graphOf, isRelationship, serializeDocument, type SpdxDocument } from '../model/document.ts';
import { parseJsonValue, type Json } from '../model/json.ts';
import { cytoscapeElements, detailElements, FAMILY_COLOR, legendEntries, nodeLabel, popupCard, primaryType, relationshipReferences, type CanvasKind, type GraphElements, type Nesting, type PopupLine } from '../model/presentation.ts';
import { cellText, orderedIndexes, type Sort, type SortColumn } from '../model/query.ts';
import { relationshipTypeValues, validateDocument } from '../model/validate.ts';
import { renderPage, type Lang } from '../html/page.ts';
import { text, type CopyKey } from './i18n.ts';
import { attachCytoscape, type GraphBinding, type GraphSelectOrigin } from './graph.ts';

const COLUMNS: readonly SortColumn[] = ['type', 'id', 'name', 'relationshipType'];
const PROTECTED = new Set(['type', 'spdxId', '@id']);
const SUGGESTED_TYPES = [
  'software_Package',
  'software_File',
  'software_Sbom',
  'SpdxDocument',
  'Person',
  'Organization',
  'Tool',
  'security_Vulnerability',
];
const LAYOUTS = [
  { value: 'dagre', key: 'layoutHierarchy' },
  { value: 'concentric', key: 'layoutRadial' },
] as const;

type LayoutValue = (typeof LAYOUTS)[number]['value'];

interface PageState {
  doc: SpdxDocument;
  selected: number | null;
  query: string;
  type: string;
  sort: Sort;
  layout: LayoutValue;
  lang: Lang;
  popup: boolean;
  detail: number | null;
  savedSelection: number | null;
  boxed: boolean;
  boxSelect: boolean;
  canvas: CanvasKind;
  picked: number[];
  externalId: string | null;
  bulkReport: { created: number; skipped: number } | null;
}

export interface PageParts {
  title: string;
  css: string;
  js: string;
}

export interface MountOptions {
  root: HTMLElement;
  document: SpdxDocument;
  parts: PageParts;
  lang?: Lang;
  confirm?: (message: string) => boolean;
  attachGraph?: (
    container: HTMLElement,
    elements: GraphElements,
    layout: string,
    onSelect: (index: number | null, origin: GraphSelectOrigin, externalId?: string) => void,
    onBox: (indexes: number[]) => void,
  ) => GraphBinding;
}

export interface Mounted {
  getDocument(): SpdxDocument;
}

export function mount(options: MountOptions): Mounted {
  const state: PageState = {
    doc: options.document,
    selected: null,
    query: '',
    type: '',
    sort: { column: 'type', direction: 'asc' },
    layout: 'dagre',
    lang: options.lang ?? 'en',
    popup: false,
    detail: null,
    savedSelection: null,
    boxed: false,
    boxSelect: false,
    canvas: 'human',
    picked: [],
    externalId: null,
    bulkReport: null,
  };
  const ask = options.confirm ?? ((message: string) => window.confirm(message));
  const doc = options.root.ownerDocument;
  const attach = options.attachGraph ?? attachCytoscape;
  const lang = (): Lang => state.lang;

  clear(options.root);
  doc.documentElement.lang = state.lang;
  const header = el(doc, 'header');
  const title = el(doc, 'h1');
  const search = el(doc, 'input');
  search.type = 'search';
  search.dataset['role'] = 'search';
  const typeFilter = el(doc, 'select');
  typeFilter.dataset['role'] = 'type-filter';
  const layout = el(doc, 'select');
  const layoutOptions: HTMLOptionElement[] = [];
  for (const item of LAYOUTS) {
    const option = el(doc, 'option');
    option.value = item.value;
    option.dataset['label'] = item.key;
    option.selected = item.value === state.layout;
    layout.append(option);
    layoutOptions.push(option);
  }
  const langGroup = el(doc, 'div', { className: 'lang' });
  langGroup.dataset['role'] = 'lang';
  langGroup.setAttribute('role', 'group');
  const langEn = button(doc, '');
  langEn.dataset['lang'] = 'en';
  const langJa = button(doc, '');
  langJa.dataset['lang'] = 'ja';
  langGroup.append(langEn, langJa);
  const saveJson = button(doc, '', 'primary');
  const saveHtml = button(doc, '', 'action');
  const openElement = button(doc, '', 'action');
  const openRelationship = button(doc, '', 'action');
  header.append(title, search, typeFilter, layout, langGroup, saveJson, saveHtml, openElement, openRelationship);

  const workspace = el(doc, 'div');
  workspace.id = 'workspace';
  const graphPane = el(doc, 'section');
  graphPane.id = 'graph-pane';
  const toolbar = el(doc, 'div', { className: 'graph-toolbar' });
  const counts = el(doc, 'p');
  counts.dataset['role'] = 'counts';
  const back = button(doc, '');
  back.dataset['role'] = 'graph-back';
  back.hidden = true;
  const boxed = el(doc, 'input');
  boxed.type = 'checkbox';
  boxed.dataset['role'] = 'boxed';
  const boxedLabel = el(doc, 'label', { className: 'check' });
  const boxedText = el(doc, 'span');
  boxedText.dataset['role'] = 'boxed-label';
  boxedLabel.append(boxed, boxedText);
  const boxSelect = el(doc, 'input');
  boxSelect.type = 'checkbox';
  boxSelect.dataset['role'] = 'box-select';
  const boxSelectLabel = el(doc, 'label', { className: 'check' });
  const boxSelectText = el(doc, 'span');
  boxSelectText.dataset['role'] = 'box-select-label';
  boxSelectLabel.append(boxSelect, boxSelectText);
  const bulk = button(doc, '', 'action');
  bulk.dataset['role'] = 'bulk';
  bulk.disabled = true;
  const viewSwitch = el(doc, 'div', { className: 'view-switch' });
  const viewHuman = button(doc, '');
  viewHuman.dataset['role'] = 'view-human';
  const viewGraph = button(doc, '');
  viewGraph.dataset['role'] = 'view-graph';
  viewSwitch.append(viewHuman, viewGraph);
  const bulkStatus = el(doc, 'p', { className: 'bulk-status' });
  bulkStatus.dataset['role'] = 'bulk-status';
  toolbar.append(counts, boxedLabel, boxSelectLabel, bulk, viewSwitch, back, bulkStatus);
  const popupHost = el(doc, 'div', { className: 'popup-host' });
  const legendHost = el(doc, 'div', { className: 'legend-host' });
  legendHost.dataset['role'] = 'legend';
  const graphHost = el(doc, 'div');
  graphHost.id = 'graph';
  graphPane.append(toolbar, popupHost, legendHost, graphHost);
  const tableWrap = el(doc, 'div');
  tableWrap.id = 'table-wrap';
  const table = el(doc, 'table');
  const thead = el(doc, 'thead');
  const headRow = el(doc, 'tr');
  for (const column of COLUMNS) {
    const cell = el(doc, 'th');
    const sortButton = button(doc, '');
    sortButton.dataset['column'] = column;
    sortButton.addEventListener('click', () => {
      if (state.sort.column === column) {
        state.sort = { column, direction: state.sort.direction === 'asc' ? 'desc' : 'asc' };
      } else {
        state.sort = { column, direction: 'asc' };
      }
      render();
    });
    cell.append(sortButton);
    headRow.append(cell);
  }
  thead.append(headRow);
  const tbody = el(doc, 'tbody');
  table.append(thead, tbody);
  tableWrap.append(table);
  const side = el(doc, 'aside');
  side.id = 'side';
  const inspector = el(doc, 'section');
  inspector.id = 'inspector';
  const validation = el(doc, 'section');
  validation.id = 'validation';
  side.append(inspector, validation);
  workspace.append(graphPane, tableWrap, side);

  const elementDialog = buildElementDialog(doc, () => state.doc, lang, (type, name) => {
    const next = createElement(state.doc, { type, name });
    state.doc = next;
    state.detail = null;
    state.savedSelection = null;
    state.externalId = null;
    state.selected = graphOf(next).length - 1;
    state.picked = [state.selected];
    state.popup = true;
    render();
  });
  const relationshipDialog = buildRelationshipDialog(doc, () => state.doc, lang, (from, to, relationshipType) => {
    const next = createRelationship(state.doc, { from, to, relationshipType });
    state.doc = next;
    state.detail = null;
    state.savedSelection = null;
    state.externalId = null;
    state.selected = graphOf(next).length - 1;
    state.picked = [state.selected];
    state.popup = false;
    render();
  });
  const bulkDialog = buildBulkDialog(doc, () => state.doc, () => state.picked, lang, (result) => {
    state.doc = result.document;
    state.bulkReport = { created: result.created, skipped: result.skipped };
    render();
  });
  options.root.append(header, workspace, elementDialog.dialog, relationshipDialog.dialog, bulkDialog.dialog);

  let graph: GraphBinding | null = null;

  search.addEventListener('input', () => {
    state.query = search.value;
    render();
  });
  typeFilter.addEventListener('change', () => {
    state.type = typeFilter.value;
    render();
  });
  layout.addEventListener('change', () => {
    state.layout = readLayout(layout.value);
    render();
  });
  boxed.addEventListener('change', () => {
    state.boxed = boxed.checked;
    render();
  });
  boxSelect.addEventListener('change', () => {
    state.boxSelect = boxSelect.checked;
    render();
  });
  viewHuman.addEventListener('click', () => chooseCanvas('human'));
  viewGraph.addEventListener('click', () => chooseCanvas('graph'));
  bulk.addEventListener('click', () => {
    bulkDialog.refresh();
    bulkDialog.dialog.showModal();
  });
  back.addEventListener('click', () => leaveDetail());
  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !state.popup) return;
    if (elementDialog.dialog.open || relationshipDialog.dialog.open || bulkDialog.dialog.open) return;
    state.popup = false;
    state.externalId = null;
    render();
  });
  langEn.addEventListener('click', () => chooseLang('en'));
  langJa.addEventListener('click', () => chooseLang('ja'));
  saveJson.addEventListener('click', () => {
    download(doc, 'spdx3tohtml.json', serializeDocument(state.doc), 'application/ld+json');
  });
  saveHtml.addEventListener('click', () => {
    const html = renderPage({
      title: options.parts.title,
      css: options.parts.css,
      js: options.parts.js,
      documentJson: serializeDocument(state.doc),
      lang: state.lang,
    });
    download(doc, 'spdx3tohtml.html', html, 'text/html');
  });
  openElement.addEventListener('click', () => elementDialog.dialog.showModal());
  openRelationship.addEventListener('click', () => {
    relationshipDialog.refresh();
    relationshipDialog.dialog.showModal();
  });

  function chooseLang(next: Lang): void {
    if (state.lang === next) return;
    state.lang = next;
    doc.documentElement.lang = next;
    applyLabels();
    render();
  }

  function applyLabels(): void {
    const current = state.lang;
    title.textContent = text(current, 'product');
    search.placeholder = text(current, 'search');
    search.setAttribute('aria-label', text(current, 'search'));
    typeFilter.setAttribute('aria-label', text(current, 'typeFilter'));
    layout.setAttribute('aria-label', text(current, 'layout'));
    for (const option of layoutOptions) {
      const key = option.dataset['label'];
      if (key === 'layoutHierarchy' || key === 'layoutRadial') {
        option.textContent = text(current, key);
      }
    }
    langGroup.setAttribute('aria-label', text(current, 'language'));
    langEn.textContent = text(current, 'english');
    langJa.textContent = text(current, 'japanese');
    langEn.setAttribute('aria-pressed', current === 'en' ? 'true' : 'false');
    langJa.setAttribute('aria-pressed', current === 'ja' ? 'true' : 'false');
    saveJson.textContent = text(current, 'saveJson');
    saveHtml.textContent = text(current, 'saveHtml');
    openElement.textContent = text(current, 'openElement');
    openRelationship.textContent = text(current, 'openRelationship');
    boxedText.textContent = text(current, 'boxed');
    boxSelectText.textContent = text(current, 'boxSelect');
    bulk.textContent = text(current, 'bulkRelationship');
    viewHuman.textContent = text(current, 'viewHuman');
    viewGraph.textContent = text(current, 'viewGraph');
    elementDialog.apply();
    relationshipDialog.apply();
    bulkDialog.apply();
  }

  function chooseCanvas(next: CanvasKind): void {
    if (state.canvas === next) return;
    state.canvas = next;
    if (next === 'human' && state.detail === null) {
      if (state.externalId !== null) {
        state.externalId = null;
        state.selected = null;
        state.picked = [];
        state.popup = false;
      } else {
        const obj = state.selected === null ? undefined : graphOf(state.doc)[state.selected];
        if (obj !== undefined && isRelationship(obj)) state.popup = false;
      }
    }
    render();
  }

  function nestingNow(): Nesting {
    if (state.canvas !== 'human' || state.detail !== null) return 'flat';
    return state.boxed ? 'boxed' : 'flat';
  }

  function select(index: number | null, origin: GraphSelectOrigin | 'table' = 'table', externalId?: string): void {
    if (externalId) {
      state.externalId = externalId;
      state.selected = null;
      state.picked = [];
      state.popup = true;
      render();
      return;
    }
    state.externalId = null;
    if (origin === 'canvas' || index === null) {
      state.selected = null;
      state.picked = [];
      state.popup = false;
      render();
      return;
    }
    if (origin === 'node' && state.boxSelect) {
      const next = new Set(state.picked);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      state.picked = [...next].sort((left, right) => left - right);
      state.selected = state.picked.includes(index) ? index : (state.picked[0] ?? null);
      state.popup = state.selected !== null && graphOf(state.doc)[state.selected] !== undefined;
      render();
      return;
    }
    state.picked = [index];
    state.selected = index;
    if (origin === 'edge') state.popup = false;
    else if (origin === 'node') state.popup = true;
    else {
      const obj = graphOf(state.doc)[index];
      state.popup = obj !== undefined && !isRelationship(obj);
    }
    render();
  }

  function applyBox(indexes: number[]): void {
    state.externalId = null;
    const unique = [...new Set(indexes)].filter((item) => item >= 0).sort((left, right) => left - right);
    state.picked = unique;
    if (state.selected === null || !unique.includes(state.selected)) {
      state.selected = unique[0] ?? null;
      state.popup = false;
    }
    render();
  }

  function drillInto(index: number): void {
    if (graphOf(state.doc)[index] === undefined) return;
    if (state.detail === null) state.savedSelection = state.selected;
    state.detail = index;
    state.externalId = null;
    state.selected = index;
    state.picked = [index];
    state.popup = true;
    render();
  }

  function leaveDetail(): void {
    const saved = state.savedSelection;
    state.detail = null;
    state.savedSelection = null;
    state.externalId = null;
    const obj = saved !== null ? graphOf(state.doc)[saved] : undefined;
    if (saved !== null && obj !== undefined) {
      state.selected = saved;
      state.picked = [saved];
      state.popup = !isRelationship(obj);
    } else {
      state.selected = null;
      state.picked = [];
      state.popup = false;
    }
    render();
  }

  function render(): void {
    const current = state.lang;
    if (state.detail !== null && graphOf(state.doc)[state.detail] === undefined) {
      state.detail = null;
      state.savedSelection = null;
    }
    const filter = { query: state.query, type: state.type };
    fillTypeFilter(typeFilter, state.doc, state.type, current);
    const rows = orderedIndexes(state.doc, filter, state.sort);
    renderSortLabels(headRow, state.sort, current);
    renderRows(tbody, state.doc, rows, state.selected, select);
    back.hidden = state.detail === null;
    if (state.detail !== null) {
      const center = graphOf(state.doc)[state.detail];
      const name = center ? nodeLabel(center) : '';
      back.textContent = text(current, 'backToGraph', { name });
    }
    boxed.checked = state.boxed;
    boxed.disabled = state.canvas !== 'human' || state.detail !== null;
    boxSelect.checked = state.boxSelect;
    viewHuman.setAttribute('aria-pressed', state.canvas === 'human' ? 'true' : 'false');
    viewGraph.setAttribute('aria-pressed', state.canvas === 'graph' ? 'true' : 'false');
    bulk.disabled = state.picked.length === 0;
    bulkStatus.textContent = state.bulkReport
      ? text(current, 'bulkResult', state.bulkReport)
      : '';
    const elements = state.detail === null
      ? cytoscapeElements(state.doc, filter, { nesting: nestingNow(), canvas: state.canvas })
      : detailElements(state.doc, state.detail);
    const layoutName = state.detail === null ? state.layout : 'detail';
    counts.textContent = text(current, 'counts', {
      nodes: elements.nodes.length,
      edges: elements.edges.length,
    });
    renderLegend(legendHost, elements, current);
    if (!graph) graph = attach(graphHost, elements, layoutName, select, applyBox);
    else graph.update(elements, layoutName);
    graph.show(state.picked);
    graph.setBoxSelect(state.boxSelect);
    renderPopup(popupHost, state.doc, state.selected, state.popup, state.externalId, current, {
      close() {
        state.popup = false;
        state.externalId = null;
        render();
      },
      drill(index) {
        drillInto(index);
      },
      edit() {
        const focus = inspector.querySelector('input, textarea, select');
        if (focus instanceof HTMLElement) focus.focus();
      },
    });
    renderInspector(inspector, state.doc, state.selected, current, {
      set(key, value) {
        if (state.selected === null) return;
        state.doc = setProperty(state.doc, state.selected, key, value);
        render();
      },
      removeKey(key) {
        if (state.selected === null) return;
        state.doc = removeProperty(state.doc, state.selected, key);
        render();
      },
      removeObject() {
        if (state.selected === null) return;
        const message = confirmText(state.doc, state.selected, state.lang);
        if (!ask(message)) return;
        state.doc = removeElement(state.doc, state.selected);
        state.selected = null;
        state.picked = [];
        state.externalId = null;
        state.popup = false;
        state.detail = null;
        state.savedSelection = null;
        render();
      },
      drill() {
        if (state.selected !== null) drillInto(state.selected);
      },
    });
    renderValidation(validation, validateDocument(state.doc), current, select);
  }

  applyLabels();
  render();
  return { getDocument: () => state.doc };
}

interface InspectorHandlers {
  set(key: string, value: Json): void;
  removeKey(key: string): void;
  removeObject(): void;
  drill(): void;
}

function readLayout(value: string): LayoutValue {
  if (value === 'dagre' || value === 'concentric') return value;
  return 'dagre';
}

function renderLegend(host: HTMLElement, elements: GraphElements, lang: Lang): void {
  const open = host.querySelector('details')?.open ?? true;
  clear(host);
  const entries = legendEntries(elements.edges.map((edge) => edge.data.label));
  if (entries.length === 0) return;
  const owner = host.ownerDocument;
  const details = el(owner, 'details');
  details.open = open;
  const summary = el(owner, 'summary', { text: text(lang, 'legend') });
  summary.dataset['role'] = 'legend-summary';
  const list = el(owner, 'ul');
  for (const entry of entries) {
    const item = el(owner, 'li');
    item.dataset['type'] = entry.type;
    item.dataset['color'] = entry.color;
    const swatch = el(owner, 'span', { className: 'swatch' });
    swatch.style.backgroundColor = entry.color;
    item.append(swatch, el(owner, 'span', { text: entry.type }));
    list.append(item);
  }
  details.append(summary, list);
  host.append(details);
}

function confirmText(doc: SpdxDocument, index: number, lang: Lang): string {
  const refs = relationshipReferences(doc, index);
  if (refs > 0) return text(lang, 'deleteRemain', { count: refs });
  return text(lang, 'deleteConfirm');
}

function renderRows(
  tbody: HTMLTableSectionElement,
  doc: SpdxDocument,
  rows: number[],
  selected: number | null,
  onSelect: (index: number) => void,
): void {
  clear(tbody);
  const owner = tbody.ownerDocument;
  const graph = graphOf(doc);
  for (const index of rows) {
    const obj = graph[index];
    if (!obj) continue;
    const row = el(owner, 'tr');
    if (index === selected) row.setAttribute('aria-selected', 'true');
    for (const column of COLUMNS) {
      row.append(el(owner, 'td', { text: cellText(obj, column) }));
    }
    row.addEventListener('click', () => onSelect(index));
    tbody.append(row);
  }
}

function columnLabel(column: SortColumn, lang: Lang): string {
  if (column === 'id') return text(lang, 'columnId');
  return column;
}

function renderSortLabels(row: HTMLTableRowElement, sort: Sort, lang: Lang): void {
  for (const button of row.querySelectorAll('button')) {
    const column = button.dataset['column'];
    if (column !== 'type' && column !== 'id' && column !== 'name' && column !== 'relationshipType') continue;
    const mark = sort.column === column ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : '';
    button.textContent = `${columnLabel(column, lang)}${mark}`;
  }
}

function renderPopup(
  host: HTMLElement,
  doc: SpdxDocument,
  index: number | null,
  open: boolean,
  externalId: string | null,
  lang: Lang,
  handlers: { close(): void; drill(index: number): void; edit(): void },
): void {
  clear(host);
  if (!open) return;
  const owner = host.ownerDocument;
  if (externalId) {
    const card = popupShell(owner, shortenExternal(externalId), text(lang, 'external'), FAMILY_COLOR.other);
    card.append(popupActions(owner, lang, handlers, null));
    host.append(card);
    return;
  }
  if (index === null) return;
  const cardModel = popupCard(doc, index);
  if (!cardModel) return;
  const card = popupShell(owner, cardModel.title, cardModel.type, FAMILY_COLOR[cardModel.family]);
  appendLines(card, cardModel.core, 'popup-core');
  appendLines(card, cardModel.creation, 'popup-creation');
  if (cardModel.relations.length > 0) {
    const list = el(owner, 'ul', { className: 'popup-relations' });
    list.dataset['role'] = 'popup-relations';
    for (const relation of cardModel.relations) {
      const item = el(owner, 'li', { text: relation.text });
      item.dataset['direction'] = relation.direction;
      item.dataset['type'] = relation.type;
      list.append(item);
    }
    card.append(list);
  }
  appendLines(card, cardModel.rest, 'popup-rest');
  card.append(popupActions(owner, lang, handlers, index));
  host.append(card);
}

function popupShell(owner: Document, title: string, typeName: string, color: string): HTMLDivElement {
  const card = el(owner, 'div', { className: 'graph-popup' });
  card.dataset['role'] = 'graph-popup';
  const heading = el(owner, 'p', { className: 'popup-title', text: title });
  heading.dataset['role'] = 'popup-title';
  const badge = el(owner, 'p', { className: 'popup-type' });
  badge.dataset['role'] = 'popup-type';
  const swatch = el(owner, 'span', { className: 'swatch' });
  swatch.style.backgroundColor = color;
  badge.append(swatch, el(owner, 'span', { text: typeName }));
  card.append(heading, badge);
  return card;
}

function appendLines(card: HTMLElement, lines: PopupLine[], role: string): void {
  if (lines.length === 0) return;
  const list = el(card.ownerDocument, 'dl');
  list.dataset['role'] = role;
  for (const field of lines) {
    const row = el(card.ownerDocument, 'div');
    row.append(el(card.ownerDocument, 'dt', { text: field.key }));
    const value = el(card.ownerDocument, 'dd', { text: field.text });
    value.tabIndex = 0;
    value.title = field.title;
    row.append(value);
    list.append(row);
  }
  card.append(list);
}

function popupActions(
  owner: Document,
  lang: Lang,
  handlers: { close(): void; drill(index: number): void; edit(): void },
  index: number | null,
): HTMLDivElement {
  const actions = el(owner, 'div', { className: 'popup-actions' });
  if (index !== null) {
    const drill = button(owner, text(lang, 'drillDown'), 'action');
    drill.dataset['role'] = 'drill-down';
    drill.addEventListener('click', () => handlers.drill(index));
    const edit = button(owner, text(lang, 'popupEdit'), 'action');
    edit.dataset['role'] = 'popup-edit';
    edit.addEventListener('click', () => handlers.edit());
    actions.append(drill, edit);
  }
  const close = button(owner, text(lang, 'close'), 'action');
  close.dataset['role'] = 'popup-close';
  close.addEventListener('click', () => handlers.close());
  actions.append(close);
  return actions;
}

function shortenExternal(id: string): string {
  if (id.length <= 28) return id;
  return `${id.slice(0, 12)}…${id.slice(-8)}`;
}

function renderInspector(
  section: HTMLElement,
  doc: SpdxDocument,
  index: number | null,
  lang: Lang,
  handlers: InspectorHandlers,
): void {
  clear(section);
  const owner = section.ownerDocument;
  const heading = el(owner, 'h2', { text: text(lang, 'details') });
  section.append(heading);
  const obj = index === null ? undefined : graphOf(doc)[index];
  if (index === null || !obj) {
    section.append(el(owner, 'p', { text: text(lang, 'noneSelected') }));
    return;
  }
  const drill = button(owner, text(lang, 'drillDown'), 'action');
  drill.dataset['role'] = 'drill-down';
  drill.addEventListener('click', () => handlers.drill());
  section.append(drill);
  const refs = relationshipReferences(doc, index);
  if (refs > 0) {
    section.append(el(owner, 'p', { text: text(lang, 'deleteRemain', { count: refs }), className: 'warn' }));
  }
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    if (value === undefined) continue;
    const row = el(owner, 'div', { className: 'property' });
    row.append(el(owner, 'label', { text: key }));
    row.append(editorFor(owner, key, value, lang, (next) => handlers.set(key, next)));
    if (!PROTECTED.has(key)) {
      const remove = button(owner, text(lang, 'removeProperty'));
      remove.dataset['key'] = key;
      remove.addEventListener('click', () => handlers.removeKey(key));
      row.append(remove);
    }
    section.append(row);
  }
  section.append(addPropertyForm(owner, lang, (key, value) => handlers.set(key, value)));
  const removeObject = button(owner, text(lang, 'removeObject'), 'action');
  removeObject.dataset['role'] = 'delete-object';
  removeObject.addEventListener('click', () => handlers.removeObject());
  section.append(removeObject);
}

function editorFor(
  owner: Document,
  key: string,
  value: Json,
  lang: Lang,
  onChange: (value: Json) => void,
): HTMLElement {
  if (typeof value === 'string') {
    const input = el(owner, 'input');
    input.type = 'text';
    input.value = value;
    input.dataset['key'] = key;
    input.addEventListener('change', () => onChange(input.value));
    return input;
  }
  if (typeof value === 'number') {
    const input = el(owner, 'input');
    input.type = 'number';
    input.step = 'any';
    input.value = String(value);
    input.dataset['key'] = key;
    input.addEventListener('change', () => {
      if (input.value.trim() === '') return;
      const next = Number(input.value);
      if (Number.isFinite(next)) onChange(next);
    });
    return input;
  }
  if (typeof value === 'boolean') {
    const input = el(owner, 'input');
    input.type = 'checkbox';
    input.checked = value;
    input.dataset['key'] = key;
    input.addEventListener('change', () => onChange(input.checked));
    return input;
  }
  const wrap = el(owner, 'div');
  const area = el(owner, 'textarea');
  area.value = JSON.stringify(value, null, 2);
  area.dataset['key'] = key;
  const error = el(owner, 'p', { className: 'warn' });
  area.addEventListener('change', () => {
    try {
      onChange(parseJsonValue(area.value));
      error.textContent = '';
    } catch {
      error.textContent = text(lang, 'jsonNotUpdated');
    }
  });
  wrap.append(area, error);
  return wrap;
}

function addPropertyForm(owner: Document, lang: Lang, onAdd: (key: string, value: Json) => void): HTMLElement {
  const form = el(owner, 'form', { className: 'add-property' });
  const name = el(owner, 'input');
  name.placeholder = text(lang, 'propertyName');
  name.setAttribute('aria-label', text(lang, 'propertyName'));
  const value = el(owner, 'input');
  value.placeholder = text(lang, 'propertyValue');
  value.setAttribute('aria-label', text(lang, 'propertyValue'));
  const jsonLabel = el(owner, 'label');
  const asJson = el(owner, 'input');
  asJson.type = 'checkbox';
  jsonLabel.append(asJson, owner.createTextNode(` ${text(lang, 'saveAsJson')}`));
  const add = el(owner, 'button', { text: text(lang, 'addProperty'), className: 'action' });
  add.type = 'submit';
  const error = el(owner, 'p', { className: 'warn' });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const key = name.value.trim();
    if (key === '') return;
    if (asJson.checked) {
      try {
        onAdd(key, parseJsonValue(value.value));
      } catch {
        error.textContent = text(lang, 'jsonNotAdded');
      }
      return;
    }
    onAdd(key, value.value);
  });
  form.append(name, value, jsonLabel, add, error);
  return form;
}

function renderValidation(
  section: HTMLElement,
  issues: { instancePath: string; message: string; graphIndex: number | null }[],
  lang: Lang,
  onSelect: (index: number) => void,
): void {
  clear(section);
  const owner = section.ownerDocument;
  section.append(el(owner, 'h2', { text: text(lang, 'validation') }));
  if (issues.length === 0) {
    section.append(el(owner, 'p', { text: text(lang, 'schemaOk') }));
    return;
  }
  const list = el(owner, 'ul');
  for (const issue of issues) {
    const item = el(owner, 'li');
    const control = button(owner, `${issue.instancePath} ${issue.message}`);
    control.dataset['role'] = 'issue';
    const graphIndex = issue.graphIndex;
    if (graphIndex !== null) {
      control.addEventListener('click', () => onSelect(graphIndex));
    }
    item.append(control);
    list.append(item);
  }
  section.append(list);
}

function fillTypeFilter(select: HTMLSelectElement, doc: SpdxDocument, current: string, lang: Lang): void {
  const types = new Set<string>();
  for (const obj of graphOf(doc)) {
    const type = obj['type'];
    if (typeof type === 'string') types.add(type);
    if (Array.isArray(type)) {
      for (const item of type) {
        if (typeof item === 'string') types.add(item);
      }
    }
  }
  clear(select);
  const owner = select.ownerDocument;
  const all = el(owner, 'option', { text: text(lang, 'allTypes') });
  all.value = '';
  select.append(all);
  const chosen = types.has(current) || current === '' ? current : '';
  for (const type of [...types].sort((a, b) => a.localeCompare(b))) {
    const option = el(owner, 'option', { text: type });
    option.value = type;
    option.selected = type === chosen;
    select.append(option);
  }
  all.selected = chosen === '';
}

type DialogFailure = EditError['failure'] | 'cannot-create' | 'cannot-add';

function buildElementDialog(
  owner: Document,
  current: () => SpdxDocument,
  lang: () => Lang,
  onCreate: (type: string, name: string | undefined) => void,
): { dialog: HTMLDialogElement; apply(): void } {
  const dialog = el(owner, 'dialog');
  const heading = el(owner, 'h2');
  const type = el(owner, 'input');
  type.setAttribute('aria-label', 'type');
  type.setAttribute('list', 'element-types');
  const list = el(owner, 'datalist');
  list.id = 'element-types';
  const name = el(owner, 'input');
  name.setAttribute('aria-label', 'name');
  name.placeholder = 'name';
  const error = el(owner, 'p', { className: 'warn' });
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const create = button(owner, '', 'primary');
  create.dataset['role'] = 'create-element';
  let failure: DialogFailure | null = null;
  const showError = (next: DialogFailure | null): void => {
    failure = next;
    error.textContent = next === null ? '' : failureText(lang(), next);
  };
  cancel.addEventListener('click', () => dialog.close());
  create.addEventListener('click', () => {
    fillSuggestions(list, current());
    try {
      onCreate(type.value, name.value);
      showError(null);
      type.value = '';
      name.value = '';
      dialog.close();
    } catch (caught) {
      showError(caught instanceof EditError ? caught.failure : 'cannot-create');
    }
  });
  dialog.addEventListener('close', () => {
    showError(null);
  });
  dialog.addEventListener('toggle', () => {
    if (dialog.open) fillSuggestions(list, current());
  });
  menu.append(cancel, create);
  dialog.append(heading, type, name, list, error, menu);
  return {
    dialog,
    apply() {
      heading.textContent = text(lang(), 'elementDialog');
      cancel.textContent = text(lang(), 'close');
      create.textContent = text(lang(), 'create');
      if (failure) error.textContent = failureText(lang(), failure);
    },
  };
}

function buildBulkDialog(
  owner: Document,
  current: () => SpdxDocument,
  picked: () => readonly number[],
  lang: () => Lang,
  onApply: (result: AssignmentResult) => void,
): { dialog: HTMLDialogElement; refresh(): void; apply(): void } {
  const dialog = el(owner, 'dialog');
  dialog.dataset['role'] = 'bulk-dialog';
  const heading = el(owner, 'h2');
  const typeLabel = el(owner, 'label');
  const relationshipType = el(owner, 'select');
  relationshipType.dataset['role'] = 'bulk-type';
  for (const value of relationshipTypeValues()) {
    const option = el(owner, 'option', { text: value });
    option.value = value;
    option.selected = value === 'dependsOn';
    relationshipType.append(option);
  }
  const targetLabel = el(owner, 'label');
  const search = el(owner, 'input');
  search.type = 'search';
  search.dataset['role'] = 'bulk-target-search';
  const target = el(owner, 'select');
  target.size = 6;
  target.dataset['role'] = 'bulk-target';
  const directionLabel = el(owner, 'label');
  const direction = el(owner, 'select');
  direction.dataset['role'] = 'bulk-direction';
  const outward = el(owner, 'option');
  outward.value = 'out';
  outward.dataset['label'] = 'bulkDirectionOut';
  const inward = el(owner, 'option');
  inward.value = 'in';
  inward.dataset['label'] = 'bulkDirectionIn';
  direction.append(outward, inward);
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const applyButton = button(owner, '', 'primary');
  applyButton.dataset['role'] = 'bulk-apply';
  let candidates: { index: number; id: string; label: string; type: string }[] = [];

  const fillTargets = (): void => {
    const previous = target.value;
    const needle = search.value.trim().toLowerCase();
    clear(target);
    const matches = candidates.filter((item) => {
      if (needle === '') return true;
      const haystack = `${item.label}\n${item.id}\n${item.type}`.toLowerCase();
      return haystack.includes(needle);
    });
    for (const item of matches) {
      const option = el(owner, 'option', { text: item.label });
      option.value = String(item.index);
      option.title = item.id;
      if (option.value === previous) option.selected = true;
      target.append(option);
    }
    if (!selectedOption(target)) {
      const first = target.options[0];
      if (first) first.selected = true;
    }
  };

  search.addEventListener('input', () => fillTargets());
  cancel.addEventListener('click', () => dialog.close());
  applyButton.addEventListener('click', () => {
    const chosen = selectedOption(target);
    if (!chosen) return;
    const targetIndex = Number(chosen.value);
    if (!Number.isInteger(targetIndex)) return;
    const way = direction.value === 'in' ? 'in' : 'out';
    const result = assignRelationships(current(), {
      selected: picked(),
      target: targetIndex,
      relationshipType: relationshipType.value,
      direction: way,
    });
    dialog.close();
    onApply(result);
  });
  menu.append(cancel, applyButton);
  dialog.append(heading, typeLabel, relationshipType, targetLabel, search, target, directionLabel, direction, menu);

  return {
    dialog,
    refresh() {
      const excluded = new Set(picked());
      candidates = [];
      graphOf(current()).forEach((obj, index) => {
        if (excluded.has(index)) return;
        const id = elementId(obj);
        if (!id) return;
        const name = nodeLabel(obj);
        candidates.push({ index, id, label: `${name} (${id})`, type: primaryType(obj) });
      });
      fillTargets();
    },
    apply() {
      heading.textContent = text(lang(), 'bulkDialog');
      typeLabel.textContent = text(lang(), 'bulkType');
      targetLabel.textContent = text(lang(), 'bulkTarget');
      search.placeholder = text(lang(), 'bulkTargetSearch');
      search.setAttribute('aria-label', text(lang(), 'bulkTargetSearch'));
      directionLabel.textContent = text(lang(), 'bulkDirection');
      outward.textContent = text(lang(), 'bulkDirectionOut');
      inward.textContent = text(lang(), 'bulkDirectionIn');
      cancel.textContent = text(lang(), 'close');
      applyButton.textContent = text(lang(), 'bulkApply');
    },
  };
}

function buildRelationshipDialog(
  owner: Document,
  current: () => SpdxDocument,
  lang: () => Lang,
  onCreate: (from: string, to: string[], relationshipType: string) => void,
): { dialog: HTMLDialogElement; refresh(): void; apply(): void } {
  const dialog = el(owner, 'dialog');
  const heading = el(owner, 'h2');
  const fromLabel = el(owner, 'label');
  const from = el(owner, 'select');
  from.setAttribute('aria-label', 'from');
  const toLabel = el(owner, 'label');
  const to = el(owner, 'select');
  to.multiple = true;
  to.size = 6;
  to.setAttribute('aria-label', 'to');
  const relationshipLabel = el(owner, 'label');
  const relationshipType = el(owner, 'select');
  relationshipType.setAttribute('aria-label', 'relationshipType');
  for (const value of relationshipTypeValues()) {
    const option = el(owner, 'option', { text: value });
    option.value = value;
    relationshipType.append(option);
  }
  const error = el(owner, 'p', { className: 'warn' });
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const create = button(owner, '', 'primary');
  create.dataset['role'] = 'create-relationship';
  let failure: DialogFailure | null = null;
  const showError = (next: DialogFailure | null): void => {
    failure = next;
    error.textContent = next === null ? '' : failureText(lang(), next);
  };
  cancel.addEventListener('click', () => dialog.close());
  create.addEventListener('click', () => {
    const targets = [...to.selectedOptions].map((option) => option.value);
    try {
      onCreate(from.value, targets, relationshipType.value);
      showError(null);
      dialog.close();
    } catch (caught) {
      showError(caught instanceof EditError ? caught.failure : 'cannot-add');
    }
  });
  menu.append(cancel, create);
  dialog.append(heading, fromLabel, from, toLabel, to, relationshipLabel, relationshipType, error, menu);

  function refresh(): void {
    fillIdSelect(from, current(), false);
    fillIdSelect(to, current(), true);
  }
  return {
    dialog,
    refresh,
    apply() {
      heading.textContent = text(lang(), 'relationshipDialog');
      fromLabel.textContent = 'from';
      toLabel.textContent = 'to';
      relationshipLabel.textContent = 'relationshipType';
      cancel.textContent = text(lang(), 'close');
      create.textContent = text(lang(), 'add');
      if (failure) error.textContent = failureText(lang(), failure);
    },
  };
}

function failureText(lang: Lang, failure: DialogFailure): string {
  if (failure === 'cannot-create') return text(lang, 'cannotCreate');
  if (failure === 'cannot-add') return text(lang, 'cannotAdd');
  return text(lang, failure);
}

function fillIdSelect(select: HTMLSelectElement, doc: SpdxDocument, multiple: boolean): void {
  const previous = new Set([...select.selectedOptions].map((option) => option.value));
  clear(select);
  const owner = select.ownerDocument;
  const ids: string[] = [];
  for (const obj of graphOf(doc)) {
    const id = elementId(obj);
    if (id && !ids.includes(id)) ids.push(id);
  }
  for (const id of ids) {
    const option = el(owner, 'option', { text: id });
    option.value = id;
    if (previous.has(id)) option.selected = true;
    select.append(option);
  }
  if (!multiple && select.selectedOptions.length === 0) {
    const first = select.options[0];
    if (first) first.selected = true;
  }
}

function fillSuggestions(list: HTMLDataListElement, doc: SpdxDocument): void {
  clear(list);
  const types = new Set(SUGGESTED_TYPES);
  for (const obj of graphOf(doc)) {
    const type = obj['type'];
    if (typeof type === 'string') types.add(type);
  }
  for (const type of [...types].sort((a, b) => a.localeCompare(b))) {
    const option = el(list.ownerDocument, 'option');
    option.value = type;
    list.append(option);
  }
}

function download(owner: Document, filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = el(owner, 'a');
  anchor.href = url;
  anchor.download = filename;
  owner.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function selectedOption(select: HTMLSelectElement): HTMLOptionElement | undefined {
  return [...select.options].find((option) => option.selected);
}

function button(owner: Document, label: string, className = ''): HTMLButtonElement {
  const node = el(owner, 'button', { text: label, className });
  node.type = 'button';
  return node;
}

function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function el<K extends keyof HTMLElementTagNameMap>(
  owner: Document,
  tag: K,
  props?: { text?: string; className?: string },
): HTMLElementTagNameMap[K] {
  const node = owner.createElement(tag);
  if (props?.className) node.className = props.className;
  if (props?.text !== undefined) node.textContent = props.text;
  return node;
}
