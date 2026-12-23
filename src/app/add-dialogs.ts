import { assignRelationships, EditError, type AssignmentResult } from '../model/edit.ts';
import { graphOf, isRelatable, type SpdxDocument } from '../model/document.ts';
import { isShownOnlyClass, primaryType } from '../model/classify.ts';
import type { JsonObject } from '../model/json.ts';
import { nodeLabel } from '../model/tabs.ts';
import { relationshipTypeValues } from '../model/validate.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';
import { button, clear, el, selectedOption } from './dom.ts';
import { PALETTE_CLASSES } from '../model/catalog.ts';

const DEFAULT_RELATIONSHIP_TYPE = 'dependsOn';

type DialogFailure = EditError['failure'] | 'cannot-create' | 'cannot-add';

export function buildElementDialog(
  owner: Document,
  current: () => SpdxDocument,
  lang: () => Lang,
  allow: () => boolean,
  onCreate: (type: string, name: string | undefined) => void,
): { dialog: HTMLDialogElement; apply(): void; open(typeName?: string): void } {
  const dialog = el(owner, 'dialog');
  const heading = el(owner, 'h2');
  const type = el(owner, 'input');
  type.setAttribute('list', 'element-types');
  const list = el(owner, 'datalist');
  list.id = 'element-types';
  const name = el(owner, 'input');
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
    if (!allow()) return;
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
  menu.append(cancel, create);
  dialog.append(heading, type, name, list, error, menu);
  return {
    dialog,
    open(typeName?: string) {
      type.value = typeName ?? '';
      showError(null);
      fillSuggestions(list, current());
      dialog.showModal();
    },
    apply() {
      heading.textContent = text(lang(), 'elementDialog');
      type.placeholder = text(lang(), 'columnType');
      type.setAttribute('aria-label', text(lang(), 'columnType'));
      name.placeholder = text(lang(), 'columnName');
      name.setAttribute('aria-label', text(lang(), 'columnName'));
      cancel.textContent = text(lang(), 'close');
      create.textContent = text(lang(), 'create');
      if (failure) error.textContent = failureText(lang(), failure);
    },
  };
}

export function buildBulkDialog(
  owner: Document,
  current: () => SpdxDocument,
  picked: () => readonly number[],
  lang: () => Lang,
  allow: () => boolean,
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
    option.selected = value === DEFAULT_RELATIONSHIP_TYPE;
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
  const error = el(owner, 'p', { className: 'warn' });
  error.dataset['role'] = 'bulk-error';
  let failed = false;
  const showError = (next: boolean): void => {
    failed = next;
    error.textContent = next ? text(lang(), 'cannotAdd') : '';
  };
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
    if (!allow()) return;
    const chosen = selectedOption(target);
    if (!chosen) return;
    const targetIndex = Number(chosen.value);
    if (!Number.isInteger(targetIndex)) return;
    const way = direction.value === 'in' ? 'in' : 'out';
    let result: AssignmentResult;
    try {
      result = assignRelationships(current(), {
        selected: picked(),
        target: targetIndex,
        relationshipType: relationshipType.value,
        direction: way,
      });
    } catch {
      showError(true);
      return;
    }
    showError(false);
    dialog.close();
    onApply(result);
  });
  dialog.addEventListener('close', () => showError(false));
  menu.append(cancel, applyButton);
  dialog.append(heading, typeLabel, relationshipType, targetLabel, search, target, directionLabel, direction, error, menu);

  return {
    dialog,
    refresh() {
      const excluded = new Set(picked());
      candidates = [];
      graphOf(current()).forEach((obj, index) => {
        if (excluded.has(index) || !isRelatable(obj)) return;
        const id = obj['spdxId'];
        if (typeof id !== 'string') return;
        candidates.push({ index, id, label: candidateLabel(obj, id), type: primaryType(obj) });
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
      if (failed) error.textContent = text(lang(), 'cannotAdd');
    },
  };
}

export function buildRelationshipDialog(
  owner: Document,
  current: () => SpdxDocument,
  lang: () => Lang,
  allow: () => boolean,
  onCreate: (from: string, to: string[], relationshipType: string) => void,
): { dialog: HTMLDialogElement; refresh(): void; apply(): void } {
  const dialog = el(owner, 'dialog');
  dialog.dataset['role'] = 'relationship-dialog';
  const heading = el(owner, 'h2');
  const search = el(owner, 'input');
  search.type = 'search';
  search.dataset['role'] = 'relationship-search';
  const fromLabel = el(owner, 'label');
  const from = el(owner, 'select');
  from.size = 6;
  from.dataset['role'] = 'relationship-from';
  const toLabel = el(owner, 'label');
  const to = el(owner, 'select');
  to.multiple = true;
  to.size = 6;
  to.dataset['role'] = 'relationship-to';
  const relationshipLabel = el(owner, 'label');
  const relationshipType = el(owner, 'select');
  relationshipType.dataset['role'] = 'relationship-type';
  for (const value of relationshipTypeValues()) {
    const option = el(owner, 'option', { text: value });
    option.value = value;
    option.selected = value === DEFAULT_RELATIONSHIP_TYPE;
    relationshipType.append(option);
  }
  const error = el(owner, 'p', { className: 'warn' });
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const create = button(owner, '', 'primary');
  create.dataset['role'] = 'create-relationship';
  let failure: DialogFailure | null = null;
  let candidates: IdCandidate[] = [];
  const showError = (next: DialogFailure | null): void => {
    failure = next;
    error.textContent = next === null ? '' : failureText(lang(), next);
  };
  const fill = (): void => {
    fillIdSelect(from, candidates, search.value, lang());
    fillIdSelect(to, candidates, search.value, lang());
  };
  search.addEventListener('input', () => fill());
  cancel.addEventListener('click', () => dialog.close());
  create.addEventListener('click', () => {
    if (!allow()) return;
    const targets = selectedValues(to);
    try {
      onCreate(selectedValues(from)[0] ?? '', targets, relationshipType.value);
      showError(null);
      dialog.close();
    } catch (caught) {
      showError(caught instanceof EditError ? caught.failure : 'cannot-add');
    }
  });
  dialog.addEventListener('close', () => showError(null));
  menu.append(cancel, create);
  dialog.append(heading, search, fromLabel, from, toLabel, to, relationshipLabel, relationshipType, error, menu);

  return {
    dialog,
    refresh() {
      candidates = idCandidates(current());
      fill();
    },
    apply() {
      heading.textContent = text(lang(), 'relationshipDialog');
      search.placeholder = text(lang(), 'bulkTargetSearch');
      search.setAttribute('aria-label', text(lang(), 'bulkTargetSearch'));
      fromLabel.textContent = text(lang(), 'relationshipFrom');
      from.setAttribute('aria-label', text(lang(), 'relationshipFrom'));
      toLabel.textContent = text(lang(), 'relationshipTo');
      to.setAttribute('aria-label', text(lang(), 'relationshipTo'));
      relationshipLabel.textContent = text(lang(), 'bulkType');
      relationshipType.setAttribute('aria-label', text(lang(), 'bulkType'));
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

interface IdCandidate {
  id: string;
  label: string;
  haystack: string;
}

function candidateLabel(obj: JsonObject, id: string): string {
  const name = nodeLabel(obj);
  return name === id ? id : `${name} (${id})`;
}

function idCandidates(doc: SpdxDocument): IdCandidate[] {
  const seen = new Set<string>();
  const found: IdCandidate[] = [];
  for (const obj of graphOf(doc)) {
    if (!isRelatable(obj)) continue;
    const id = obj['spdxId'];
    if (typeof id !== 'string' || seen.has(id)) continue;
    seen.add(id);
    const label = candidateLabel(obj, id);
    found.push({ id, label, haystack: `${label}\n${primaryType(obj)}`.toLowerCase() });
  }
  return found;
}

function selectedValues(select: HTMLSelectElement): string[] {
  return [...select.options].filter((option) => option.selected).map((option) => option.value);
}

const ID_OPTION_LIMIT = 300;

function fillIdSelect(select: HTMLSelectElement, candidates: readonly IdCandidate[], query: string, lang: Lang): void {
  const previous = new Set(selectedValues(select));
  const needle = query.trim().toLowerCase();
  clear(select);
  const owner = select.ownerDocument;
  let listed = 0;
  let hidden = 0;
  for (const item of candidates) {
    const chosen = previous.has(item.id);
    if (!chosen) {
      if (needle !== '' && !item.haystack.includes(needle)) continue;
      if (listed >= ID_OPTION_LIMIT) {
        hidden += 1;
        continue;
      }
      listed += 1;
    }
    const option = el(owner, 'option', { text: item.label });
    option.value = item.id;
    option.title = item.id;
    select.append(option);
    if (chosen) option.selected = true;
  }
  if (hidden === 0) return;
  const more = el(owner, 'option', { text: text(lang, 'idMore', { count: hidden }) });
  more.value = '';
  more.disabled = true;
  more.dataset['role'] = 'id-more';
  select.append(more);
}

function fillSuggestions(list: HTMLDataListElement, doc: SpdxDocument): void {
  clear(list);
  const types = new Set<string>(PALETTE_CLASSES);
  for (const obj of graphOf(doc)) {
    const type = obj['type'];
    if (typeof type === 'string' && !isShownOnlyClass(type)) types.add(type);
  }
  for (const type of [...types].sort((a, b) => a.localeCompare(b))) {
    const option = el(list.ownerDocument, 'option');
    option.value = type;
    list.append(option);
  }
}
