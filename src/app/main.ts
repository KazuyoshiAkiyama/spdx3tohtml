import { parseDocument } from '../model/document.ts';
import { initialLang, text } from './i18n.ts';
import { mount } from './mount.ts';
import 'tabulator-tables/dist/css/tabulator.min.css';
import './style.css';

const root = document.getElementById('app');
const data = document.getElementById('spdx-data')?.textContent ?? '';
const css = document.querySelector('style')?.textContent ?? '';
const js = document.getElementById('app-script')?.textContent ?? '';

if (root) {
  const lang = initialLang(document);
  try {
    mount({
      root,
      document: parseDocument(data),
      parts: { title: document.title, css, js },
      lang,
    });
  } catch (error) {
    root.textContent = error instanceof Error ? error.message : text(lang, 'unreadable');
  }
}
