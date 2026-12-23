import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { mount } from '../../src/app/mount.ts';
import { parseDocument } from '../../src/model/document.ts';
import { noticesJson } from '../fixture.ts';

const INFO = { type: 'CreationInfo', '@id': '_:info', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'] };
const ANN = { type: 'Person', spdxId: 'urn:ann', name: 'Ann', creationInfo: '_:info' };
const CONTEXT = 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld';

export function packagesSource(packages: number): string {
  return JSON.stringify({
    '@context': CONTEXT,
    '@graph': [INFO, ANN, ...Array.from({ length: packages }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `p${at}`, creationInfo: '_:info' })), { type: 'software_Package', spdxId: 'urn:last', name: 5, creationInfo: '_:info' }],
  });
}

export function openPage(source: string, t: TestContext) {
  // The first slice of 12 ms runs during mount, so a clock that moves 1 ms per reading keeps the check running after it.
  let clock = 0;
  t.mock.method(performance, 'now', () => (clock += 1));
  const document = globalThis.document;
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const soon: (() => void)[] = [];
  const frames: (() => void)[] = [];
  let attached = 0;
  const doc = parseDocument(source);
  const mounted = mount({
    root,
    document: doc,
    parts: { title: 't', css: '', js: '', notices: noticesJson() },
    searchDelay: 0,
    schedule: { soon: (task) => soon.push(task), afterPaint: (task) => frames.push(task) },
    attachGraph: () => {
      attached += 1;
      return { update() {}, show() {}, setBoxSelect() {}, destroy() {} };
    },
  });
  const find = (selector: string): HTMLElement => {
    const found = root.querySelector<HTMLElement>(selector);
    assert.ok(found, selector);
    return found;
  };
  const run = (tasks: (() => void)[]): void => {
    for (let task = tasks.shift(); task; task = tasks.shift()) task();
  };
  return { doc, root, firstValidation: mounted.firstValidation, find, soon, frames, run, attached: () => attached, click: (selector: string) => find(selector).dispatchEvent(new (document.defaultView as Window & typeof globalThis).Event('click', { bubbles: true })) };
}
