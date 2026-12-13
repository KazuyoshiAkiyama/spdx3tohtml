import { DocumentError, parseDocument } from '../model/document.ts';
import { initialLang, text } from './i18n.ts';
import { attachSigma } from './graph.ts';
import { mount } from './mount.ts';
import 'tabulator-tables/dist/css/tabulator.min.css';
import './style.css';

const root = document.getElementById('app');
const data = document.getElementById('spdx-data')?.textContent ?? '';
const notices = document.getElementById('license-notices')?.textContent ?? '';
const css = document.querySelector('style')?.textContent ?? '';
const js = document.getElementById('app-script')?.textContent ?? '';
const viewAttribute = root?.getAttribute('data-view');
const view = viewAttribute === 'table' || viewAttribute === 'graph' ? viewAttribute : null;
const icon = document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '';

if (root) {
  const lang = initialLang(document);
  try {
    mount({
      root,
      document: parseDocument(data),
      parts: { title: document.title, css, js, notices, ...(icon ? { icon } : {}), ...(root.getAttribute('data-edit') === 'off' ? { edit: false } : {}), ...(view ? { view } : {}) },
      lang,
      attachGraph: attachSigma,
    });
  } catch (error) {
    const detail = error instanceof DocumentError ? `: ${error.message}` : '';
    root.textContent = `${text(lang, 'unreadable')}${detail}`;
  }
}
