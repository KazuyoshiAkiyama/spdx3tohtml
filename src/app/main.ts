import { DocumentError, parseDocument, rehydrateObject, withGraph, type SpdxDocument } from '../model/document.ts';
import { PartsError, readParts, takePartsFromDocument, type PartsInDocument } from '../parts/index.ts';
import { ConfigError, resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import type { VexStatement } from '../model/vex.ts';
import { initialLang, text } from './i18n.ts';
import type { Lang } from '../html/page.ts';
import { ROOT_ID, type DocumentRole } from '../html/documents.ts';
import { attachSigma } from './graph.ts';
import { mount } from './mount.ts';
import 'tabulator-tables/dist/css/tabulator.min.css';
import './style.css';

const root = document.getElementById('app');
const notices = document.getElementById('license-notices')?.textContent ?? '';
const columns = document.getElementById('column-config')?.textContent ?? '';
const vex = document.getElementById('vex-statements')?.textContent ?? '';
const licenseTexts = document.getElementById('license-texts')?.textContent ?? '';
const css = document.querySelector('style')?.textContent ?? '';
const js = document.getElementById('app-script')?.textContent ?? '';
const viewAttribute = root?.getAttribute('data-view');
const view = viewAttribute === 'table' || viewAttribute === 'graph' ? viewAttribute : null;
const icon = document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '';

const takeParts = (role: DocumentRole): PartsInDocument => takePartsFromDocument(document, role, ROOT_ID[role]);

const HEAP_PER_JSON_CHARACTER = 3;

// A tab that runs out of JS heap crashes, which no script can catch, so the page refuses a document before it reads it.
// Only Chromium tells the limit.
function refuseTooLarge(jsonCharacters: number): void {
  const needed = jsonCharacters * HEAP_PER_JSON_CHARACTER;
  const heapLimit = (performance as { memory?: { jsHeapSizeLimit: number } }).memory?.jsHeapSizeLimit;
  if (heapLimit === undefined || needed <= heapLimit) return;
  const mb = (bytes: number): number => Math.ceil(bytes / 1e6);
  throw new DocumentError(`The document is too large to open. It needs about ${mb(needed)} MB of memory, and this browser gives a page ${mb(heapLimit)} MB`);
}

async function read(found: PartsInDocument, onPart: () => void): Promise<SpdxDocument> {
  const { root, elements } = await readParts(found, rehydrateObject, onPart);
  return withGraph(parseDocument(root), elements);
}

async function documents(app: HTMLElement, lang: Lang): Promise<[SpdxDocument, { name: string; doc: SpdxDocument } | null]> {
  const main = takeParts('main');
  const base = takeParts('base');
  refuseTooLarge(main.jsonCharacters + base.jsonCharacters);
  const status = app.querySelector('[role="status"]');
  const total = main.partCount + base.partCount;
  let done = 0;
  const onPart = (): void => {
    done += 1;
    if (status) status.textContent = text(lang, 'readingPart', { done, total });
  };
  return [await read(main, onPart), base.root === null ? null : { name: base.root.attributes['data-name'] ?? '', doc: await read(base, onPart) }];
}

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  if (typeof DecompressionStream === 'undefined' || typeof CompressionStream === 'undefined') {
    root.textContent = text(lang, 'oldBrowser');
    return;
  }
  try {
    const [data, diff] = await documents(root, lang);
    mount({
      root,
      document: data,
      parts: { title: document.title, css, js, notices, ...(icon ? { icon } : {}), ...(root.getAttribute('data-edit') === 'off' ? { edit: false } : {}), ...(view ? { view } : {}), ...(columns ? { columns } : {}), ...(vex ? { vex } : {}), ...(licenseTexts ? { licenseTexts } : {}) },
      ...(columns ? { layout: resolveLayout(JSON.parse(columns) as ColumnConfig) } : {}),
      ...(vex ? { vex: JSON.parse(vex) as VexStatement[] } : {}),
      ...(licenseTexts ? { licenseTexts: JSON.parse(licenseTexts) } : {}),
      ...(diff === null ? {} : { diff }),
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
