import assert from 'node:assert/strict';
import { text, type CopyKey } from '../../src/app/i18n.ts';
import type { Lang, PageInput } from '../../src/html/page.ts';
import { noticesJson } from '../fixture.ts';

export function pageParts(overrides: Partial<PageInput> = {}): PageInput {
  return { title: 'spdx3tohtml', css: '', js: '', graph: '', validator: '', notices: noticesJson(), ...overrides };
}

export function freshRoot(lang: Lang = 'en'): HTMLElement {
  const document = globalThis.document;
  document.documentElement.lang = lang;
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  return root;
}

// The DOM of the tests has no modal dialog. A browser gives the focus back to the element that had it when the dialog opened, before the close event.
export function openableDialogs(root: Element): void {
  const owner = root.ownerDocument;
  for (const dialog of root.querySelectorAll('dialog')) {
    let before: Element | null = null;
    dialog.showModal = () => {
      before = owner.activeElement;
      dialog.setAttribute('open', '');
    };
    dialog.close = () => {
      dialog.removeAttribute('open');
      if (before?.isConnected) (before as HTMLElement).focus();
      dialog.dispatchEvent(new globalThis.Event('close'));
    };
    Object.defineProperty(dialog, 'open', { configurable: true, get: () => dialog.hasAttribute('open') });
  }
}

export function question(root: Element): string | null {
  return root.querySelector('dialog[data-role="confirm-dialog"][open] [data-role="confirm-text"]')?.textContent ?? null;
}

export function finder(root: ParentNode) {
  return <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
}

export type Part = [key: CopyKey, values?: Readonly<Record<string, string | number>>];

// The text that the page shows for these messages, each of which shows all of its values.
export function messages(lang: Lang, ...parts: Part[]): string {
  return parts.map(([key, values = {}]) => {
    const shown = text(lang, key, values);
    assert.doesNotMatch(shown, /\{\w+\}/, key);
    for (const value of Object.values(values)) assert.ok(shown.includes(String(value)), `${key} does not show ${value}`);
    return shown;
  }).join(' ');
}
