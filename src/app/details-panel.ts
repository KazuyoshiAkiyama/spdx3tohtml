import { isReadOnly, primaryType, typeFamily } from '../model/classify.ts';
import { parseNumber, PROTECTED } from '../model/cell-edit.ts';
import { propertyVocabulary, type Candidate } from '../model/suggest.ts';
import type { Inspected } from '../model/inspect.ts';
import { parseExactJson, type Json } from '../model/json.ts';
import { nodeShape } from '../model/presentation.ts';
import { impactOf } from '../model/impact.ts';
import { nodeLabel } from '../model/tabs.ts';
import type { Statement } from '../model/vex.ts';
import { spdx2Field } from '../model/spdx2-fields.ts';
import type { ListedText } from '../model/license-texts.ts';
import type { DiffLine } from '../model/diff.ts';
import type { LicenseNote } from '../model/tables.ts';
import type { Lang } from '../html/page.ts';
import { familyColor } from './theme.ts';
import { text } from './i18n.ts';
import { attachCombobox } from './combobox.ts';
import { iconButton } from './icons.ts';
import { action, button, el } from './dom.ts';
import { goToControl, nodeControls, type NodeActions, type NodeHandlers, type RelatedElements } from './node-actions.ts';
import { emptyValue, profileFields, type ClassProperty } from '../model/catalog.ts';
import { shapeIcon } from './shapes.ts';
import type { Screen } from './screen.ts';
import { diffLine, webLink } from './cells.ts';
import { webAddress } from '../model/web-address.ts';

const TEXT_COLUMNS = 16;

const TEXT_ROWS_LIMIT = 8;

interface DetailsHandlers {
  set(key: string, value: Json): void;
  removeKey(key: string): void;
  removeObject(): void;
  attempt(): void;
  copy(value: string, done: string): Promise<boolean>;
  related?(index: number): void;
  graph?: Pick<NodeHandlers, 'expand' | 'collapse'> & { openNeighbors(): void };
  select(index: number): void;
}

// A package with the vulnerability that the panel shows. Without `judge`, no assessment can be about the two alone.
export interface JudgedPackage {
  node: number;
  name: string;
  said: Statement | undefined;
  judge: (() => void) | undefined;
}

// Only a document that is in memory as a whole can answer these.
interface DetailsExtras {
  changes: readonly DiffLine[];
  // Of a vulnerability.
  packages: readonly JudgedPackage[];
  addJudgment: (() => void) | undefined;
  copyOf?(index: number): string;
  warning(index: number): string;
  taken(id: string, index: number): boolean;
  candidates(typeName: string, key: string, value: Json): (() => readonly Candidate[]) | undefined;
}

export function renderDetails(
  section: HTMLElement,
  shown: Inspected | null,
  nodeActions: NodeActions,
  related: RelatedElements,
  extras: DetailsExtras,
  lang: Lang,
  mode: Screen['mode']['kind'],
  handlers: DetailsHandlers,
): void {
  section.replaceChildren();
  const readOnly = shown !== null && isReadOnly(shown.element);
  const editable = mode === 'edit' && !readOnly;
  const offersEdit = mode !== 'viewOnly' && !readOnly;
  section.dataset['editable'] = editable ? 'true' : 'false';
  const owner = section.ownerDocument;
  const heading = el(owner, 'h2', { text: text(lang, 'details') });
  section.append(heading);
  if (shown === null) {
    section.append(el(owner, 'p', { text: text(lang, 'noneSelected') }));
    return;
  }
  const { index, element: obj, linked: { relations, licenses }, listed } = shown;
  const typeName = primaryType(obj);
  const badge = el(owner, 'p', { className: 'details-type', dataRole: 'details-type' });
  badge.append(shapeIcon(owner, nodeShape(typeName), familyColor(owner, typeFamily(typeName))), el(owner, 'span', { text: typeName }));
  section.append(badge);
  const bindCopy = (click: HTMLButtonElement, value: () => string, done: string): void => {
    click.addEventListener('click', () => void handlers.copy(value(), done));
  };
  const copyRow = el(owner, 'div', { className: 'details-actions' });
  const { copyOf } = extras;
  if (copyOf) {
    const wholeCopy = iconButton(owner, 'copy', text(lang, 'copyElement'), text(lang, 'copyElementHint'));
    wholeCopy.dataset['role'] = 'copy-element';
    bindCopy(wholeCopy, () => copyOf(index), text(lang, 'copiedElement', { name: nodeLabel(obj) }));
    copyRow.append(wholeCopy);
  }
  if (handlers.related) copyRow.append(...goToControl(owner, lang, 'details', related, handlers.related));
  section.append(copyRow);
  if (relations.length > 0) {
    const list = el(owner, 'ul', { className: 'details-relationships', dataRole: 'details-relationships' });
    for (const relation of relations) list.append(el(owner, 'li', { text: relation.text }));
    section.append(list);
  }
  if (extras.changes.length > 0) {
    const list = el(owner, 'ul');
    for (const line of extras.changes) list.append(diffLine(owner, line, 'li'));
    const part = el(owner, 'div', { className: 'details-changes', dataRole: 'details-changes' });
    part.append(el(owner, 'h3', { text: text(lang, 'changeList') }), list);
    section.append(part);
  }
  if (extras.packages.length > 0 || extras.addJudgment) section.append(...packageList(owner, extras, lang));
  if (licenses.length > 0) section.append(licenseList(owner, licenses, lang, handlers.select));
  const onGraph = handlers.graph;
  if (onGraph) {
    const openNeighbors = button(owner, text(lang, 'showNeighbors'), 'action');
    openNeighbors.dataset['role'] = 'show-neighbors';
    openNeighbors.addEventListener('click', () => onGraph.openNeighbors());
    const actions = el(owner, 'div', { className: 'details-actions' });
    actions.append(...nodeControls(owner, lang, 'details', index, nodeActions, onGraph), openNeighbors);
    section.append(actions);
  }
  if (readOnly && mode === 'edit') {
    const note = el(owner, 'p', { text: text(lang, 'read-only'), dataRole: 'read-only' });
    section.append(note);
  }
  const warning = readOnly ? '' : extras.warning(index);
  if (warning !== '') {
    const note = el(owner, 'p', { text: warning, className: 'warn', dataRole: 'reference-warning' });
    section.append(note);
  }
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    if (value === undefined) continue;
    const row = el(owner, 'div', { className: 'property' });
    const label = el(owner, 'label', { text: key });
    const former = spdx2Field(typeName, key);
    if (former !== undefined) {
      const note = el(owner, 'small', { text: text(lang, 'spdx2Field', { field: former }), className: 'property-spdx2', dataRole: 'spdx2-field' });
      note.title = text(lang, 'spdx2FieldHint', { field: former });
      label.append(note);
    }
    row.append(label);
    const href = key === 'software_downloadLocation' && typeof value === 'string' ? webAddress(value) : null;
    const taken = key === 'spdxId' || key === '@id'
      ? (id: string): boolean => extras.taken(id, index)
      : undefined;
    const fieldId = `field-${section.querySelectorAll('.property').length}`;
    const editor = editorFor(owner, key, value, lang, (next) => handlers.set(key, next), taken, extras.candidates(typeName, key, value), propertyVocabulary(typeName, key).length > 0);
    const field = editor.matches('input') ? editor : editor.querySelector('input, textarea');
    if (field) field.id = fieldId;
    label.setAttribute('for', fieldId);
    if (!editable) lockEditor(editor, offersEdit ? handlers.attempt : () => {});
    if (href !== null) {
      const link = webLink(owner, href, typeof value === 'string' ? value : href);
      link.dataset['key'] = key;
      if (editable) editor.append(link);
      row.append(editable ? editor : link);
    } else row.append(editor);
    const copy = iconButton(owner, 'copy', text(lang, 'copyProperty', { key }));
    copy.dataset['role'] = 'copy-property';
    copy.dataset['property'] = key;
    bindCopy(copy, () => (typeof value === 'string' ? value : JSON.stringify(value, null, 2)), text(lang, 'copiedProperty', { key }));
    row.append(copy);
    if (offersEdit && !PROTECTED.has(key)) {
      const remove = iconButton(owner, 'trash', `${text(lang, 'removeProperty')}: ${key}`);
      remove.dataset['key'] = key;
      remove.addEventListener('click', () => handlers.removeKey(key));
      row.append(remove);
    }
    section.append(row);
  }
  if (listed) section.append(listedTextPart(owner, listed, lang));
  const absent = profileFields(typeName).filter((field) => !Object.hasOwn(obj, field.key));
  if (editable && absent.length > 0) section.append(classFieldList(owner, lang, absent, (field) => handlers.set(field.key, emptyValue(field))));
  if (!offersEdit) return;
  section.append(addPropertyForm(owner, lang, (key) => Object.hasOwn(obj, key), (key, value) => handlers.set(key, value)));
  const removeObject = button(owner, text(lang, 'removeObject'), 'action');
  removeObject.dataset['role'] = 'delete-object';
  removeObject.addEventListener('click', () => handlers.removeObject());
  section.append(removeObject);
}

export function focusField(section: HTMLElement, key: string): void {
  const fields = section.querySelectorAll<HTMLElement>('textarea[data-key], input[data-key], a[data-key], [data-role="class-property"]');
  const field = [...fields].find((entry) => entry.dataset['key'] === key);
  if (!field) return;
  field.focus();
  field.scrollIntoView({ block: 'nearest' });
}

function listedTextPart(owner: Document, { license, version, text: content }: ListedText, lang: Lang): HTMLElement {
  const title = text(lang, 'listedText', { license });
  const part = el(owner, 'div', { className: 'listed-text', dataRole: 'listed-text' });
  const source = el(owner, 'p', { text: text(lang, 'listedTextSource', { version }), dataRole: 'listed-text-source' });
  const body = el(owner, 'pre', { text: content });
  body.tabIndex = 0;
  body.setAttribute('role', 'region');
  body.setAttribute('aria-label', title);
  part.append(el(owner, 'h3', { text: title }), source, body);
  return part;
}

function packageList(owner: Document, { packages, addJudgment }: Pick<DetailsExtras, 'packages' | 'addJudgment'>, lang: Lang): HTMLElement[] {
  const list = el(owner, 'ul', { className: 'details-packages', dataRole: 'details-packages' }), made: HTMLElement[] = [el(owner, 'h3', { text: text(lang, 'judgmentPackages') }), list];
  for (const { node, name, said, judge } of packages) {
    const row = el(owner, 'li'), what = el(owner, 'span', { className: 'card-member-name', text: name });
    if (said) {
      const badge = el(owner, 'span', { className: 'impact', text: said.status });
      badge.dataset['impact'] = impactOf(said.status, said.justification);
      what.append(' ', badge);
    }
    row.append(what);
    if (judge) {
      const edit = action(owner, 'details-judge', text(lang, 'judge'), judge, 'link');
      edit.dataset['node'] = String(node);
      edit.setAttribute('aria-label', `${text(lang, 'judge')}: ${name}`);
      row.append(edit);
    }
    list.append(row);
  }
  if (addJudgment) {
    const actions = el(owner, 'div', { className: 'details-actions' });
    actions.append(action(owner, 'details-add-judgment', text(lang, 'addJudgment'), addJudgment));
    made.push(actions);
  }
  return made;
}

function licenseList(owner: Document, notes: readonly LicenseNote[], lang: Lang, onSelect: (index: number) => void): HTMLElement {
  const list = el(owner, 'ul', { className: 'details-licenses', dataRole: 'details-licenses' });
  for (const note of notes) {
    const item = el(owner, 'li');
    item.dataset['type'] = note.type;
    const open = button(owner, `${note.type}: ${note.licenses.map((chip) => chip.label).join(', ')}`, 'chip');
    open.dataset['role'] = 'license-relationship';
    open.dataset['index'] = String(note.relationship);
    open.title = text(lang, 'openLicenseRelationship');
    open.addEventListener('click', () => onSelect(note.relationship));
    item.append(open);
    if (note.comment !== '') {
      const comment = el(owner, 'p', { text: note.comment, className: 'details-license-comment', dataRole: 'license-comment' });
      item.append(comment);
    }
    list.append(item);
  }
  return list;
}

function lockEditor(editor: HTMLElement, onAttempt: () => void): void {
  const fields = editor.matches('input, textarea') ? [editor] : [...editor.querySelectorAll<HTMLElement>('input, textarea')];
  for (const field of fields) {
    field.setAttribute('readonly', '');
    field.setAttribute('aria-readonly', 'true');
    field.addEventListener('beforeinput', (event) => {
      event.preventDefault();
      onAttempt();
    });
    field.addEventListener('keydown', (event: Event) => {
      if (!('key' in event) || typeof event.key !== 'string') return;
      const command = ('ctrlKey' in event && event.ctrlKey === true) || ('metaKey' in event && event.metaKey === true);
      if ((event.key.length === 1 && !command) || event.key === 'Backspace' || event.key === 'Delete') onAttempt();
    });
    if (field.getAttribute('type') === 'checkbox') {
      field.addEventListener('click', (event) => {
        event.preventDefault();
        onAttempt();
      });
    }
  }
}

function editorFor(
  owner: Document,
  key: string,
  value: Json,
  lang: Lang,
  onChange: (value: Json) => void,
  taken: ((id: string) => boolean) | undefined,
  candidates: (() => readonly Candidate[]) | undefined,
  vocabulary: boolean,
): HTMLElement {
  if (typeof value === 'string' && vocabulary && candidates && !value.includes('\n')) {
    const wrap = el(owner, 'div', { className: 'combobox' });
    const input = el(owner, 'input');
    input.type = 'text';
    input.value = value;
    input.dataset['key'] = key;
    let stored = value;
    const commit = (): void => {
      if (input.hasAttribute('readonly') || input.value === stored) return;
      stored = input.value;
      onChange(stored);
    };
    wrap.append(input);
    attachCombobox(input, { lang, candidates }, {
      enter: commit,
      cancel() {
        input.value = stored;
      },
    });
    input.addEventListener('blur', commit);
    return wrap;
  }
  if (typeof value === 'string') {
    const wrap = el(owner, 'div');
    const area = el(owner, 'textarea', { className: 'text-value' });
    area.rows = textRows(value);
    area.value = value;
    area.dataset['key'] = key;
    const error = el(owner, 'p', { className: 'warn' });
    let stored = value;
    const commit = (): void => {
      if (area.value === stored) return;
      if (PROTECTED.has(key) && area.value.trim() === '') {
        error.textContent = text(lang, 'identifierEmpty');
        area.value = value;
        return;
      }
      if (taken?.(area.value)) {
        error.textContent = text(lang, 'identifierTaken');
        area.value = value;
        return;
      }
      error.textContent = '';
      stored = area.value;
      onChange(stored);
    };
    area.addEventListener('change', commit);
    wrap.append(area, error);
    if (candidates) attachCombobox(area, { lang, candidates, multiline: true }, { enter: commit, cancel() {} });
    return wrap;
  }
  if (typeof value === 'number') {
    const wrap = el(owner, 'div');
    const input = el(owner, 'input');
    // A text field, because a number field of Chromium hands the page no text for 1e400.
    input.type = 'text';
    input.value = String(value);
    input.dataset['key'] = key;
    const error = el(owner, 'p', { className: 'warn' });
    input.addEventListener('change', () => {
      const next = parseNumber(input.value, false);
      error.textContent = next.kind === 'notNumber' ? text(lang, 'notNumberNotUpdated') : next.kind === 'inexact' ? text(lang, 'numberNotUpdated', { number: next.number }) : '';
      if (next.kind === 'value') onChange(next.value);
    });
    wrap.append(input, error);
    return wrap;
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
    const parsed = parseExactJson(area.value);
    if (parsed.kind === 'notJson') error.textContent = text(lang, 'jsonNotUpdated');
    else if (parsed.kind === 'inexact') error.textContent = text(lang, 'numberNotUpdated', { number: parsed.number });
    else {
      onChange(parsed.value);
      error.textContent = '';
    }
  });
  wrap.append(area, error);
  return wrap;
}

function textRows(value: string): number {
  let rows = 0;
  for (const part of value.split('\n')) rows += Math.max(1, Math.ceil(part.length / TEXT_COLUMNS));
  return Math.min(TEXT_ROWS_LIMIT, rows);
}

function classFieldList(
  owner: Document,
  lang: Lang,
  fields: readonly ClassProperty[],
  onAdd: (field: ClassProperty) => void,
): HTMLElement {
  const box = el(owner, 'div', { className: 'class-properties', dataRole: 'class-properties' });
  box.append(el(owner, 'p', { text: text(lang, 'classProperties') }));
  for (const field of fields) {
    const add = button(owner, `+ ${field.key}`);
    add.dataset['role'] = 'class-property';
    add.dataset['key'] = field.key;
    add.title = fieldHint(field);
    add.addEventListener('click', () => onAdd(field));
    box.append(add);
  }
  return box;
}

function fieldHint(field: ClassProperty): string {
  const kind = field.of ?? (field.values ? field.values.join(' | ') : field.kind);
  return `${field.owner}: ${kind}${field.many ? '[]' : ''}${field.required ? ' *' : ''}`;
}

function addPropertyForm(
  owner: Document,
  lang: Lang,
  exists: (key: string) => boolean,
  onAdd: (key: string, value: Json) => void,
): HTMLElement {
  const form = el(owner, 'form', { className: 'add-property' });
  const name = el(owner, 'input');
  name.placeholder = text(lang, 'propertyName');
  name.setAttribute('aria-label', text(lang, 'propertyName'));
  const value = el(owner, 'textarea', { className: 'text-value' });
  value.rows = 1;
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
    if (exists(key)) {
      error.textContent = text(lang, 'propertyExists');
      return;
    }
    if (asJson.checked) {
      const parsed = parseExactJson(value.value);
      if (parsed.kind === 'notJson') error.textContent = text(lang, 'jsonNotAdded');
      else if (parsed.kind === 'inexact') error.textContent = text(lang, 'numberNotAdded', { number: parsed.number });
      else onAdd(key, parsed.value);
      return;
    }
    onAdd(key, value.value);
  });
  form.append(name, value, jsonLabel, add, error);
  return form;
}
