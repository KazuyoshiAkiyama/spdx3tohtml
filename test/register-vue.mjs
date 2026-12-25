import { registerHooks } from 'node:module';
import './assert-dom.mjs';
import { load, resolve } from './vue-loader.mjs';

// linkedom enters every element, attribute and text into one WeakMap. A test file makes millions of them, and V8 then spends a quarter
// of the run in that table, or tens of seconds when a collection leaves it mostly empty. The maps made while linkedom loads, its own
// and those of the packages it imports, keep each value on its key instead, in a property that is the key's own and is not enumerable.
const { WeakMap: WeakTable } = globalThis;
const STAND_IN = 'register-vue.mjs WeakMap stand-in';
globalThis.WeakMap = class {
  #held = Symbol(STAND_IN);
  get(key) {
    return Object.hasOwn(key, this.#held) ? key[this.#held] : undefined;
  }
  set(key, value) {
    Object.defineProperty(key, this.#held, { value, writable: true, configurable: true });
    return this;
  }
  has(key) {
    return Object.hasOwn(key, this.#held);
  }
  delete(key) {
    return Object.hasOwn(key, this.#held) && delete key[this.#held];
  }
};
let parseHTML;
try {
  ({ parseHTML } = await import('linkedom'));
} finally {
  globalThis.WeakMap = WeakTable;
}

const { window, document } = parseHTML('<!DOCTYPE html><html lang="en"><body></body></html>');
// linkedom puts symbols of its own on a node, so the check looks for the one of the stand-in.
if (!Object.getOwnPropertySymbols(document.createElement('i')).some((held) => held.description === STAND_IN)) {
  throw new Error('test/register-vue.mjs: linkedom no longer makes its WeakMaps while it loads; remove the swap');
}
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
