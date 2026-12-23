import { DocumentError } from '../model/document.ts';
import { partPool, PartsError, takePartsFromDocument, WorkerError, type PartsInDocument } from '../parts/index.ts';
import workerSource from 'virtual:part-worker';
import { ConfigError, resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import type { VexStatement } from '../model/vex.ts';
import { initialLang, text } from './i18n.ts';
import { ROOT_ID, type DocumentRole } from '../html/documents.ts';
import { attachSigma } from './graph.ts';
import { mount } from './mount.ts';
import { mountLarge } from './large.ts';
import { openDocument, poolSize, readLegacy } from './open.ts';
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
const CACHE_CHARACTERS = 256_000_000 / HEAP_PER_JSON_CHARACTER;

// A tab that runs out of JS heap crashes, which no script can catch. Only Chromium tells the limit.
function fitsHeap(jsonCharacters: number): boolean {
  const heapLimit = (performance as { memory?: { jsHeapSizeLimit: number } }).memory?.jsHeapSizeLimit;
  return heapLimit === undefined || jsonCharacters * HEAP_PER_JSON_CHARACTER <= heapLimit;
}

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  if (typeof DecompressionStream === 'undefined' || typeof CompressionStream === 'undefined') {
    root.textContent = text(lang, 'oldBrowser');
    return;
  }
  try {
    const main = takeParts('main');
    const base = takeParts('base');
    const large = !fitsHeap(main.jsonCharacters + base.jsonCharacters);
    // A large page reads only main: it shows no comparison yet.
    const total = main.partCount + (large ? 0 : base.partCount);
    const status = root.querySelector('[role="status"]');
    let done = 0;
    const onPart = (): void => {
      done += 1;
      if (status) status.textContent = text(lang, 'readingPart', { done, total });
    };
    if (large) {
      const pool = partPool(workerSource, poolSize(main.partCount, navigator.hardwareConcurrency || 1));
      try {
        await mountLarge(root, await openDocument(main, pool, CACHE_CHARACTERS, onPart), { lang, diff: base.root !== null });
      } finally {
        // No view of the large page reads a part after it mounts.
        pool.close();
      }
      return;
    }
    const data = await readLegacy(main, onPart);
    const diff = base.root === null ? undefined : { name: base.root.attributes['data-name'] ?? '', doc: await readLegacy(base, onPart) };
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
    if (error instanceof WorkerError) {
      root.textContent = text(lang, 'workersFailed', { detail: error.message });
      return;
    }
    const detail = error instanceof DocumentError || error instanceof PartsError || error instanceof ConfigError ? `: ${error.message}` : '';
    root.textContent = `${text(lang, 'unreadable')}${detail}`;
  }
}

if (root) void start(root);
