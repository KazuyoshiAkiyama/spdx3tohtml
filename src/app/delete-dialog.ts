import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';

// An object that names the object to delete, as the dialog shows it.
export interface NamingObject {
  type: string;
  // The name of the object, or its identifier where it has no name.
  name: string;
  // The properties that name the object to delete, or one that goes with it.
  keys: readonly string[];
}

export interface CascadeQuestion {
  name: string;
  referrers: readonly NamingObject[];
  // What the delete does to relationships and to member lists, in words.
  consequence(lang: Lang): string;
  // How many objects the delete removes when the naming objects go too.
  total: number;
  // Runs with the choice. It does not run when the dialog is closed.
  answer(withReferrers: boolean): void;
}

export interface CascadeDialog {
  dialog: HTMLDialogElement;
  ask(question: CascadeQuestion): void;
  apply(): void;
}

// The most naming objects that the dialog lists. A last line counts the rest.
export const CASCADE_LIST_LIMIT = 20;

function push(owner: Document, role: string, kind: 'action' | 'primary' = 'action'): HTMLButtonElement {
  const button = owner.createElement('button');
  button.type = 'button';
  button.className = kind;
  button.dataset['role'] = role;
  return button;
}

// The dialog of a delete that would leave other objects with a reference to
// nothing. It lists those objects and offers to delete them too, or to
// delete the one object and leave the references. Closing it deletes nothing.
export function buildCascadeDialog(owner: Document, lang: () => Lang): CascadeDialog {
  const dialog = owner.createElement('dialog');
  dialog.dataset['role'] = 'cascade-dialog';
  const heading = owner.createElement('h2');
  const body = owner.createElement('p');
  body.dataset['role'] = 'cascade-text';
  const list = owner.createElement('ul');
  list.className = 'dialog-list';
  list.dataset['role'] = 'cascade-list';
  const total = owner.createElement('p');
  total.dataset['role'] = 'cascade-total';
  const menu = owner.createElement('menu');
  const cancel = push(owner, 'cascade-cancel');
  const keep = push(owner, 'cascade-keep');
  const all = push(owner, 'cascade-all');
  menu.append(cancel, keep, all);
  dialog.append(heading, body, list, total, menu);
  let asked: CascadeQuestion | null = null;
  const apply = (): void => {
    const current = lang();
    cancel.textContent = text(current, 'cancel');
    keep.textContent = text(current, 'cascadeKeep');
    all.textContent = text(current, 'cascadeAll');
    if (!asked) return;
    heading.textContent = text(current, 'cascadeTitle', { name: asked.name });
    const lines = [text(current, 'cascadeAsk', { name: asked.name, count: asked.referrers.length }), asked.consequence(current)];
    body.textContent = lines.filter((line) => line !== '').join(' ');
    list.replaceChildren();
    for (const referrer of asked.referrers.slice(0, CASCADE_LIST_LIMIT)) {
      const item = owner.createElement('li');
      const type = owner.createElement('span');
      type.className = 'dialog-list-type';
      type.textContent = referrer.type;
      const keys = owner.createElement('code');
      keys.textContent = referrer.keys.join(', ');
      item.append(type, ` ${referrer.name} `, keys);
      list.append(item);
    }
    const more = asked.referrers.length - CASCADE_LIST_LIMIT;
    if (more > 0) {
      const item = owner.createElement('li');
      item.dataset['role'] = 'cascade-more';
      item.textContent = text(current, 'cascadeMore', { more });
      list.append(item);
    }
    total.textContent = text(current, 'cascadeTotal', { total: asked.total });
  };
  const answer = (withReferrers: boolean): void => {
    const question = asked;
    asked = null;
    dialog.close();
    question?.answer(withReferrers);
  };
  cancel.addEventListener('click', () => dialog.close());
  keep.addEventListener('click', () => answer(false));
  all.addEventListener('click', () => answer(true));
  dialog.addEventListener('close', () => {
    asked = null;
  });
  return {
    dialog,
    ask(question) {
      asked = question;
      apply();
      if (!dialog.open) dialog.showModal();
    },
    apply,
  };
}

// A member of a collection that can be its root, as the dialog shows it.
export interface RootCandidate {
  id: string;
  // The type of the member, or nothing where the document does not hold it.
  type: string;
  // The name of the member, or its identifier where it has no name.
  name: string;
}

export interface RootQuestion {
  // The name of the collection that is left without a root.
  name: string;
  candidates: readonly RootCandidate[];
  // Runs with the chosen members. It does not run when the dialog is closed.
  answer(ids: readonly string[]): void;
  // Runs once the dialog is closed, with or without an answer.
  done(): void;
}

export interface RootDialog {
  dialog: HTMLDialogElement;
  ask(question: RootQuestion): void;
  apply(): void;
}

// The most members that the list of the dialog holds, besides the chosen
// ones. The search input narrows a longer list.
export const ROOT_LIST_LIMIT = 300;

// The dialog of a collection whose `rootElement` a delete emptied while its
// `element` still lists members. The person chooses the new roots among the
// members. Closing it leaves `rootElement` empty, and the check reports it.
export function buildRootDialog(owner: Document, lang: () => Lang): RootDialog {
  const dialog = owner.createElement('dialog');
  dialog.dataset['role'] = 'root-dialog';
  const heading = owner.createElement('h2');
  const body = owner.createElement('p');
  body.dataset['role'] = 'root-text';
  const search = owner.createElement('input');
  search.type = 'search';
  search.dataset['role'] = 'root-search';
  const list = owner.createElement('select');
  list.multiple = true;
  list.size = 8;
  list.dataset['role'] = 'root-list';
  const menu = owner.createElement('menu');
  const later = push(owner, 'root-later');
  const set = push(owner, 'root-set', 'primary');
  menu.append(later, set);
  dialog.append(heading, body, search, list, menu);
  let asked: RootQuestion | null = null;
  const chosen = (): string[] => [...list.options].filter((option) => option.selected && !option.disabled).map((option) => option.value);
  const fill = (): void => {
    const kept = new Set(chosen());
    const needle = search.value.trim().toLowerCase();
    list.replaceChildren();
    let listed = 0;
    let hidden = 0;
    for (const candidate of asked?.candidates ?? []) {
      const selected = kept.has(candidate.id);
      if (!selected) {
        if (needle !== '' && !`${candidate.name}\n${candidate.id}\n${candidate.type}`.toLowerCase().includes(needle)) continue;
        if (listed >= ROOT_LIST_LIMIT) {
          hidden += 1;
          continue;
        }
        listed += 1;
      }
      const option = owner.createElement('option');
      option.value = candidate.id;
      option.title = candidate.id;
      option.textContent = candidate.type === '' ? candidate.name : `${candidate.type} ${candidate.name}`;
      list.append(option);
      if (selected) option.selected = true;
    }
    if (hidden > 0) {
      const more = owner.createElement('option');
      more.value = '';
      more.disabled = true;
      more.dataset['role'] = 'root-more';
      more.textContent = text(lang(), 'cascadeMore', { more: hidden });
      list.append(more);
    }
    set.disabled = kept.size === 0;
  };
  const apply = (): void => {
    const current = lang();
    later.textContent = text(current, 'rootLater');
    set.textContent = text(current, 'rootSet');
    search.placeholder = text(current, 'rootSearch');
    search.setAttribute('aria-label', text(current, 'rootSearch'));
    list.setAttribute('aria-label', text(current, 'rootTitle'));
    if (!asked) return;
    heading.textContent = text(current, 'rootTitle');
    body.textContent = text(current, 'rootAsk', { name: asked.name, count: asked.candidates.length });
    fill();
  };
  search.addEventListener('input', fill);
  list.addEventListener('change', () => {
    set.disabled = chosen().length === 0;
  });
  later.addEventListener('click', () => dialog.close());
  set.addEventListener('click', () => {
    const ids = chosen();
    if (ids.length === 0) return;
    asked?.answer(ids);
    dialog.close();
  });
  // The next collection is asked about from here, so the dialog is closed
  // by then, whether the browser sends the event at once or later.
  dialog.addEventListener('close', () => {
    const question = asked;
    asked = null;
    question?.done();
  });
  return {
    dialog,
    ask(question) {
      asked = question;
      search.value = '';
      list.replaceChildren();
      apply();
      if (!dialog.open) dialog.showModal();
    },
    apply,
  };
}
