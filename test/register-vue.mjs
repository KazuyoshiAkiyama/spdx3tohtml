import { registerHooks } from 'node:module';
import { parseHTML } from 'linkedom';
import './assert-dom.mjs';
import { load, resolve } from './vue-loader.mjs';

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
// linkedom has none of these three, and every browser that the page supports has them, so the page calls them without a check.
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
window.HTMLElement.prototype.scrollIntoView = () => {};
window.HTMLInputElement.prototype.select = window.HTMLTextAreaElement.prototype.select = () => {};
// The window of a browser tab is its own top, and the page tells a frame by that.
window.top = window;
globalThis.window = window;
globalThis.document = document;
// With no hook, the dev build of Vue keeps every app for devtools until a 3 s timer, which does not fire while node:test runs synchronous tests back to back.
globalThis.__VUE_DEVTOOLS_GLOBAL_HOOK__ = { emit() {} };

// The page clears its clipboard status after 6 s and frees a download after 1 s, and no test waits a second for a timer.
// Without the unref, the process of a test file stays that long after its last test.
const { setTimeout: startTimer } = globalThis;
globalThis.setTimeout = (task, delay, ...args) => {
  const timer = startTimer(task, delay, ...args);
  return delay >= 1000 ? timer.unref() : timer;
};

// Hooks in this thread: a loader thread costs each test file its start and a round trip per import.
registerHooks({ load, resolve });
