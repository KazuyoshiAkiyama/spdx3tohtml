import type { Lang } from '../html/page.ts';

export function push(owner: Document, role: string, kind: 'action' | 'primary' | null = 'action'): HTMLButtonElement {
  const button = owner.createElement('button');
  button.type = 'button';
  if (kind !== null) button.className = kind;
  button.dataset['role'] = role;
  return button;
}

interface Wording {
  title: string;
  message: string;
  no: string;
  yes: string;
  primary: boolean;
}

export interface Question {
  kind?: string;
  words(lang: Lang): Wording;
  focusYes?: boolean;
  yes(): void;
}

export interface QuestionDialog {
  dialog: HTMLDialogElement;
  ask(question: Question): void;
  apply(): void;
}

export function buildQuestionDialog(owner: Document, lang: () => Lang, roles: { dialog: string; text: string; no: string; yes: string }, yesKind: 'primary' | null, idle: Question): QuestionDialog {
  const dialog = owner.createElement('dialog');
  dialog.dataset['role'] = roles.dialog;
  const heading = owner.createElement('h2');
  const body = owner.createElement('p');
  body.dataset['role'] = roles.text;
  const menu = owner.createElement('menu');
  const no = push(owner, roles.no);
  const yes = push(owner, roles.yes, yesKind);
  menu.append(no, yes);
  dialog.append(heading, body, menu);
  let asked = idle;
  const apply = (): void => {
    const words = asked.words(lang());
    if (asked.kind !== undefined) dialog.dataset['kind'] = asked.kind;
    heading.textContent = words.title;
    body.textContent = words.message;
    no.textContent = words.no;
    yes.textContent = words.yes;
    yes.className = words.primary ? 'primary' : 'action';
  };
  no.addEventListener('click', () => dialog.close());
  yes.addEventListener('click', () => {
    dialog.close();
    asked.yes();
  });
  return {
    dialog,
    ask(question) {
      asked = question;
      apply();
      if (!dialog.open) dialog.showModal();
      if (question.focusYes) yes.focus();
    },
    apply,
  };
}
