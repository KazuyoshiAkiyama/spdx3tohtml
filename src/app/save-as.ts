import { indentedPieces, type SpdxDocument } from '../model/document.ts';
import { htmlStem, locationFileName, saveStem } from '../model/save-name.ts';
import { sameDocument, stampEdited, TOOL_NAME, type Renames, type Stamp } from '../model/stamp.ts';
import { TOOL_VERSION } from '../model/version.ts';
import { savedPage, type Lang, type PageInput } from '../html/page.ts';
import { text } from './i18n.ts';
import { blobInBatches, download } from './download.ts';

interface SaveTarget {
  name: string;
  write(content: Blob): Promise<void>;
}

export interface SaveHost {
  pick?: (suggestedName: string) => Promise<SaveTarget | null>;
  location: { protocol: string; pathname: string; reload(): void };
  open(url: string): void;
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function nativePicker(view: Window): SaveHost['pick'] {
  if (!('showSaveFilePicker' in view) || typeof view.showSaveFilePicker !== 'function') return undefined;
  const show = view.showSaveFilePicker;
  return async (suggestedName) => {
    let handle: unknown;
    try {
      handle = await Reflect.apply(show, view, [{ suggestedName, types: [{ description: 'HTML', accept: { 'text/html': ['.html'] } }] }]);
    } catch (error) {
      // The person closed the picker.
      if (isObject(error) && 'name' in error && error.name === 'AbortError') return null;
      throw error;
    }
    if (!isObject(handle) || !('name' in handle) || typeof handle.name !== 'string' || !('createWritable' in handle) || typeof handle.createWritable !== 'function') {
      throw new TypeError('The save picker gave no file handle');
    }
    const name = handle.name;
    const create = handle.createWritable;
    return {
      name,
      async write(content) {
        const stream: unknown = await Reflect.apply(create, handle, []);
        if (!isObject(stream) || !('write' in stream) || typeof stream.write !== 'function' || !('close' in stream) || typeof stream.close !== 'function') {
          throw new TypeError('The file handle gave no writable stream');
        }
        await Reflect.apply(stream.write, stream, [content]);
        await Reflect.apply(stream.close, stream, []);
      },
    };
  };
}

export function browserHost(view: Window): SaveHost {
  const pick = nativePicker(view);
  return {
    ...(pick ? { pick } : {}),
    location: view.location,
    open: (url) => {
      view.open(url, '_blank', 'noopener');
    },
  };
}

type SavedKind = 'other' | 'same';

export interface SavedDialog {
  dialog: HTMLDialogElement;
  ask(kind: SavedKind, name: string, open: () => void): void;
  apply(): void;
}

export function buildSavedDialog(owner: Document, lang: () => Lang): SavedDialog {
  const dialog = owner.createElement('dialog');
  dialog.dataset['role'] = 'saved-dialog';
  const heading = owner.createElement('h2');
  const body = owner.createElement('p');
  body.dataset['role'] = 'saved-text';
  const menu = owner.createElement('menu');
  const decline = owner.createElement('button');
  decline.type = 'button';
  decline.className = 'action';
  decline.dataset['role'] = 'saved-decline';
  const accept = owner.createElement('button');
  accept.type = 'button';
  accept.dataset['role'] = 'saved-open';
  menu.append(decline, accept);
  dialog.append(heading, body, menu);
  let asked: { kind: SavedKind; name: string; open: () => void } | null = null;
  const apply = (): void => {
    const kind = asked?.kind ?? 'other';
    const same = kind === 'same';
    dialog.dataset['kind'] = kind;
    heading.textContent = text(lang(), 'savedTitle');
    body.textContent = text(lang(), same ? 'savedSameText' : 'savedOtherText', { name: asked?.name ?? '' });
    decline.textContent = text(lang(), same ? 'savedKeepPage' : 'savedDoNotOpen');
    accept.textContent = text(lang(), same ? 'savedReopen' : 'savedOpen');
    accept.className = same ? 'primary' : 'action';
  };
  decline.addEventListener('click', () => dialog.close());
  accept.addEventListener('click', () => {
    const open = asked?.open;
    dialog.close();
    open?.();
  });
  return {
    dialog,
    ask(kind, name, open) {
      asked = { kind, name, open };
      apply();
      if (!dialog.open) dialog.showModal();
      if (kind === 'same') accept.focus();
    },
    apply,
  };
}

interface SavingHost {
  owner: Document;
  original: SpdxDocument;
  parts: Omit<PageInput, 'lang'>;
  now: () => Date;
  save: SaveHost;
  state: { readonly doc: SpdxDocument; readonly renames: Renames; readonly lang: Lang };
  validated(): boolean;
  render(): void;
}

interface Saving {
  dialog: SavedDialog;
  unsaved(): boolean;
  notice(): string;
  forget(): void;
  saveAs(): Promise<void>;
  saveJson(): void;
  saveHtml(): void;
}

export function createSaving({ owner, original, parts: pageParts, now, save: host, state, validated, render }: SavingHost): Saving {
  const dialog = buildSavedDialog(owner, () => state.lang);
  let savedDocument = state.doc;
  let stamped: Omit<Stamp, 'document'> | null = null;
  let savedUnvalidated = false;

  function written(): { saved: SpdxDocument; stamp: Stamp | null } {
    const stamp = stampEdited(original, state.doc, { now: now(), version: TOOL_VERSION, renames: state.renames });
    return { saved: stamp?.document ?? state.doc, stamp };
  }

  function pageBlob(saved: SpdxDocument): Promise<Blob> {
    const page = savedPage({ ...pageParts, lang: state.lang }, saved);
    return page.then((parts) => blobInBatches(parts, 'text/html'));
  }

  function noteSaved(saved: SpdxDocument, stamp: Stamp | null): void {
    savedDocument = saved;
    savedUnvalidated = !validated();
    stamped = stamp ? { newInfo: stamp.newInfo, documentId: stamp.documentId, verified: stamp.verified, references: stamp.references } : null;
    render();
  }

  async function saveAs(): Promise<void> {
    const held = state.doc;
    const { saved: edited, stamp } = written();
    // The picker opens before the compression ends, while the click still counts as a user activation.
    const page = pageBlob(edited);
    const current = locationFileName(host.location.pathname);
    const name = `${saveStem(htmlStem(current) ?? fileStem(pageParts.title), !sameDocument(original, held))}.html`;
    let saved = name;
    let picked = false;
    if (host.pick) {
      try {
        const target = await host.pick(name);
        if (!target) return;
        await target.write(await page);
        saved = target.name;
        picked = true;
      } catch {
        download(owner, name, await page);
      }
    } else download(owner, name, await page);
    const html = await page;
    noteSaved(held, stamp);
    const same = picked && saved === current;
    dialog.ask(same ? 'same' : 'other', saved, () => {
      if (same && host.location.protocol === 'file:') host.location.reload();
      else host.open(URL.createObjectURL(html));
    });
  }

  return {
    dialog,
    unsaved: () => state.doc !== savedDocument,
    notice() {
      const parts: string[] = [];
      if (stamped) {
        if (stamped.newInfo === 'none') parts.push(text(state.lang, 'savedUnstamped'));
        else {
          parts.push(text(state.lang, 'savedStamped', { tool: TOOL_NAME }));
          if (stamped.newInfo === 'created') parts.push(text(state.lang, 'savedNoDocument'));
          else if (stamped.documentId === null) parts.push(text(state.lang, 'savedNoIdentifier'));
          else parts.push(text(state.lang, 'savedIdentifier', { id: stamped.documentId }));
        }
        if (stamped.references > 0) parts.push(text(state.lang, 'savedMoved', { count: stamped.references }));
        if (stamped.verified) parts.push(text(state.lang, 'savedVerification'));
      }
      if (savedUnvalidated && !validated()) parts.push(text(state.lang, 'savedUnvalidated'));
      return parts.join(' ');
    },
    forget() {
      stamped = null;
      savedUnvalidated = false;
    },
    saveAs,
    saveJson() {
      const { saved, stamp } = written();
      download(owner, `${fileStem(pageParts.title)}.json`, blobInBatches(indentedPieces(saved), 'application/ld+json'));
      noteSaved(state.doc, stamp);
    },
    saveHtml() {
      const held = state.doc;
      const { saved, stamp } = written();
      const name = `${fileStem(pageParts.title)}.html`;
      void pageBlob(saved).then((page) => {
        download(owner, name, page);
        noteSaved(held, stamp);
      });
    },
  };
}

function fileStem(title: string): string {
  const cleaned = title.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return cleaned === '' ? 'spdx3tohtml' : cleaned;
}
