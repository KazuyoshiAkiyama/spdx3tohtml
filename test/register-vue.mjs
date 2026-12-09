import { register } from 'node:module';
import { parseHTML } from 'linkedom';

const { window, document } = parseHTML('<!DOCTYPE html><html lang="en"><body></body></html>');
const names = [
  'HTMLElement',
  'Element',
  'Node',
  'DocumentFragment',
  'SVGElement',
  'Text',
  'Comment',
  'Event',
  'CustomEvent',
  'MouseEvent',
  'KeyboardEvent',
  'HTMLInputElement',
  'HTMLButtonElement',
  'HTMLSelectElement',
  'HTMLOptionElement',
  'MutationObserver',
];
for (const name of names) {
  const value = window[name];
  if (typeof value === 'function') globalThis[name] = value;
}
globalThis.window = window;
globalThis.document = document;

register('./vue-loader.mjs', import.meta.url);
