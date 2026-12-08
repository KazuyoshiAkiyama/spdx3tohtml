import { parseDocument } from '../model/document.ts';
import { mount } from './mount.ts';

const root = document.getElementById('app');
const data = document.getElementById('spdx-data')?.textContent ?? '';
const css = document.querySelector('style')?.textContent ?? '';
const js = document.getElementById('app-script')?.textContent ?? '';

if (root) {
  try {
    mount({
      root,
      document: parseDocument(data),
      parts: { title: document.title, css, js },
    });
  } catch (error) {
    root.textContent = error instanceof Error ? error.message : '入力を読めません';
  }
}
