import { createElement, createRelationship, removeElement, removeProperty, setProperty } from '../model/edit.ts';
import { elementId, graphOf, serializeDocument, type SpdxDocument } from '../model/document.ts';
import { parseJsonValue, type Json } from '../model/json.ts';
import {
  cytoscapeElements,
  deleteMessage,
  type GraphElements,
} from '../model/presentation.ts';
import { cellText, orderedIndexes, type Sort, type SortColumn } from '../model/query.ts';
import { relationshipTypeValues, validateDocument } from '../model/validate.ts';
import { renderPage } from '../html/page.ts';
import { attachCytoscape, type GraphBinding } from './graph.ts';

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

export interface PageParts {
  title: string;
  css: string;
  js: string;
}

export interface MountOptions {
  root: HTMLElement;
  document: SpdxDocument;
  parts: PageParts;
  confirm?: (message: string) => boolean;
  attachGraph?: (
    container: HTMLElement,
    elements: GraphElements,
    layout: string,
    onSelect: (index: number | null) => void,
  ) => GraphBinding;
}

export interface Mounted {
  getDocument(): SpdxDocument;
}

export function mount(options: MountOptions): Mounted {
  const state: {
    doc: SpdxDocument;
    selected: number | null;
    query: string;
    type: string;
    sort: Sort;
    layout: string;
  } = {
    doc: options.document,
    selected: null,
    query: '',
    type: '',
    sort: { column: 'type', direction: 'asc' },
    layout: 'cose',
  };
  const ask = options.confirm ?? ((message: string) => window.confirm(message));
  const doc = options.root.ownerDocument;
  const attach = options.attachGraph ?? attachCytoscape;

  clear(options.root);
  const header = el(doc, 'header');
  const title = el(doc, 'h1', { text: 'SPDX Workbench' });
  const search = el(doc, 'input');
  search.type = 'search';
  search.placeholder = '検索';
  search.setAttribute('aria-label', '検索');
  search.dataset['role'] = 'search';
  const typeFilter = el(doc, 'select');
  typeFilter.setAttribute('aria-label', '型');
  typeFilter.dataset['role'] = 'type-filter';
  const layout = el(doc, 'select');
  layout.setAttribute('aria-label', 'レイアウト');
  const layouts: readonly (readonly [string, string])[] = [
    ['cose', 'force-directed'],
    ['breadthfirst', '階層'],
    ['concentric', '放射'],
  ];
  for (const [value, label] of layouts) {
    const option = el(doc, 'option', { text: label });
    option.value = value;
    layout.append(option);
  }
  const saveJson = button(doc, 'JSON-LD を保存', 'primary');
  const saveHtml = button(doc, 'HTML を保存', 'action');
  const openElement = button(doc, 'Element を作成', 'action');
  const openRelationship = button(doc, 'Relationship を作成', 'action');
  header.append(title, search, typeFilter, layout, saveJson, saveHtml, openElement, openRelationship);

  const workspace = el(doc, 'div');
  workspace.id = 'workspace';
  const graphPane = el(doc, 'section');
  graphPane.id = 'graph-pane';
  const counts = el(doc, 'p');
  counts.dataset['role'] = 'counts';
  const graphHost = el(doc, 'div');
  graphHost.id = 'graph';
  graphPane.append(counts, graphHost);
  const tableWrap = el(doc, 'div');
  tableWrap.id = 'table-wrap';
  const table = el(doc, 'table');
  const thead = el(doc, 'thead');
  const headRow = el(doc, 'tr');
  for (const column of COLUMNS) {
    const cell = el(doc, 'th');
    const sortButton = button(doc, columnLabel(column), '');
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

  const elementDialog = buildElementDialog(doc, () => state.doc, (type, name) => {
    const next = createElement(state.doc, { type, name });
    state.doc = next;
    state.selected = graphOf(next).length - 1;
    render();
  });
  const relationshipDialog = buildRelationshipDialog(doc, () => state.doc, (from, to, relationshipType) => {
    const next = createRelationship(state.doc, { from, to, relationshipType });
    state.doc = next;
    state.selected = graphOf(next).length - 1;
    render();
  });
  options.root.append(header, workspace, elementDialog, relationshipDialog.dialog);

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
    state.layout = layout.value;
    render();
  });
  saveJson.addEventListener('click', () => {
    download(doc, 'spdx-workbench.json', serializeDocument(state.doc), 'application/ld+json');
  });
  saveHtml.addEventListener('click', () => {
    const html = renderPage({
      title: options.parts.title,
      css: options.parts.css,
      js: options.parts.js,
      documentJson: serializeDocument(state.doc),
    });
    download(doc, 'spdx-workbench.html', html, 'text/html');
  });
  openElement.addEventListener('click', () => elementDialog.showModal());
  openRelationship.addEventListener('click', () => {
    relationshipDialog.refresh();
    relationshipDialog.dialog.showModal();
  });

  function select(index: number | null): void {
    state.selected = index;
    render();
  }

  function render(): void {
    const filter = { query: state.query, type: state.type };
    fillTypeFilter(typeFilter, state.doc, state.type);
    const rows = orderedIndexes(state.doc, filter, state.sort);
    renderSortLabels(headRow, state.sort);
    renderRows(tbody, state.doc, rows, state.selected, select);
    const elements = cytoscapeElements(state.doc, filter);
    counts.textContent = `ノード ${elements.nodes.length} / 辺 ${elements.edges.length}`;
    if (!graph) graph = attach(graphHost, elements, state.layout, select);
    else graph.update(elements, state.layout);
    graph.select(state.selected);
    renderInspector(inspector, state.doc, state.selected, {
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
        const message = deleteMessage(state.doc, state.selected);
        if (!ask(message)) return;
        state.doc = removeElement(state.doc, state.selected);
        state.selected = null;
        render();
      },
    });
    renderValidation(validation, validateDocument(state.doc), select);
  }

  render();
  return { getDocument: () => state.doc };
}

interface InspectorHandlers {
  set(key: string, value: Json): void;
  removeKey(key: string): void;
  removeObject(): void;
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

function columnLabel(column: SortColumn): string {
  if (column === 'id') return '識別子';
  return column;
}

function renderSortLabels(row: HTMLTableRowElement, sort: Sort): void {
  for (const button of row.querySelectorAll('button')) {
    const column = button.dataset['column'];
    if (column !== 'type' && column !== 'id' && column !== 'name' && column !== 'relationshipType') continue;
    const mark = sort.column === column ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : '';
    button.textContent = `${columnLabel(column)}${mark}`;
  }
}

function renderInspector(
  section: HTMLElement,
  doc: SpdxDocument,
  index: number | null,
  handlers: InspectorHandlers,
): void {
  clear(section);
  const owner = section.ownerDocument;
  const heading = el(owner, 'h2', { text: '詳細' });
  section.append(heading);
  const obj = index === null ? undefined : graphOf(doc)[index];
  if (index === null || !obj) {
    section.append(el(owner, 'p', { text: 'オブジェクトが選択されていません' }));
    return;
  }
  const message = deleteMessage(doc, index);
  if (message.includes('残ります')) section.append(el(owner, 'p', { text: message, className: 'warn' }));
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    if (value === undefined) continue;
    const row = el(owner, 'div', { className: 'property' });
    row.append(el(owner, 'label', { text: key }));
    row.append(editorFor(owner, key, value, (next) => handlers.set(key, next)));
    if (!PROTECTED.has(key)) {
      const remove = button(owner, '削除', '');
      remove.dataset['key'] = key;
      remove.addEventListener('click', () => handlers.removeKey(key));
      row.append(remove);
    }
    section.append(row);
  }
  section.append(addPropertyForm(owner, (key, value) => handlers.set(key, value)));
  const removeObject = button(owner, 'オブジェクトを削除', 'action');
  removeObject.dataset['role'] = 'delete-object';
  removeObject.addEventListener('click', () => handlers.removeObject());
  section.append(removeObject);
}

function editorFor(
  owner: Document,
  key: string,
  value: Json,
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
      error.textContent = 'JSON として読めないため、この Property は更新していません';
    }
  });
  wrap.append(area, error);
  return wrap;
}

function addPropertyForm(owner: Document, onAdd: (key: string, value: Json) => void): HTMLElement {
  const form = el(owner, 'form', { className: 'add-property' });
  const name = el(owner, 'input');
  name.placeholder = 'Property 名';
  name.setAttribute('aria-label', 'Property 名');
  const value = el(owner, 'input');
  value.placeholder = '値';
  value.setAttribute('aria-label', 'Property 値');
  const jsonLabel = el(owner, 'label');
  const asJson = el(owner, 'input');
  asJson.type = 'checkbox';
  jsonLabel.append(asJson, owner.createTextNode(' JSON として保存する'));
  const add = el(owner, 'button', { text: 'Property を追加', className: 'action' });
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
        error.textContent = 'JSON として読めないため、この Property は追加していません';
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
  onSelect: (index: number) => void,
): void {
  clear(section);
  const owner = section.ownerDocument;
  section.append(el(owner, 'h2', { text: '検証' }));
  if (issues.length === 0) {
    section.append(el(owner, 'p', { text: 'JSON Schema に適合しています' }));
    return;
  }
  const list = el(owner, 'ul');
  for (const issue of issues) {
    const item = el(owner, 'li');
    const control = button(owner, `${issue.instancePath} ${issue.message}`, '');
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

function fillTypeFilter(select: HTMLSelectElement, doc: SpdxDocument, current: string): void {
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
  const all = el(owner, 'option', { text: 'すべての型' });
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

function buildElementDialog(
  owner: Document,
  current: () => SpdxDocument,
  onCreate: (type: string, name: string | undefined) => void,
): HTMLDialogElement {
  const dialog = el(owner, 'dialog');
  dialog.append(el(owner, 'h2', { text: 'Element を作成' }));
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
  const cancel = button(owner, '閉じる', 'action');
  const create = button(owner, '作成', 'primary');
  cancel.addEventListener('click', () => dialog.close());
  create.addEventListener('click', () => {
    fillSuggestions(list, current());
    try {
      onCreate(type.value, name.value);
      error.textContent = '';
      type.value = '';
      name.value = '';
      dialog.close();
    } catch (caught) {
      error.textContent = caught instanceof Error ? caught.message : '作成できません';
    }
  });
  dialog.addEventListener('close', () => {
    error.textContent = '';
  });
  dialog.addEventListener('toggle', () => {
    if (dialog.open) fillSuggestions(list, current());
  });
  menu.append(cancel, create);
  dialog.append(type, name, list, error, menu);
  return dialog;
}

function buildRelationshipDialog(
  owner: Document,
  current: () => SpdxDocument,
  onCreate: (from: string, to: string[], relationshipType: string) => void,
): { dialog: HTMLDialogElement; refresh(): void } {
  const dialog = el(owner, 'dialog');
  dialog.append(el(owner, 'h2', { text: 'Relationship を作成' }));
  const from = el(owner, 'select');
  from.setAttribute('aria-label', 'from');
  const to = el(owner, 'select');
  to.multiple = true;
  to.size = 6;
  to.setAttribute('aria-label', 'to');
  const relationshipType = el(owner, 'select');
  relationshipType.setAttribute('aria-label', 'relationshipType');
  for (const value of relationshipTypeValues()) {
    const option = el(owner, 'option', { text: value });
    option.value = value;
    relationshipType.append(option);
  }
  const error = el(owner, 'p', { className: 'warn' });
  const menu = el(owner, 'menu');
  const cancel = button(owner, '閉じる', 'action');
  const create = button(owner, '追加', 'primary');
  cancel.addEventListener('click', () => dialog.close());
  create.addEventListener('click', () => {
    const targets = [...to.selectedOptions].map((option) => option.value);
    try {
      onCreate(from.value, targets, relationshipType.value);
      error.textContent = '';
      dialog.close();
    } catch (caught) {
      error.textContent = caught instanceof Error ? caught.message : '追加できません';
    }
  });
  menu.append(cancel, create);
  dialog.append(
    el(owner, 'label', { text: 'from' }),
    from,
    el(owner, 'label', { text: 'to' }),
    to,
    el(owner, 'label', { text: 'relationshipType' }),
    relationshipType,
    error,
    menu,
  );

  function refresh(): void {
    fillIdSelect(from, current(), false);
    fillIdSelect(to, current(), true);
  }
  return { dialog, refresh };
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

function button(owner: Document, text: string, className: string): HTMLButtonElement {
  const node = el(owner, 'button', { text, className });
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
