import { DocumentError } from '../model/document.ts';
import { HEAP_PER_JSON_CHARACTER, partPool, PartsError, takePartsFromDocument, type PartsInDocument } from '../parts/index.ts';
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

// A tab that runs out of JS heap crashes, which no script can catch. Only Chromium tells the limit. A document past it opens without the whole model.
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
    const total = main.partCount + base.partCount;
    const pool = partPool(workerSource, poolSize(total, navigator.hardwareConcurrency || 1));
    const status = root.querySelector('[role="status"]');
    let done = 0;
    const onPart = (): void => {
      done += 1;
      if (status) status.textContent = text(lang, 'readingPart', { done, total });
    };
    if (!fitsHeap(main.jsonCharacters + base.jsonCharacters)) {
      await mountLarge(root, await openDocument(main, pool, null, onPart), lang);
      return;
    }
    // The workers read the parts again after the first view, so they need the parts kept.
    const kept = (found: PartsInDocument): PartsInDocument => ({ ...found, parts: [...found.parts] });
    const [mainParts, baseParts] = [kept(main), kept(base)];
    const data = await readLegacy(mainParts, onPart);
    const diff = base.root === null ? undefined : { name: base.root.attributes['data-name'] ?? '', doc: await readLegacy(baseParts, onPart) };
    const schedule = { soon: (task: () => void) => setTimeout(task, 0), afterPaint: (task: () => void) => requestAnimationFrame(() => setTimeout(task, 0)) };
    const mounted = mount({
      root,
      document: data,
      parts: { title: document.title, css, js, notices, ...(icon ? { icon } : {}), ...(root.getAttribute('data-edit') === 'off' ? { edit: false } : {}), ...(view ? { view } : {}), ...(columns ? { columns } : {}), ...(vex ? { vex } : {}), ...(licenseTexts ? { licenseTexts } : {}) },
      ...(columns ? { layout: resolveLayout(JSON.parse(columns) as ColumnConfig) } : {}),
      ...(vex ? { vex: JSON.parse(vex) as VexStatement[] } : {}),
      ...(licenseTexts ? { licenseTexts: JSON.parse(licenseTexts) } : {}),
      ...(diff ? { diff } : {}),
      lang,
      schedule,
      attachGraph: attachSigma,
    });
    // The facts wait for the first view and its validation, so that the workers do not slow the opening of a small document.
    void mounted.validated.then(() => {
      schedule.afterPaint(() => {
        Promise.all([openDocument(mainParts, pool, data, () => {}), diff && openDocument(baseParts, pool, diff.doc, () => {})]).catch((error: unknown) => console.error(error));
      });
    });
  } catch (error) {
    const detail = error instanceof DocumentError || error instanceof PartsError || error instanceof ConfigError ? `: ${error.message}` : '';
    root.textContent = `${text(lang, 'unreadable')}${detail}`;
  }
}

if (root) void start(root);
