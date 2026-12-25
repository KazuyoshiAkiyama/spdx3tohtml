import { indentedPieces, type SpdxDocument } from '../model/document.ts';
import { htmlStem, locationFileName, editedStem } from '../model/export-name.ts';
import { sameDocument, withNewCreationInfo, TOOL_NAME, type Renames, type EditedExport } from '../model/edited-export.ts';
import { TOOL_VERSION } from '../model/version.ts';
import { exportedPage, type Lang, type PageInput } from '../html/page.ts';
import { text } from './i18n.ts';
import { blobInBatches, download } from './download.ts';
import { buildQuestionDialog, type Question, type QuestionDialog } from './question-dialog.ts';

interface ExportTarget {
  name: string;
  write(content: Blob): Promise<void>;
}

export interface ExportHost {
  pick?: (suggestedName: string) => Promise<ExportTarget | null>;
  framed: boolean;
  location: { protocol: string; pathname: string; reload(): void };
  open(url: string): void;
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function nativePicker(view: Window): ExportHost['pick'] {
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

export function browserHost(view: Window): ExportHost {
  const pick = nativePicker(view);
  return {
    ...(pick ? { pick } : {}),
    framed: view.top !== view,
    location: view.location,
    open: (url) => {
      view.open(url, '_blank', 'noopener');
    },
  };
}

function exportedQuestion(kind: 'other' | 'same', name: string, open: () => void): Question {
  const same = kind === 'same';
  return {
    kind,
    words: (lang) => ({
      title: text(lang, 'exportedTitle'),
      message: text(lang, same ? 'exportedSameText' : 'exportedOtherText', { name }),
      no: text(lang, same ? 'exportedKeepPage' : 'exportedDoNotOpen'),
      yes: text(lang, same ? 'exportedReopen' : 'exportedOpen'),
      primary: same,
    }),
    focusYes: same,
    yes: open,
  };
}

interface ExportContext {
  owner: Document;
  original: SpdxDocument;
  pageParts: Omit<PageInput, 'lang'>;
  now: () => Date;
  host: ExportHost;
  state: { readonly doc: SpdxDocument; readonly renames: Renames; readonly lang: Lang };
  validated(): boolean;
  render(): void;
}

export interface ExportNotice {
  text: string;
  unconfirmed: boolean;
}

interface ExportCommands {
  dialog: QuestionDialog;
  notExported(): boolean;
  notice(): ExportNotice;
  received(): void;
  dismiss(): void;
  forget(): void;
  exportAs(): Promise<void>;
  exportJson(): void;
  exportHtml(): void;
}

export function exportCommands({ owner, original, pageParts, now, host, state, validated, render }: ExportContext): ExportCommands {
  const dialog = buildQuestionDialog(owner, () => state.lang, { dialog: 'exported-dialog', text: 'exported-text', no: 'exported-decline', yes: 'exported-open' }, exportedQuestion('other', '', () => {}));
  let exportedDocument = state.doc;
  let lastExport: Omit<EditedExport, 'document'> | null = null;
  let exportedUnvalidated = false;
  let unconfirmed: string | null = null;
  let noticeDocument = state.doc;

  function written(): { exported: SpdxDocument; editedExport: EditedExport | null } {
    const editedExport = withNewCreationInfo(original, state.doc, { now: now(), version: TOOL_VERSION, renames: state.renames });
    return { exported: editedExport?.document ?? state.doc, editedExport };
  }

  function pageBlob(exported: SpdxDocument): Promise<Blob> {
    const page = exportedPage({ ...pageParts, lang: state.lang }, exported);
    return page.then((parts) => blobInBatches(parts, 'text/html'));
  }

  function forget(): void {
    lastExport = null;
    exportedUnvalidated = false;
    unconfirmed = null;
  }

  function noteExported(exported: SpdxDocument, editedExport: Omit<EditedExport, 'document'> | null, unsure: string | null = null): void {
    if (unsure === null) exportedDocument = exported;
    noticeDocument = exported;
    unconfirmed = unsure;
    exportedUnvalidated = !validated();
    lastExport = editedExport ? { newInfo: editedExport.newInfo, documentId: editedExport.documentId, verified: editedExport.verified, references: editedExport.references } : null;
    render();
  }

  // A frame cannot see whether its embedding page blocked the download, so there an edited document stays not exported.
  function delivered(name: string, content: Blob, held: SpdxDocument, editedExport: EditedExport | null): boolean {
    download(owner, name, content);
    const counted = !host.framed || held === exportedDocument;
    noteExported(held, editedExport, counted ? null : name);
    return counted;
  }

  async function exportAs(): Promise<void> {
    const held = state.doc;
    const { exported, editedExport } = written();
    // The picker opens before the compression ends, while the click still counts as a user activation.
    const page = pageBlob(exported);
    const current = locationFileName(host.location.pathname);
    const name = `${editedStem(htmlStem(current) ?? fileStem(pageParts.title), !sameDocument(original, held))}.html`;
    let chosen = name;
    let picked = false;
    if (host.pick) {
      try {
        const target = await host.pick(name);
        if (!target) return;
        await target.write(await page);
        chosen = target.name;
        picked = true;
      } catch {}
    }
    if (picked) noteExported(held, editedExport);
    else if (!delivered(name, await page, held, editedExport)) return;
    const html = await page;
    const same = picked && chosen === current;
    dialog.ask(exportedQuestion(same ? 'same' : 'other', chosen, () => {
      if (same && host.location.protocol === 'file:') host.location.reload();
      else host.open(URL.createObjectURL(html));
    }));
  }

  return {
    dialog,
    notExported: () => state.doc !== exportedDocument,
    notice() {
      if (state.doc !== noticeDocument) return { text: '', unconfirmed: false };
      const parts = unconfirmed === null ? [] : [text(state.lang, 'exportUnconfirmed', { name: unconfirmed, button: text(state.lang, 'exportReceived') })];
      if (lastExport) {
        if (lastExport.newInfo === 'none') parts.push(text(state.lang, 'exportedWithoutNewCreationInfo'));
        else {
          parts.push(text(state.lang, 'exportedWithNewCreationInfo', { tool: TOOL_NAME }));
          if (lastExport.newInfo === 'created') parts.push(text(state.lang, 'exportedNoDocument'));
          else if (lastExport.documentId === null) parts.push(text(state.lang, 'exportedNoIdentifier'));
          else parts.push(text(state.lang, 'exportedIdentifier', { id: lastExport.documentId }));
        }
        if (lastExport.references > 0) parts.push(text(state.lang, 'exportedMoved', { count: lastExport.references }));
        if (lastExport.verified) parts.push(text(state.lang, 'exportedVerification'));
      }
      if (exportedUnvalidated && !validated()) parts.push(text(state.lang, 'exportedUnvalidated'));
      return { text: parts.join(' '), unconfirmed: unconfirmed !== null };
    },
    // The person says that the download arrived, which the frame cannot see.
    received: () => noteExported(noticeDocument, lastExport),
    dismiss() {
      forget();
      render();
    },
    forget,
    exportAs,
    exportJson() {
      const { exported, editedExport } = written();
      delivered(`${fileStem(pageParts.title)}.json`, blobInBatches(indentedPieces(exported), 'application/ld+json'), state.doc, editedExport);
    },
    exportHtml() {
      const held = state.doc;
      const { exported, editedExport } = written();
      const name = `${fileStem(pageParts.title)}.html`;
      void pageBlob(exported).then((page) => delivered(name, page, held, editedExport));
    },
  };
}

function fileStem(title: string): string {
  const cleaned = title.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return cleaned === '' ? 'spdx3tohtml' : cleaned;
}
