import { DocumentError, type StoredDocument } from '../model/document.ts';
import { partPool, PartsError, takePartsFromDocument, type PartsInDocument } from '../parts/index.ts';
import workerSource from 'virtual:part-worker';
import { ConfigError, resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import type { VexStatement } from '../model/vex.ts';
import { initialLang, text } from './i18n.ts';
import type { Lang } from '../html/page.ts';
import { ROOT_ID, type DocumentRole } from '../html/documents.ts';
import { attachSigma } from './graph.ts';
import { mount } from './mount.ts';
import { mountLarge } from './large.ts';
import { openDocument, poolSize } from './open.ts';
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

// A tab that runs out of JS heap crashes, which no script can catch. Only Chromium tells the limit. A document past it opens without the whole model.
function fitsHeap(jsonCharacters: number): boolean {
  const heapLimit = (performance as { memory?: { jsHeapSizeLimit: number } }).memory?.jsHeapSizeLimit;
  return heapLimit === undefined || jsonCharacters * HEAP_PER_JSON_CHARACTER <= heapLimit;
}

async function documents(app: HTMLElement, lang: Lang): Promise<[StoredDocument, { name: string; doc: StoredDocument } | null]> {
  const main = takeParts('main');
  const base = takeParts('base');
  const whole = fitsHeap(main.jsonCharacters + base.jsonCharacters);
  const status = app.querySelector('[role="status"]');
  const total = main.partCount + base.partCount;
  const pool = partPool(workerSource, poolSize(total, navigator.hardwareConcurrency || 1));
  let done = 0;
  const onPart = (): void => {
    done += 1;
    if (status) status.textContent = text(lang, 'readingPart', { done, total });
  };
  const read = (found: PartsInDocument): Promise<StoredDocument> => openDocument(found, pool, whole, onPart);
  return [await read(main), base.root === null ? null : { name: base.root.attributes['data-name'] ?? '', doc: await read(base) }];
}

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  if (typeof DecompressionStream === 'undefined' || typeof CompressionStream === 'undefined') {
    root.textContent = text(lang, 'oldBrowser');
    return;
  }
  try {
    const [stored, base] = await documents(root, lang);
    const data = stored.legacy;
    const diff = base === null ? undefined : base.doc.legacy && { name: base.name, doc: base.doc.legacy };
    if (data === null || diff === null) {
      await mountLarge(root, stored, lang);
      return;
    }
    mount({
      root,
      document: data,
      parts: { title: document.title, css, js, notices, ...(icon ? { icon } : {}), ...(root.getAttribute('data-edit') === 'off' ? { edit: false } : {}), ...(view ? { view } : {}), ...(columns ? { columns } : {}), ...(vex ? { vex } : {}), ...(licenseTexts ? { licenseTexts } : {}) },
      ...(columns ? { layout: resolveLayout(JSON.parse(columns) as ColumnConfig) } : {}),
      ...(vex ? { vex: JSON.parse(vex) as VexStatement[] } : {}),
      ...(licenseTexts ? { licenseTexts: JSON.parse(licenseTexts) } : {}),
      ...(diff ? { diff } : {}),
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
