import { htmlStem, locationFileName, editedStem } from '../model/export-name.ts';
import { TOOL_NAME, type ExportClock, type ExportedEdits } from '../model/edited-export.ts';
import { TOOL_VERSION } from '../model/version.ts';
import type { Lang } from '../html/page.ts';
import { reasonOf, type Adapter } from './adapter.ts';
import { text, type CopyKey } from './i18n.ts';
import { download } from './download.ts';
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

// The document of one moment, with the changes that an export makes in an edited one.
interface Writing {
  // Null if the document has the content that was read.
  edits: ExportedEdits | null;
  json(done: (content: Blob) => void, failed: (error: unknown) => void): void;
  page(): Promise<Blob>;
}

export interface ExportSource {
  // Names the document that is shown. An edit makes another one, and undo gives back the one before.
  version(): unknown;
  write(clock: ExportClock): Writing;
}

interface ExportContext {
  owner: Document;
  title: string;
  source: ExportSource;
  now: () => Date;
  host: ExportHost;
  lang: () => Lang;
  validated(): boolean;
  render(): void;
  adapter: Adapter | undefined;
  openingNotice(lang: Lang): string;
}

export interface ExportNotice {
  text: string;
  unconfirmed: boolean;
}

interface Problem {
  key: Extract<CopyKey, 'exportFailed' | 'exportNotWritten'>;
  name: string;
  reason: string;
  // The shown document when it happened. An export can end after an edit.
  version: unknown;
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
  save: (() => void) | undefined;
  saving(): boolean;
}

export function exportCommands({ owner, title, source, now, host, lang, validated, render, adapter, openingNotice }: ExportContext): ExportCommands {
  const dialog = buildQuestionDialog(owner, lang, { dialog: 'exported-dialog', text: 'exported-text', no: 'exported-decline', yes: 'exported-open' }, exportedQuestion('other', '', () => {}));
  let exportedVersion = source.version();
  let lastExport: ExportedEdits | null = null;
  let exportedUnvalidated = false;
  let unconfirmed: string | null = null;
  let problem: Problem | null = null;
  let noticeVersion = exportedVersion;
  let isSaving = false;
  let unsaved: { error: unknown } | null = null;
  let isSaveNotice = false;
  let isOpeningNoticeShown = true;

  const write = (): Writing => source.write({ now: now(), version: TOOL_VERSION });

  function forget(): void {
    isSaveNotice = false;
    lastExport = null;
    exportedUnvalidated = false;
    unconfirmed = null;
    problem = null;
  }

  const sentence = (reason: string): string => reason.replace(/[.。]+$/, '');
  const problemOf = (key: Problem['key'], name: string, error: unknown): Problem => ({
    key, name, version: source.version(), reason: sentence(error instanceof Error ? error.message : String(error)),
  });

  function failed(name: string, error: unknown): void {
    // The button that says that an earlier file arrived stays.
    if (unconfirmed === null) forget();
    problem = problemOf('exportFailed', name, error);
    render();
  }

  function noteExported(version: unknown, edits: ExportedEdits | null, { unsure = null, unwritten = null, isSave = false }: { unsure?: string | null; unwritten?: Problem | null; isSave?: boolean } = {}): void {
    // Beside an adapter that saves, a file is only a copy.
    if (isSave || unsure === null && !adapter?.save) exportedVersion = version;
    noticeVersion = version;
    isSaveNotice = isSave;
    unconfirmed = unsure;
    problem = unwritten;
    exportedUnvalidated = !validated();
    lastExport = edits;
    render();
  }

  // A frame cannot see whether its embedding page blocked the download, so there an edited document stays not exported.
  function delivered(name: string, content: Blob, version: unknown, edits: ExportedEdits | null, unwritten: Problem | null = null): boolean {
    download(owner, name, content);
    const counted = !host.framed || version === exportedVersion || adapter?.save !== undefined;
    noteExported(version, edits, { unsure: counted ? null : name, unwritten });
    return counted;
  }

  async function exportAs(): Promise<void> {
    const current = adapter?.load ? null : locationFileName(host.location.pathname), stem = htmlStem(current) ?? fileStem(title);
    let wanted = `${stem}.html`;
    try {
      const version = source.version();
      const written = write(), { edits } = written;
      // The picker opens before the compression ends, while the click still counts as a user activation.
      const page = written.page();
      // The page is awaited after the picker, and an error before that is no unhandled one.
      page.catch(() => {});
      const name = wanted = `${editedStem(stem, edits !== null)}.html`;
      let chosen = name;
      let picked = false;
      let unwritten: Problem | null = null;
      const target = await host.pick?.(name).catch(() => undefined);
      if (target === null) return;
      if (target) wanted = target.name;
      const html = await page;
      if (target) {
        try {
          await target.write(html);
          chosen = target.name;
          picked = true;
        } catch (error) {
          unwritten = problemOf('exportNotWritten', target.name, error);
        }
      }
      if (picked) noteExported(version, edits);
      else if (!delivered(name, html, version, edits, unwritten)) return;
      const same = picked && chosen === current;
      dialog.ask(exportedQuestion(same ? 'same' : 'other', chosen, () => {
        if (same && host.location.protocol === 'file:') host.location.reload();
        else host.open(URL.createObjectURL(html));
      }));
    } catch (error) {
      failed(wanted, error);
    }
  }

  function exportJson(): void {
    const name = `${fileStem(title)}.json`;
    try {
      const version = source.version(), { edits, json } = write();
      json((content) => delivered(name, content, version, edits), (error) => failed(name, error));
    } catch (error) {
      failed(name, error);
    }
  }

  async function exportHtml(): Promise<void> {
    const name = `${fileStem(title)}.html`;
    try {
      const version = source.version(), { edits, page } = write();
      delivered(name, await page(), version, edits);
    } catch (error) {
      failed(name, error);
    }
  }

  async function save(send: NonNullable<Adapter['save']>): Promise<void> {
    if (isSaving) return;
    isSaving = true;
    unsaved = null;
    forget();
    render();
    try {
      const version = source.version(), { edits, json } = write();
      const content = await new Promise<Blob>((done, failed) => json(done, failed));
      await send({ text: await content.text(), title });
      isSaving = false;
      noteExported(version, edits, { isSave: true });
    } catch (error) {
      isSaving = false;
      unsaved = { error };
      render();
    }
  }

  return {
    dialog,
    save: adapter?.save && (() => void save(adapter.save!)),
    saving: () => isSaving,
    notExported: () => source.version() !== exportedVersion,
    notice() {
      const version = source.version();
      const parts = problem !== null && problem.version === version ? [text(lang(), problem.key, { name: problem.name, reason: problem.reason })] : [];
      if (unsaved) parts.unshift(text(lang(), 'adapterNotSaved', { name: adapter!.name, reason: sentence(reasonOf(unsaved.error, lang())) }));
      const first = isOpeningNoticeShown ? openingNotice(lang()) : '';
      if (first !== '') parts.unshift(first);
      if (version !== noticeVersion) return { text: parts.join(' '), unconfirmed: false };
      if (unconfirmed !== null) parts.push(text(lang(), 'exportUnconfirmed', { name: unconfirmed, button: text(lang(), 'exportReceived') }));
      if (isSaveNotice) parts.push(text(lang(), 'adapterSaved', { name: adapter!.name }));
      if (lastExport) {
        if (isSaveNotice) { if (lastExport.documentId !== null) parts.push(text(lang(), 'exportedIdentifier', { id: lastExport.documentId })); }
        else if (lastExport.newInfo === 'none') parts.push(text(lang(), 'exportedWithoutNewCreationInfo'));
        else {
          parts.push(text(lang(), 'exportedWithNewCreationInfo', { tool: TOOL_NAME }));
          if (lastExport.newInfo === 'created') parts.push(text(lang(), 'exportedNoDocument'));
          else if (lastExport.documentId === null) parts.push(text(lang(), 'exportedNoIdentifier'));
          else parts.push(text(lang(), 'exportedIdentifier', { id: lastExport.documentId }));
        }
        if (lastExport.references > 0) parts.push(text(lang(), 'exportedMoved', { count: lastExport.references }));
        if (lastExport.verified) parts.push(text(lang(), 'exportedVerification'));
      }
      if (exportedUnvalidated && !validated()) parts.push(text(lang(), 'exportedUnvalidated'));
      return { text: parts.join(' '), unconfirmed: unconfirmed !== null };
    },
    // The person says that the download arrived, which the frame cannot see.
    received: () => noteExported(noticeVersion, lastExport),
    dismiss() {
      isOpeningNoticeShown = false;
      unsaved = null;
      forget();
      render();
    },
    forget,
    exportAs,
    exportJson,
    exportHtml: () => void exportHtml(),
  };
}

export function fileStem(title: string): string {
  const cleaned = title.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return cleaned === '' ? 'spdx3tohtml' : cleaned;
}
