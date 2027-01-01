import { EditError, type AssignmentRequest, type RelationshipEnd, type RelationshipInput } from '../model/edit.ts';
import { relationshipRule } from '../model/relationship-rules.ts';
import { isKindOf, isReadOnlyClass } from '../model/classify.ts';
import { relationshipTypeValues } from '../model/validate.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';
import { button, el, selectedOption } from './dom.ts';
import { classProperties, PALETTE_CLASSES } from '../model/catalog.ts';
import { folded, needleOf } from '../model/query.ts';

const DEFAULT_RELATIONSHIP_TYPE = 'dependsOn';
const SCOPES = classProperties('LifecycleScopedRelationship').find(({ key }) => key === 'scope')?.values ?? [];

type DialogFailure = EditError['failure'] | 'cannot-create' | 'cannot-add';

export function buildElementDialog(
  owner: Document,
  typesInUse: () => readonly string[],
  lang: () => Lang,
  allow: () => boolean,
  onCreate: (type: string, name: string) => void,
): { dialog: HTMLDialogElement; apply(): void; open(typeName?: string): void } {
  const dialog = el(owner, 'dialog');
  const heading = el(owner, 'h2');
  const type = el(owner, 'input');
  type.setAttribute('list', 'element-types');
  const list = el(owner, 'datalist');
  list.id = 'element-types';
  const name = el(owner, 'input');
  const { error, showError, retranslateError } = failureLine(owner, lang);
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const create = button(owner, '', 'primary');
  create.dataset['role'] = 'create-element';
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
      fillSuggestions(list, typesInUse());
      dialog.showModal();
    },
    apply() {
      heading.textContent = text(lang(), 'openElement');
      type.placeholder = text(lang(), 'columnType');
      type.setAttribute('aria-label', text(lang(), 'columnType'));
      name.placeholder = text(lang(), 'columnName');
      name.setAttribute('aria-label', text(lang(), 'columnName'));
      cancel.textContent = text(lang(), 'close');
      create.textContent = text(lang(), 'create');
      retranslateError();
    },
  };
}

export function buildBulkDialog(
  owner: Document,
  lang: () => Lang,
  allow: () => boolean,
  onApply: (request: Omit<AssignmentRequest, 'selected'>) => void,
): { dialog: HTMLDialogElement; open(targets: readonly RelationshipEnd[]): void; apply(): void } {
  const dialog = el(owner, 'dialog', { dataRole: 'bulk-dialog' });
  const heading = el(owner, 'h2');
  const typeLabel = el(owner, 'label');
  const relationshipType = relationshipTypeSelect(owner, 'bulk-type');
  const targetLabel = el(owner, 'label');
  const search = el(owner, 'input');
  search.type = 'search';
  search.dataset['role'] = 'bulk-target-search';
  const target = el(owner, 'select');
  target.size = 6;
  target.dataset['role'] = 'bulk-target';
  const directionLabel = el(owner, 'label');
  const direction = el(owner, 'select', { dataRole: 'bulk-direction' });
  const outward = el(owner, 'option');
  outward.value = 'out';
  outward.dataset['label'] = 'bulkDirectionOut';
  const inward = el(owner, 'option');
  inward.value = 'in';
  inward.dataset['label'] = 'bulkDirectionIn';
  direction.append(outward, inward);
  const { error, showError, retranslateError } = failureLine(owner, lang);
  error.dataset['role'] = 'bulk-error';
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const applyButton = button(owner, '', 'primary');
  applyButton.dataset['role'] = 'bulk-apply';
  let candidates: readonly RelationshipEnd[] = [];

  const fillTargets = (): void => {
    const previous = target.value;
    const needle = needleOf(search.value);
    target.replaceChildren();
    const matches = candidates.filter((item) => {
      if (needle === '') return true;
      const haystack = folded(`${candidateLabel(item)}\n${item.type}`);
      return haystack.includes(needle);
    });
    for (const item of matches) {
      const option = el(owner, 'option', { text: candidateLabel(item) });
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
    try {
      onApply({ target: targetIndex, relationshipType: relationshipType.value, direction: way });
      dialog.close();
    } catch {
      showError('cannot-add');
    }
  });
  dialog.addEventListener('close', () => showError(null));
  menu.append(cancel, applyButton);
  for (const [label, control] of [[typeLabel, relationshipType], [targetLabel, target], [directionLabel, direction]] as const) nameBy(label, control);
  dialog.append(heading, typeLabel, relationshipType, targetLabel, search, target, directionLabel, direction, error, menu);

  return {
    dialog,
    open(targets) {
      candidates = targets;
      fillTargets();
      dialog.showModal();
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
      retranslateError();
    },
  };
}

export function buildRelationshipDialog(
  owner: Document,
  lang: () => Lang,
  allow: () => boolean,
  onCreate: (input: RelationshipInput) => void,
): { dialog: HTMLDialogElement; open(ends: readonly RelationshipEnd[]): void; apply(): void } {
  const dialog = el(owner, 'dialog', { dataRole: 'relationship-dialog' });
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
  const relationshipType = relationshipTypeSelect(owner, 'relationship-type');
  const scopeLabel = el(owner, 'label'), scope = el(owner, 'select', { dataRole: 'relationship-scope' }), noScope = el(owner, 'option');
  noScope.value = '';
  scope.append(noScope, ...SCOPES.map((value) => {
    const option = el(owner, 'option', { text: value });
    option.value = value;
    return option;
  }));
  const unexpected = el(owner, 'p', { className: 'warn', dataRole: 'relationship-unexpected' });
  unexpected.setAttribute('role', 'status');
  let typeOf = new Map<string, string>();
  const chosenType = (): string => selectedOption(relationshipType)?.value ?? '';
  const warn = (): void => {
    const rule = relationshipRule(chosenType()), ends = selectedValues(from), targets = selectedValues(to);
    const differs = (ids: readonly string[], cls: string): boolean => cls !== 'Element' && ids.some((id) => !isKindOf(typeOf.get(id) ?? '', cls));
    const isSelf = targets.some((id) => ends.includes(id));
    unexpected.textContent = isSelf ? text(lang(), 'relationshipSelf')
      : differs(ends, rule.from) || differs(targets, rule.to) ? text(lang(), 'relationshipUnexpected', { type: chosenType(), ...rule }) : '';
  };
  const { error, showError, retranslateError } = failureLine(owner, lang);
  const menu = el(owner, 'menu');
  const cancel = button(owner, '', 'action');
  const create = button(owner, '', 'primary');
  create.dataset['role'] = 'create-relationship';
  let candidates: IdCandidate[] = [];
  const fill = (): void => {
    fillIdSelect(from, candidates, search.value, lang());
    fillIdSelect(to, candidates, search.value, lang());
    warn();
  };
  search.addEventListener('input', () => fill());
  for (const control of [from, to, relationshipType]) control.addEventListener('change', warn);
  cancel.addEventListener('click', () => dialog.close());
  create.addEventListener('click', () => {
    if (!allow()) return;
    const chosenScope = selectedOption(scope)?.value ?? '';
    try {
      onCreate({
        from: selectedValues(from)[0] ?? '', to: selectedValues(to), relationshipType: chosenType(),
        ...(chosenScope !== '' && { type: 'LifecycleScopedRelationship', scope: chosenScope }),
      });
      showError(null);
      dialog.close();
    } catch (caught) {
      showError(caught instanceof EditError ? caught.failure : 'cannot-add');
    }
  });
  dialog.addEventListener('close', () => showError(null));
  menu.append(cancel, create);
  for (const [label, control] of [[fromLabel, from], [toLabel, to], [relationshipLabel, relationshipType], [scopeLabel, scope]] as const) nameBy(label, control);
  dialog.append(heading, search, fromLabel, from, toLabel, to, relationshipLabel, relationshipType, scopeLabel, scope, unexpected, error, menu);

  return {
    dialog,
    open(ends) {
      candidates = idCandidates(ends);
      typeOf = new Map(ends.map(({ id, type }) => [id, type]));
      noScope.selected = true;
      fill();
      dialog.showModal();
    },
    apply() {
      heading.textContent = text(lang(), 'openRelationship');
      scopeLabel.textContent = text(lang(), 'relationshipScope');
      noScope.textContent = text(lang(), 'relationshipNoScope');
      warn();
      search.placeholder = text(lang(), 'bulkTargetSearch');
      search.setAttribute('aria-label', text(lang(), 'bulkTargetSearch'));
      fromLabel.textContent = text(lang(), 'relationshipFrom');
      toLabel.textContent = text(lang(), 'relationshipTo');
      relationshipLabel.textContent = text(lang(), 'bulkType');
      cancel.textContent = text(lang(), 'close');
      create.textContent = text(lang(), 'add');
      retranslateError();
    },
  };
}

export function nameBy(label: HTMLLabelElement, control: HTMLElement): void {
  control.id = control.dataset['role']!;
  label.setAttribute('for', control.id);
}

function relationshipTypeSelect(owner: Document, role: string): HTMLSelectElement {
  const select = el(owner, 'select', { dataRole: role });
  for (const value of relationshipTypeValues()) {
    const option = el(owner, 'option', { text: value });
    option.value = value;
    option.selected = value === DEFAULT_RELATIONSHIP_TYPE;
    select.append(option);
  }
  return select;
}

function failureLine(owner: Document, lang: () => Lang): { error: HTMLParagraphElement; showError(next: DialogFailure | null): void; retranslateError(): void } {
  const error = el(owner, 'p', { className: 'warn' });
  let failure: DialogFailure | null = null;
  return {
    error,
    showError(next) {
      failure = next;
      error.textContent = next === null ? '' : failureText(lang(), next);
    },
    retranslateError() {
      if (failure) error.textContent = failureText(lang(), failure);
    },
  };
}

function failureText(lang: Lang, failure: DialogFailure): string {
  if (failure === 'cannot-create') return text(lang, 'cannotCreate');
  if (failure === 'cannot-add') return text(lang, 'cannotAdd');
  return text(lang, failure);
}

export interface IdCandidate {
  id: string;
  label: string;
  haystack: string;
}

function candidateLabel({ id, name }: RelationshipEnd): string {
  return name === id ? id : `${name} (${id})`;
}

export function idCandidates(ends: readonly RelationshipEnd[]): IdCandidate[] {
  const seen = new Set<string>();
  const found: IdCandidate[] = [];
  for (const end of ends) {
    if (seen.has(end.id)) continue;
    seen.add(end.id);
    const label = candidateLabel(end);
    found.push({ id: end.id, label, haystack: folded(`${label}\n${end.type}`) });
  }
  return found;
}

export function selectedValues(select: HTMLSelectElement): string[] {
  return [...select.options].filter((option) => option.selected).map((option) => option.value);
}

const ID_OPTION_LIMIT = 300;

export function fillIdSelect(select: HTMLSelectElement, candidates: readonly IdCandidate[], query: string, lang: Lang): void {
  const previous = new Set(selectedValues(select));
  const needle = needleOf(query);
  select.replaceChildren();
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

function fillSuggestions(list: HTMLDataListElement, typesInUse: readonly string[]): void {
  list.replaceChildren();
  const types = new Set([...PALETTE_CLASSES, ...typesInUse.filter((type) => !isReadOnlyClass(type))]);
  for (const type of [...types].sort((a, b) => a.localeCompare(b))) {
    const option = el(list.ownerDocument, 'option');
    option.value = type;
    list.append(option);
  }
}
