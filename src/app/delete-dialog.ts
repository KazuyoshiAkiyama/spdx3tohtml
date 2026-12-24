import { deleteImpact, type DeleteImpact, type RootCandidate } from '../model/edit.ts';
import type { SpdxDocument } from '../model/document.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';

interface NamingObject {
  type: string;
  name: string;
  keys: readonly string[];
}

interface CascadeQuestion {
  name: string;
  referrers: readonly NamingObject[];
  consequence(lang: Lang): string;
  total: number;
  answer(withReferrers: boolean): void;
}

export interface CascadeDialog {
  dialog: HTMLDialogElement;
  ask(question: CascadeQuestion): void;
  apply(): void;
}

const CASCADE_LIST_LIMIT = 20;

function push(owner: Document, role: string, kind: 'action' | 'primary' = 'action'): HTMLButtonElement {
  const button = owner.createElement('button');
  button.type = 'button';
  button.className = kind;
  button.dataset['role'] = role;
  return button;
}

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

interface ConfirmQuestion {
  title(lang: Lang): string;
  message(lang: Lang): string;
  yes(): void;
}

export interface ConfirmDialog {
  dialog: HTMLDialogElement;
  ask(question: ConfirmQuestion): void;
  apply(): void;
}

export function buildConfirmDialog(owner: Document, lang: () => Lang): ConfirmDialog {
  const dialog = owner.createElement('dialog');
  dialog.dataset['role'] = 'confirm-dialog';
  const heading = owner.createElement('h2');
  const body = owner.createElement('p');
  body.dataset['role'] = 'confirm-text';
  const menu = owner.createElement('menu');
  const cancel = push(owner, 'confirm-cancel');
  const yes = push(owner, 'confirm-yes', 'primary');
  menu.append(cancel, yes);
  dialog.append(heading, body, menu);
  let asked: ConfirmQuestion | null = null;
  const apply = (): void => {
    const current = lang();
    cancel.textContent = text(current, 'cancel');
    yes.textContent = text(current, 'deleteConfirm');
    if (!asked) return;
    heading.textContent = asked.title(current);
    body.textContent = asked.message(current);
  };
  cancel.addEventListener('click', () => dialog.close());
  // The answer may ask the next question in this dialog before the close event of this one arrives, so the close event clears nothing.
  yes.addEventListener('click', () => {
    const question = asked;
    asked = null;
    dialog.close();
    question?.yes();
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

interface RootQuestion {
  name: string;
  candidates: readonly RootCandidate[];
  answer(ids: readonly string[]): void;
  done(): void;
}

export interface RootDialog {
  dialog: HTMLDialogElement;
  ask(question: RootQuestion): void;
  apply(): void;
}

export const ROOT_LIST_LIMIT = 300;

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

export function confirmText(name: string, impact: DeleteImpact, lang: Lang): string {
  const parts = [text(lang, 'deleteCascade', { name, removed: impact.removed, changed: impact.changed })];
  if (impact.listed > 0) parts.push(text(lang, 'listsTrim', { listed: impact.listed }));
  if (impact.properties > 0) parts.push(text(lang, 'propertiesRemain', { properties: impact.properties }));
  return parts.join(' ');
}

export function consequenceText(impact: DeleteImpact, lang: Lang): string {
  const parts: string[] = [];
  if (impact.removed + impact.changed > 0) parts.push(text(lang, 'deleteConsequence', { removed: impact.removed, changed: impact.changed }));
  if (impact.listed > 0) parts.push(text(lang, 'listsTrim', { listed: impact.listed }));
  return parts.join(' ');
}

export function referenceWarning(doc: SpdxDocument, index: number, lang: Lang): string {
  const impact = deleteImpact(doc, index);
  const parts = [consequenceText(impact, lang)];
  if (impact.properties > 0) parts.push(text(lang, 'propertiesAsk', { properties: impact.properties }));
  return parts.filter((part) => part !== '').join(' ');
}
