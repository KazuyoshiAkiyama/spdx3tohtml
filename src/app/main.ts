import { DocumentError, parseDocument } from '../model/document.ts';
import { ConfigError, resolveLayout, type ColumnConfig } from '../config/columns.ts';
import type { VexStatement } from '../model/vex.ts';
import { initialLang, text } from './i18n.ts';
import { attachSigma } from './graph.ts';
import { mount } from './mount.ts';
import { unpackText } from '../html/packed.ts';
import 'tabulator-tables/dist/css/tabulator.min.css';
import './style.css';

const root = document.getElementById('app');
const dataScript = document.getElementById('spdx-data');
const notices = document.getElementById('license-notices')?.textContent ?? '';
const columns = document.getElementById('column-config')?.textContent ?? '';
const vex = document.getElementById('vex-statements')?.textContent ?? '';
const licenseTexts = document.getElementById('license-texts')?.textContent ?? '';
const old = document.getElementById('diff-base');
const css = document.querySelector('style')?.textContent ?? '';
const js = document.getElementById('app-script')?.textContent ?? '';
const viewAttribute = root?.getAttribute('data-view');
const view = viewAttribute === 'table' || viewAttribute === 'graph' ? viewAttribute : null;
const icon = document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '';

async function embedded(script: HTMLElement | null): Promise<string> {
  const content = script?.textContent ?? '';
  const encoding = script?.dataset['encoding'];
  return encoding === undefined ? content : unpackText(encoding, content);
}

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  try {
    const packed = dataScript?.dataset['encoding'] !== undefined;
    const [data, oldData] = await Promise.all([embedded(dataScript), old ? embedded(old) : null]);
    mount({
      root,
      document: parseDocument(data),
      parts: { title: document.title, css, js, notices, ...(packed ? { packed } : {}), ...(icon ? { icon } : {}), ...(root.getAttribute('data-edit') === 'off' ? { edit: false } : {}), ...(view ? { view } : {}), ...(columns ? { columns } : {}), ...(vex ? { vex } : {}), ...(licenseTexts ? { licenseTexts } : {}) },
      ...(columns ? { layout: resolveLayout(JSON.parse(columns) as ColumnConfig) } : {}),
      ...(vex ? { vex: JSON.parse(vex) as VexStatement[] } : {}),
      ...(licenseTexts ? { licenseTexts: JSON.parse(licenseTexts) } : {}),
      ...(old && oldData !== null ? { diff: { name: old.dataset['name'] ?? '', doc: parseDocument(oldData) } } : {}),
      lang,
      // A timer lets input and painting pass between two slices of the validation.
      schedule: { soon: (task) => setTimeout(task, 0), afterPaint: (task) => requestAnimationFrame(() => setTimeout(task, 0)) },
      attachGraph: attachSigma,
    });
  } catch (error) {
    const detail = error instanceof DocumentError || error instanceof ConfigError ? `: ${error.message}` : '';
    root.textContent = `${text(lang, 'unreadable')}${detail}`;
  }
}

if (root) void start(root);
