import type { Lang, PageInput } from '../../src/html/page.ts';
import { noticesJson } from '../fixture.ts';

export function pageParts(overrides: Partial<PageInput> = {}): PageInput {
  return { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson(), ...overrides };
}

export function freshRoot(lang: Lang = 'en'): HTMLElement {
  const document = globalThis.document;
  document.documentElement.lang = lang;
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  return root;
}
