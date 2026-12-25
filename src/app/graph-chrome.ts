import { graphOf, type SpdxDocument } from '../model/document.ts';
import type { JsonObject } from '../model/json.ts';
import type { RelationshipClassChoice } from '../model/relationship-rules.ts';
import { popupModel, shortenId, type PopupLine } from '../model/popup.ts';
import { edgeColor, individualLabel, legendEntries, typeLegend, type GraphElements } from '../model/presentation.ts';
import { displayName, nodeLabel } from '../model/tabs.ts';
import { isPackageScope } from '../model/tables.ts';
import type { Lang } from '../html/page.ts';
import { familyColor, nodeColor } from './theme.ts';
import { text } from './i18n.ts';
import { icon } from './icons.ts';
import { button, el, selectedOption } from './dom.ts';
import { NO_NODE_ACTIONS, goToControl, nodeControls, type NodeActions, type NodeHandlers, type RelatedElements } from './node-actions.ts';
import { shapeIcon } from './shapes.ts';
import type { ScopeName } from './table-page.ts';
import { scopeChip } from './table-status.ts';

interface ChooserModel {
  title: string;
  classes: readonly RelationshipClassChoice[];
  at: { x: number; y: number };
  lang: Lang;
  choose(type: string, cls: string): void;
  cancel(): void;
}

export function renderChooser(host: HTMLElement, model: ChooserModel): void {
  host.replaceChildren();
  const owner = host.ownerDocument;
  const box = el(owner, 'div', { className: 'connect-chooser' });
  box.dataset['role'] = 'connect-chooser';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', text(model.lang, 'chooseType'));
  const width = host.clientWidth;
  const height = host.clientHeight;
  box.style.left = `${Math.max(8, Math.min(model.at.x, width > 0 ? width - 280 : model.at.x))}px`;
  box.style.top = `${Math.max(8, Math.min(model.at.y, height > 0 ? height - 328 : model.at.y))}px`;
  const filter = el(owner, 'input');
  filter.type = 'search';
  filter.dataset['role'] = 'connect-filter';
  filter.placeholder = text(model.lang, 'filterTypes');
  filter.setAttribute('aria-label', text(model.lang, 'filterTypes'));
  const kind = el(owner, 'select');
  kind.dataset['role'] = 'connect-class';
  kind.setAttribute('aria-label', text(model.lang, 'relationshipClass'));
  for (const choice of model.classes) {
    const option = el(owner, 'option', { text: choice.cls });
    option.value = choice.cls;
    kind.append(option);
  }
  kind.hidden = model.classes.length < 2;
  const list = el(owner, 'ul');
  const fill = (): void => {
    list.replaceChildren();
    const needle = filter.value.trim().toLowerCase();
    const chosen = model.classes.find((choice) => choice.cls === selectedOption(kind)?.value) ?? model.classes[0];
    if (!chosen) return;
    for (const type of chosen.types) {
      if (needle !== '' && !type.toLowerCase().includes(needle)) continue;
      const item = el(owner, 'li');
      const pick = button(owner, '');
      pick.dataset['role'] = 'connect-type';
      pick.dataset['type'] = type;
      appendSwatch(pick, edgeColor(type), type);
      pick.addEventListener('click', () => model.choose(type, chosen.cls));
      item.append(pick);
      list.append(item);
    }
  };
  filter.addEventListener('input', fill);
  kind.addEventListener('change', fill);
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    model.cancel();
  });
  const cancel = button(owner, text(model.lang, 'close'), 'action');
  cancel.dataset['role'] = 'connect-cancel';
  cancel.addEventListener('click', () => model.cancel());
  fill();
  box.append(el(owner, 'p', { text: model.title }), kind, filter, list, cancel);
  host.append(box);
  filter.focus();
}

export function renderScope(host: HTMLElement, doc: SpdxDocument, scope: number | null, lang: Lang, onClear: () => void, onReturn: (() => void) | null): void {
  host.replaceChildren();
  const name = scopeName(doc, scope);
  host.hidden = name === null;
  if (!name) return;
  const owner = host.ownerDocument;
  if (onReturn) {
    const back = button(owner, '', 'primary tool graph-return');
    back.dataset['role'] = 'graph-return';
    back.title = text(lang, 'returnTableHint');
    back.append(icon(owner, 'undo'), el(owner, 'span', { text: text(lang, 'returnTable'), className: 'tool-label' }));
    back.addEventListener('click', onReturn);
    host.append(back);
  }
  host.append(scopeChip(owner, lang, name, onClear));
}

export function scopeName(doc: SpdxDocument, scope: number | null): ScopeName | null {
  const obj = scope === null ? undefined : graphOf(doc)[scope];
  return obj ? { name: displayName(obj), package: isPackageScope(doc, scope) } : null;
}

export type EmptyReason = { kind: 'document' } | { kind: 'filter'; filter: string };

export function renderEmpty(host: HTMLElement, reason: EmptyReason | null, lang: Lang, onClear: () => void): void {
  host.replaceChildren();
  host.hidden = reason === null;
  if (reason === null) return;
  const owner = host.ownerDocument;
  const box = el(owner, 'div', { className: 'empty-state' });
  box.dataset['role'] = 'empty';
  box.dataset['kind'] = reason.kind;
  if (reason.kind === 'document') {
    box.append(el(owner, 'p', { text: text(lang, 'emptyDocument') }));
  } else {
    box.append(el(owner, 'p', { text: text(lang, 'emptyFilter', { filter: reason.filter }) }));
    const reset = button(owner, text(lang, 'clearFilter'), 'primary');
    reset.dataset['role'] = 'clear-filter';
    reset.addEventListener('click', () => onClear());
    box.append(reset);
  }
  host.append(box);
}

export function renderPreparing(host: HTMLElement, lang: Lang): void {
  host.replaceChildren();
  host.hidden = false;
  const box = el(host.ownerDocument, 'div', { className: 'empty-state' });
  box.dataset['role'] = 'graph-preparing';
  box.setAttribute('role', 'status');
  box.append(el(host.ownerDocument, 'p', { text: text(lang, 'graphPreparing') }));
  host.append(box);
}

export function renderBreadcrumb(host: HTMLElement, doc: SpdxDocument, breadcrumb: readonly number[], lang: Lang, onLevel: (level: number) => void): void {
  host.replaceChildren();
  host.hidden = breadcrumb.length === 0;
  if (breadcrumb.length === 0) return;
  const owner = host.ownerDocument;
  const nav = el(owner, 'nav', { className: 'breadcrumb' });
  nav.dataset['role'] = 'breadcrumb';
  nav.setAttribute('aria-label', text(lang, 'breadcrumb'));
  const root = button(owner, text(lang, 'breadcrumbRoot'));
  root.dataset['role'] = 'breadcrumb-root';
  root.addEventListener('click', () => onLevel(0));
  nav.append(root);
  breadcrumb.forEach((index, place) => {
    const obj = graphOf(doc)[index];
    nav.append(el(owner, 'span', { text: '›', className: 'breadcrumb-separator' }));
    const step = button(owner, obj ? nodeLabel(obj) : '');
    step.dataset['role'] = 'breadcrumb-step';
    if (place === breadcrumb.length - 1) step.setAttribute('aria-current', 'location');
    step.addEventListener('click', () => onLevel(place + 1));
    nav.append(step);
  });
  host.append(nav);
}

export function renderLegend(
  host: HTMLElement,
  elements: GraphElements,
  whole: GraphElements | null,
  lang: Lang,
  activeType: string | null,
  onType: (type: string) => void,
): void {
  const wasOpen = new Map<string, boolean>();
  for (const part of host.querySelectorAll('details')) wasOpen.set(part.dataset['part'] ?? '', part.open);
  host.replaceChildren();
  const owner = host.ownerDocument;
  const section = (part: string, summaryRole: string, label: string): { details: HTMLDetailsElement; list: HTMLUListElement } => {
    const details = el(owner, 'details');
    details.dataset['part'] = part;
    details.open = wasOpen.get(part) ?? true;
    const summary = el(owner, 'summary', { text: label });
    summary.dataset['role'] = summaryRole;
    const list = el(owner, 'ul');
    details.append(summary, list);
    return { details, list };
  };
  const types = typeLegend(elements, whole ?? undefined);
  const number = new Intl.NumberFormat(lang);
  if (types.length > 0) {
    const part = section('types', 'legend-types-summary', text(lang, 'legendTypes'));
    for (const entry of types) {
      const item = el(owner, 'li');
      const row = button(owner, '', 'legend-type');
      row.dataset['role'] = 'legend-type';
      row.dataset['nodeType'] = entry.type;
      row.dataset['shape'] = entry.shape;
      row.disabled = activeType === null;
      row.setAttribute('aria-pressed', activeType === entry.type ? 'true' : 'false');
      const total = entry.total;
      const partial = total !== undefined && total > entry.count;
      const count = el(owner, 'span', { text: partial ? `${number.format(entry.count)} / ${number.format(total)}` : number.format(entry.count), className: 'legend-count' });
      if (partial) count.title = text(lang, 'legendShown', { shown: number.format(entry.count), total: number.format(total) });
      row.append(shapeIcon(owner, entry.shape, nodeColor(owner, entry.color)), el(owner, 'span', { text: entry.type }), count);
      row.addEventListener('click', () => onType(entry.type));
      item.append(row);
      part.list.append(item);
    }
    host.append(part.details);
  }
  const entries = legendEntries(elements.edges.map((edge) => edge.data.label));
  if (entries.length === 0) return;
  const part = section('relationships', 'legend-summary', text(lang, 'legend'));
  for (const entry of entries) {
    const item = el(owner, 'li');
    item.dataset['type'] = entry.type;
    item.dataset['color'] = entry.color;
    appendSwatch(item, entry.color, entry.type);
    part.list.append(item);
  }
  host.append(part.details);
}

interface PopupHandlers extends NodeHandlers {
  close(): void;
  openNeighbors(index: number): void;
  table?(): void;
  edit?(): void;
}

export function renderPopup(
  host: HTMLElement,
  doc: SpdxDocument,
  index: number | null,
  open: boolean,
  externalId: string | null,
  actions: NodeActions,
  related: RelatedElements,
  lang: Lang,
  handlers: PopupHandlers,
): void {
  host.replaceChildren();
  if (!open) return;
  const owner = host.ownerDocument;
  if (externalId) {
    const content = popupFrame(owner, individualLabel(externalId) ?? shortenId(externalId), text(lang, 'external'), familyColor(owner, 'other'));
    content.append(popupActions(owner, lang, handlers, null, NO_NODE_ACTIONS));
    host.append(content);
    return;
  }
  if (index === null) return;
  const model = popupModel(doc, index);
  if (!model) return;
  const content = popupFrame(owner, model.title, model.type, familyColor(owner, model.family));
  content.append(...goToControl(owner, lang, 'popup', related, handlers.related));
  appendLines(content, model.core, 'popup-core');
  appendLines(content, model.creation, 'popup-creation');
  if (model.relations.length > 0) {
    const list = el(owner, 'ul', { className: 'popup-relationships' });
    list.dataset['role'] = 'popup-relationships';
    for (const relation of model.relations) {
      const item = el(owner, 'li', { text: relation.text });
      item.dataset['direction'] = relation.direction;
      item.dataset['type'] = relation.type;
      list.append(item);
    }
    content.append(list);
  }
  appendLines(content, model.rest, 'popup-rest');
  content.append(popupActions(owner, lang, handlers, index, actions));
  host.append(content);
}

function popupFrame(owner: Document, title: string, typeName: string, color: string): HTMLDivElement {
  const content = el(owner, 'div', { className: 'graph-popup' });
  content.dataset['role'] = 'graph-popup';
  const heading = el(owner, 'p', { className: 'popup-title', text: title });
  heading.dataset['role'] = 'popup-title';
  const badge = el(owner, 'p', { className: 'popup-type' });
  badge.dataset['role'] = 'popup-type';
  appendSwatch(badge, color, typeName);
  content.append(heading, badge);
  return content;
}

function appendSwatch(parent: HTMLElement, color: string, label: string): void {
  const swatch = el(parent.ownerDocument, 'span', { className: 'swatch' });
  swatch.style.backgroundColor = color;
  parent.append(swatch, el(parent.ownerDocument, 'span', { text: label }));
}

function appendLines(content: HTMLElement, lines: PopupLine[], role: string): void {
  if (lines.length === 0) return;
  const list = el(content.ownerDocument, 'dl');
  list.dataset['role'] = role;
  for (const field of lines) {
    const row = el(content.ownerDocument, 'div');
    row.append(el(content.ownerDocument, 'dt', { text: field.key }));
    const value = el(content.ownerDocument, 'dd', { text: field.text });
    value.tabIndex = 0;
    value.title = field.title;
    row.append(value);
    list.append(row);
  }
  content.append(list);
}

function popupActions(
  owner: Document,
  lang: Lang,
  handlers: PopupHandlers,
  index: number | null,
  nodeActions: NodeActions,
): HTMLDivElement {
  const actions = el(owner, 'div', { className: 'popup-actions' });
  if (index !== null) {
    const openNeighbors = button(owner, text(lang, 'showNeighbors'), 'action');
    openNeighbors.dataset['role'] = 'show-neighbors';
    openNeighbors.addEventListener('click', () => handlers.openNeighbors(index));
    actions.append(...nodeControls(owner, lang, 'popup', index, nodeActions, handlers), openNeighbors);
    const onTable = handlers.table;
    if (onTable) {
      const table = button(owner, text(lang, 'showInTable'), 'action');
      table.dataset['role'] = 'popup-table';
      table.addEventListener('click', () => onTable());
      actions.append(table);
    }
    const onEdit = handlers.edit;
    if (onEdit) {
      const edit = button(owner, text(lang, 'popupEdit'), 'action');
      edit.dataset['role'] = 'popup-edit';
      edit.addEventListener('click', () => onEdit());
      actions.append(edit);
    }
  }
  const close = button(owner, text(lang, 'close'), 'action');
  close.dataset['role'] = 'popup-close';
  close.addEventListener('click', () => handlers.close());
  actions.append(close);
  return actions;
}

const typesByRoot = new WeakMap<JsonObject, readonly string[]>();

function typesOf(doc: SpdxDocument): readonly string[] {
  const known = typesByRoot.get(doc.root);
  if (known) return known;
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
  const sorted = [...types].sort((a, b) => a.localeCompare(b));
  typesByRoot.set(doc.root, sorted);
  return sorted;
}

export function fillTypeFilter(select: HTMLSelectElement, doc: SpdxDocument, current: string, lang: Lang): string {
  const types = typesOf(doc);
  select.replaceChildren();
  const owner = select.ownerDocument;
  const all = el(owner, 'option', { text: text(lang, 'allTypes') });
  all.value = '';
  select.append(all);
  const chosen = types.includes(current) || current === '' ? current : '';
  for (const type of types) {
    const option = el(owner, 'option', { text: type });
    option.value = type;
    option.selected = type === chosen;
    select.append(option);
  }
  all.selected = chosen === '';
  return chosen;
}
