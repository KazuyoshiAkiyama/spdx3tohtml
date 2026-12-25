import type { SpdxDocument } from '../model/document.ts';
import { copyFragment, pasteFragment, type Copied } from '../model/fragment.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';
import type { Clip } from '../model/tsv.ts';
import type { PopupContent } from './screen.ts';

export type ClipboardApi = Pick<Clipboard, 'writeText' | 'readText'> & Partial<Pick<Clipboard, 'write'>>;

// iOS copies only from a selection range of a readonly field, and only inside a user gesture.
function copyByField(owner: Document, value: string): boolean {
  const field = owner.createElement('textarea');
  field.value = value;
  field.readOnly = true;
  field.setAttribute('aria-hidden', 'true');
  field.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;font-size:16px';
  owner.body.append(field);
  const held = owner.activeElement instanceof HTMLElement ? owner.activeElement : null;
  field.focus({ preventScroll: true });
  field.select();
  field.setSelectionRange(0, value.length);
  let done = false;
  try {
    done = owner.execCommand('copy');
  } catch {
    done = false;
  }
  field.remove();
  held?.focus({ preventScroll: true });
  return done;
}

async function copyText(owner: Document, value: string, board: ClipboardApi | undefined): Promise<boolean> {
  if (board && typeof board.writeText === 'function') {
    try {
      await board.writeText(value);
      return true;
    } catch {
    }
  }
  return copyByField(owner, value);
}

export async function copyClip(owner: Document, clip: Clip, board: ClipboardApi | undefined): Promise<boolean> {
  const Item = owner.defaultView?.ClipboardItem;
  if (clip.html !== undefined && Item && typeof board?.write === 'function') {
    try {
      await board.write([new Item({ 'text/plain': new Blob([clip.text], { type: 'text/plain' }), 'text/html': new Blob([clip.html], { type: 'text/html' }) })]);
      return true;
    } catch {
    }
  }
  return copyText(owner, clip.text, board);
}

interface PasteDialog {
  dialog: HTMLDialogElement;
  apply(): void;
  read(): Promise<string | null>;
}

function buildPasteDialog(owner: Document, lang: () => Lang, boardOf: () => ClipboardApi | undefined): PasteDialog {
  const dialog = owner.createElement('dialog');
  dialog.dataset['role'] = 'paste-dialog';
  const heading = owner.createElement('h2');
  const hint = owner.createElement('p');
  const field = owner.createElement('textarea');
  field.dataset['role'] = 'paste-field';
  field.rows = 5;
  field.spellcheck = false;
  const menu = owner.createElement('menu');
  const cancel = owner.createElement('button');
  cancel.type = 'button';
  cancel.dataset['role'] = 'paste-cancel';
  cancel.className = 'action';
  const ok = owner.createElement('button');
  ok.type = 'button';
  ok.dataset['role'] = 'paste-ok';
  ok.className = 'primary';
  menu.append(cancel, ok);
  dialog.append(heading, hint, field, menu);
  let settle: ((value: string | null) => void) | null = null;
  const finish = (value: string | null): void => {
    const done = settle;
    settle = null;
    if (dialog.open) dialog.close();
    done?.(value);
  };
  const apply = (): void => {
    const current = lang();
    heading.textContent = text(current, 'pasteTitle');
    hint.textContent = text(current, 'pasteHint');
    field.setAttribute('aria-label', text(current, 'pasteField'));
    cancel.textContent = text(current, 'cancel');
    ok.textContent = text(current, 'pasteOk');
  };
  field.addEventListener('paste', (event) => {
    const pasted = event.clipboardData?.getData('text/plain');
    if (!pasted) return;
    event.preventDefault();
    finish(pasted);
  });
  ok.addEventListener('click', () => finish(field.value === '' ? null : field.value));
  cancel.addEventListener('click', () => finish(null));
  dialog.addEventListener('close', () => finish(null));
  apply();
  return {
    dialog,
    apply,
    async read() {
      const board = boardOf();
      if (board && typeof board.readText === 'function') {
        try {
          const got = await board.readText();
          if (got !== '') return got;
        } catch {
        }
      }
      settle?.(null);
      field.value = '';
      return new Promise<string | null>((resolve) => {
        settle = resolve;
        if (!dialog.open) dialog.showModal();
        field.focus();
      });
    },
  };
}

const STATUS_DELAY = 6000;

interface ClipStatus {
  element: HTMLElement;
  notify(message: string): void;
}

export function buildClipStatus(owner: Document): ClipStatus {
  const element = owner.createElement('p');
  element.className = 'clip-status';
  element.dataset['role'] = 'clip-status';
  element.setAttribute('role', 'status');
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    element,
    notify(message) {
      element.textContent = message;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        element.textContent = '';
      }, STATUS_DELAY);
    },
  };
}

export function copyCommands(owner: Document, clip: ClipStatus, board: () => ClipboardApi | undefined, lang: () => Lang): Pick<ClipCommands, 'copy' | 'copyClip'> {
  const report = (done: string) => (ok: boolean): boolean => {
    clip.notify(ok ? done : text(lang(), 'copyFailed'));
    return ok;
  };
  return {
    copy: (value, done) => copyText(owner, value, board()).then(report(done)),
    copyClip: (block, done) => copyClip(owner, block, board()).then(report(done)),
  };
}

interface ClipContext {
  owner: Document;
  state: { readonly doc: SpdxDocument; readonly lang: Lang; readonly selected: number | null; readonly picked: readonly number[] };
  clip: ClipStatus;
  board(): ClipboardApi | undefined;
  allowEdit(): boolean;
  edited(next: SpdxDocument): void;
  adopt(picked: number[], popup: PopupContent): void;
  render(): void;
}

interface ClipCommands {
  dialog: PasteDialog;
  copy(value: string, done: string): Promise<boolean>;
  copyClip(block: Clip, done: string): Promise<boolean>;
  copySelection(): Promise<void>;
  copyTo(data: DataTransfer): boolean;
  pasteSelection(): Promise<void>;
  applyPaste(pasted: string): void;
  read(): Promise<string | null>;
}

export function clipCommands({ owner, state, clip, board, allowEdit, edited, adopt, render }: ClipContext): ClipCommands {
  const dialog = buildPasteDialog(owner, () => state.lang, board);
  const copies = copyCommands(owner, clip, board, () => state.lang);

  function copiedSelection(): Copied {
    return copyFragment(state.doc, state.picked.length > 0 ? state.picked : state.selected === null ? [] : [state.selected]);
  }

  function copiedText(copied: Copied): string {
    return text(state.lang, 'clipCopied', { elements: copied.elements, relationships: copied.relationships })
      + (copied.skipped > 0 ? text(state.lang, 'clipLeftOut', { count: copied.skipped }) : '');
  }

  async function copySelection(): Promise<void> {
    const copied = copiedSelection();
    if (copied.text === '') clip.notify(text(state.lang, 'clipNothing'));
    else await copies.copy(copied.text, copiedText(copied));
  }

  async function pasteSelection(): Promise<void> {
    if (!allowEdit()) {
      render();
      return;
    }
    const pasted = await dialog.read();
    if (pasted) applyPaste(pasted);
  }

  function applyPaste(pasted: string): void {
    if (!allowEdit()) {
      render();
      return;
    }
    const result = pasteFragment(state.doc, pasted);
    if ('refused' in result) {
      clip.notify(result.refused === 'number' ? text(state.lang, 'clipRefusedNumber', { number: result.number }) : text(state.lang, result.refused === 'format' ? 'clipRefusedFormat' : result.refused === 'empty' ? 'clipRefusedEmpty' : 'clipRefusedReadonly'));
      return;
    }
    edited(result.document);
    adopt(result.added, result.added.length === 0 ? 'none' : 'element');
    render();
    clip.notify(text(state.lang, 'clipPasted', { elements: result.elements, relationships: result.relationships })
      + (result.dropped > 0 ? text(state.lang, 'clipDropped', { count: result.dropped }) : '')
      + (result.skipped > 0 ? text(state.lang, 'clipSkipped', { count: result.skipped }) : ''));
  }

  return {
    dialog,
    ...copies,
    copySelection,
    copyTo(data) {
      const copied = copiedSelection();
      if (copied.text === '') return false;
      data.setData('text/plain', copied.text);
      clip.notify(copiedText(copied));
      return true;
    },
    pasteSelection,
    applyPaste,
    read: dialog.read,
  };
}
