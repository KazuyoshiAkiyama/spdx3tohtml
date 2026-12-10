import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';

// The file that the person chose in the save picker.
export interface SaveTarget {
  name: string;
  write(content: string): Promise<void>;
}

// What Save as needs of the browser. A test passes its own.
export interface SaveHost {
  // Opens the save picker with a proposed name. It resolves to null when the
  // person cancels. It is absent where the browser has no File System Access
  // API, and Save as then downloads the file.
  pick?: (suggestedName: string) => Promise<SaveTarget | null>;
  location: { protocol: string; pathname: string; reload(): void };
  // Opens a URL in a new tab.
  open(url: string): void;
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

// The picker of the File System Access API, read at the edge of the page:
// the handle and its stream are checked before they are used.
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

// What the dialog asks after a save. `same` is a save over the file that the
// page was opened from: the page should then work from the saved file.
export type SavedKind = 'other' | 'same';

export interface SavedDialog {
  dialog: HTMLDialogElement;
  // Asks whether to open the saved file. `open` runs when the person agrees.
  ask(kind: SavedKind, name: string, open: () => void): void;
  apply(): void;
}

// The dialog after Save as. After a save under another name it offers to
// open the saved file and presses for neither answer. After a save over the
// open file, opening it again is the marked and focused answer.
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
