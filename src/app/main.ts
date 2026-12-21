import { DocumentError, parseDocument } from '../model/document.ts';
import { ConfigError, resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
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

const embedded = (script: HTMLElement | null): Promise<string> => unpackText(script?.dataset['encoding'] ?? 'none', script?.textContent ?? '');

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  try {
    const [data, oldData] = await Promise.all([embedded(dataScript), old ? embedded(old) : null]);
    mount({
      root,
      document: parseDocument(data),
      parts: { title: document.title, css, js, notices, ...(icon ? { icon } : {}), ...(root.getAttribute('data-edit') === 'off' ? { edit: false } : {}), ...(view ? { view } : {}), ...(columns ? { columns } : {}), ...(vex ? { vex } : {}), ...(licenseTexts ? { licenseTexts } : {}) },
      ...(columns ? { layout: resolveLayout(JSON.parse(columns) as ColumnConfig) } : {}),
      ...(vex ? { vex: JSON.parse(vex) as VexStatement[] } : {}),
      ...(licenseTexts ? { licenseTexts: JSON.parse(licenseTexts) } : {}),
      ...(old && oldData !== null ? { diff: { name: old.dataset['name'] ?? '', doc: parseDocument(oldData) } } : {}),
      lang,
      schedule: { soon: (task) => setTimeout(task, 0), afterPaint: (task) => requestAnimationFrame(() => setTimeout(task, 0)) },
      attachGraph: attachSigma,
    });
  } catch (error) {
    const detail = error instanceof DocumentError || error instanceof ConfigError ? `: ${error.message}` : '';
    root.textContent = `${text(lang, 'unreadable')}${detail}`;
  }
}

if (root) void start(root);
