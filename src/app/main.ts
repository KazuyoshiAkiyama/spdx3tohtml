import { DocumentError } from '../model/document.ts';
import { PartsError, takePartsFromDocument, WorkerError, type PartsInDocument } from '../parts/index.ts';
import { ConfigError, DEFAULT_LAYOUT, resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import type { VexStatement } from '../model/vex.ts';
import { initialLang, text } from './i18n.ts';
import { ROOT_ID, type DocumentRole } from '../html/documents.ts';
import { GRAPH_SCRIPT, VALIDATOR_SCRIPT } from '../html/page.ts';
import type { GraphAttach } from './graph-binding.ts';
import { mount, type MountOptions } from './mount.ts';
import { mountStoredDocument } from './stored-document-page.ts';
import { mountTabulator } from './table.ts';
import { openDocument, readWholeDocument } from './open.ts';
import 'tabulator-tables/dist/css/tabulator.min.css';
import './style.css';

const root = document.getElementById('app');
const notices = document.getElementById('license-notices')?.textContent ?? '';
const columns = document.getElementById('column-config')?.textContent ?? '';
const vex = document.getElementById('vex-statements')?.textContent ?? '';
const licenseTexts = document.getElementById('license-texts')?.textContent ?? '';
const css = document.querySelector('style')?.textContent ?? '';
const js = document.getElementById('app-script')?.textContent ?? '';
const graph = document.getElementById(GRAPH_SCRIPT.id)?.textContent ?? '';
const validator = document.getElementById(VALIDATOR_SCRIPT.id)?.textContent ?? '';
const viewAttribute = root?.getAttribute('data-view');
const view = viewAttribute === 'table' || viewAttribute === 'graph' ? viewAttribute : null;
const icon = document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '';

declare global {
  var Spdx3ToHtmlGraph: typeof import('./graph.ts') | undefined;
  var Spdx3ToHtmlValidator: typeof import('../model/validate-spdx.generated.js') | undefined;
}

// A script element added at run time runs at once, under script-src 'unsafe-inline' alone.
function runScript(code: string): void {
  const script = document.createElement('script');
  script.textContent = code;
  document.head.append(script);
}

const attachGraph: GraphAttach = (...args) => {
  if (!globalThis[GRAPH_SCRIPT.global]) runScript(graph);
  return globalThis[GRAPH_SCRIPT.global]!.attachSigma(...args);
};

const loadValidator: MountOptions['loadValidator'] = () => {
  if (!globalThis[VALIDATOR_SCRIPT.global]) runScript(validator);
  return globalThis[VALIDATOR_SCRIPT.global]!.default;
};

const takeParts = (role: DocumentRole): PartsInDocument => takePartsFromDocument(document, role, ROOT_ID[role]);

const HEAP_PER_JSON_CHARACTER = 3;
const CACHE_CHARACTERS = 256_000_000 / HEAP_PER_JSON_CHARACTER;

// A tab that runs out of JS heap crashes, which no script can catch. Only Chromium tells the limit.
function fitsHeap(jsonCharacters: number): boolean {
  const heapLimit = (performance as { memory?: { jsHeapSizeLimit: number } }).memory?.jsHeapSizeLimit;
  return heapLimit === undefined || jsonCharacters * HEAP_PER_JSON_CHARACTER <= heapLimit;
}

const FRAME_WAIT_MS = 500;

// A background tab and an iframe outside the screen get no frames, so a timer runs the task there.
function afterPaint(task: () => void): void {
  const run = (): void => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    setTimeout(task, 0);
  };
  const frame = requestAnimationFrame(run);
  const timer = setTimeout(run, FRAME_WAIT_MS);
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
      parts: { title: document.title, css, js, graph, validator, notices, ...(icon ? { icon } : {}), ...(root.getAttribute('data-edit') === 'off' ? { edit: false } : {}), ...(view ? { view } : {}), ...(columns ? { columns } : {}), ...(vex ? { vex } : {}), ...(licenseTexts ? { licenseTexts } : {}) },
      ...(layout ? { layout } : {}),
      ...(vex ? { vex: JSON.parse(vex) as VexStatement[] } : {}),
      ...(licenseTexts ? { licenseTexts: JSON.parse(licenseTexts) } : {}),
      ...(diff ? { diff } : {}),
      lang,
      schedule: { soon: (task) => setTimeout(task, 0), afterPaint },
      attachGraph,
      loadValidator,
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
