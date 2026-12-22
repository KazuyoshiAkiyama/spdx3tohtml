import { DocumentError, parseDocument, rehydrateObject, withGraph, type SpdxDocument } from '../model/document.ts';
import { isNode, type Json, type JsonObject } from '../model/json.ts';
import { PartsError, partSelector, readParts, type PartInput } from '../parts/index.ts';
import { ConfigError, resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import type { VexStatement } from '../model/vex.ts';
import { initialLang, text } from './i18n.ts';
import type { Lang } from '../html/page.ts';
import { DOCUMENTS, type DocumentRole } from '../html/documents.ts';
import { attachSigma } from './graph.ts';
import { mount } from './mount.ts';
import 'tabulator-tables/dist/css/tabulator.min.css';
import './style.css';

const root = document.getElementById('app');
const notices = document.getElementById('license-notices')?.textContent ?? '';
const columns = document.getElementById('column-config')?.textContent ?? '';
const vex = document.getElementById('vex-statements')?.textContent ?? '';
const licenseTexts = document.getElementById('license-texts')?.textContent ?? '';
const old = document.getElementById(DOCUMENTS.base.rootId);
const css = document.querySelector('style')?.textContent ?? '';
const js = document.getElementById('app-script')?.textContent ?? '';
const viewAttribute = root?.getAttribute('data-view');
const view = viewAttribute === 'table' || viewAttribute === 'graph' ? viewAttribute : null;
const icon = document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '';

// The peak JS heap per character of compact JSON measured 2.2 to 2.7 on AGL in Chromium 160.
const HEAP_PER_JSON_CHARACTER = 3;

const scriptsOf = (role: DocumentRole): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(partSelector(DOCUMENTS[role].doc))];

// A tab that runs out of JS heap crashes, which no script can catch, so the page refuses a document before it reads it.
// Only Chromium tells the limit.
function refuseTooLarge(scripts: readonly HTMLElement[]): void {
  const heapLimit = (performance as { memory?: { jsHeapSizeLimit: number } }).memory?.jsHeapSizeLimit;
  const needed = scripts.reduce((sum, script) => sum + Number(script.dataset['json'] ?? 0), 0) * HEAP_PER_JSON_CHARACTER;
  if (heapLimit === undefined || needed <= heapLimit) return;
  const mb = (bytes: number): number => Math.ceil(bytes / 1e6);
  throw new DocumentError(`The document is too large to open. It needs about ${mb(needed)} MB of memory, and this browser gives a page ${mb(heapLimit)} MB`);
}

const element = (value: unknown) => (isNode(value as Json) ? rehydrateObject(value as JsonObject) : undefined);

function* droppedOnceRead(scripts: readonly HTMLElement[]): Generator<PartInput> {
  for (const script of scripts) {
    yield { encoding: script.dataset['encoding'], count: script.dataset['count'], data: script.textContent };
    script.remove();
  }
}

async function read(role: DocumentRole, scripts: readonly HTMLElement[], onPart: () => void): Promise<SpdxDocument> {
  const root = document.getElementById(DOCUMENTS[role].rootId);
  const found = await readParts(root && { version: root.dataset['version'], count: root.dataset['count'], json: root.textContent }, droppedOnceRead(scripts), element, onPart);
  return withGraph(parseDocument(found.root), found.elements);
}

async function documents(app: HTMLElement, lang: Lang): Promise<[SpdxDocument, SpdxDocument | null]> {
  const main = scriptsOf('main');
  const base = scriptsOf('base');
  refuseTooLarge([...main, ...base]);
  const status = app.querySelector('[role="status"]');
  const total = main.length + base.length;
  let done = 0;
  const onPart = (): void => {
    done += 1;
    if (status) status.textContent = text(lang, 'readingPart', { done, total });
  };
  return [await read('main', main, onPart), old ? await read('base', base, onPart) : null];
}

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  try {
    const [data, oldData] = await documents(root, lang);
    mount({
      root,
      document: data,
      parts: { title: document.title, css, js, notices, ...(icon ? { icon } : {}), ...(root.getAttribute('data-edit') === 'off' ? { edit: false } : {}), ...(view ? { view } : {}), ...(columns ? { columns } : {}), ...(vex ? { vex } : {}), ...(licenseTexts ? { licenseTexts } : {}) },
      ...(columns ? { layout: resolveLayout(JSON.parse(columns) as ColumnConfig) } : {}),
      ...(vex ? { vex: JSON.parse(vex) as VexStatement[] } : {}),
      ...(licenseTexts ? { licenseTexts: JSON.parse(licenseTexts) } : {}),
      ...(old && oldData !== null ? { diff: { name: old.dataset['name'] ?? '', doc: oldData } } : {}),
      lang,
      schedule: { soon: (task) => setTimeout(task, 0), afterPaint: (task) => requestAnimationFrame(() => setTimeout(task, 0)) },
      attachGraph: attachSigma,
    });
  } catch (error) {
    const detail = error instanceof DocumentError || error instanceof PartsError || error instanceof ConfigError ? `: ${error.message}` : '';
    root.textContent = `${text(lang, 'unreadable')}${detail}`;
  }
}

if (root) void start(root);
