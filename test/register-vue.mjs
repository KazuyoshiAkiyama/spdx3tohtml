import { register } from 'node:module';
import { parseHTML } from 'linkedom';
import './assert-dom.mjs';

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
// The window of a browser tab is its own top, and the page tells a frame by that.
window.top = window;
globalThis.window = window;
globalThis.document = document;
// With no hook, the dev build of Vue keeps every app for devtools until a 3 s timer, which does not fire while node:test runs synchronous tests back to back.
globalThis.__VUE_DEVTOOLS_GLOBAL_HOOK__ = { emit() {} };

register('./vue-loader.mjs', import.meta.url);
