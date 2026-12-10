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
