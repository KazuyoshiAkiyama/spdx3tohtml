import { DocumentError } from '../model/document.ts';
import { PartsError, takePartsFromDocument, WorkerError, type PartsInDocument } from '../parts/index.ts';
import { ConfigError, DEFAULT_LAYOUT, resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import type { VexStatement } from '../model/vex.ts';
import { afterPaint } from './after-paint.ts';
import { initialLang, text } from './i18n.ts';
import { ROOT_ID, type DocumentRole } from '../html/documents.ts';
import { graphAttach } from './graph-script.ts';
import { mount } from './mount.ts';
import { pagePartsIn } from './page-parts.ts';
import { mountStoredDocument } from './stored-document-page.ts';
import { mountTabulator } from './table.ts';
import { openDocument, readWholeDocument } from './open.ts';
import { validatorLoader } from './validator-script.ts';
import 'tabulator-tables/dist/css/tabulator.min.css';
import './style.css';

const root = document.getElementById('app');
const parts = pagePartsIn(document);
const { columns, vex, licenseTexts } = parts;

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
    const stored = !fitsHeap(main.jsonCharacters + base.jsonCharacters);
    const layout = columns ? resolveLayout(JSON.parse(columns) as ColumnConfig) : undefined;
    const baseParts = stored ? 0 : base.partCount;
    const total = main.partCount + baseParts;
    const status = root.querySelector('[role="status"]');
    let done = 0;
    const onPart = (): void => {
      done += 1;
      if (status) status.textContent = text(lang, 'readingPart', { done, total });
    };
    if (stored) {
      await mountStoredDocument(root, await openDocument(main, CACHE_CHARACTERS, onPart), { lang, diff: base.root !== null, layout: layout ?? DEFAULT_LAYOUT, ...(licenseTexts ? { licenseTexts: JSON.parse(licenseTexts) } : {}), grid: mountTabulator });
      return;
    }
    const data = await readWholeDocument(main, onPart);
    const diff = base.root === null ? undefined : { name: base.root.attributes['data-name'] ?? '', doc: await readWholeDocument(base, onPart) };
    mount({
      root,
      document: data,
      parts,
      ...(layout ? { layout } : {}),
      ...(vex ? { vex: JSON.parse(vex) as VexStatement[] } : {}),
      ...(licenseTexts ? { licenseTexts: JSON.parse(licenseTexts) } : {}),
      ...(diff ? { diff } : {}),
      lang,
      schedule: { soon: (task) => setTimeout(task, 0), afterPaint },
      attachGraph: graphAttach(parts.graph),
      loadValidator: validatorLoader(parts.validator),
      grid: mountTabulator,
    });
  } catch (error) {
    if (error instanceof WorkerError) {
      root.textContent = text(lang, error.answered ? 'workerFailed' : 'workersCannotStart', { detail: error.message });
      return;
    }
    const detail = error instanceof DocumentError || error instanceof PartsError || error instanceof ConfigError ? `: ${error.message}` : '';
    root.textContent = `${text(lang, 'unreadable')}${detail}`;
  }
}

if (root) void start(root);
