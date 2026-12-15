import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mount } from '../src/app/mount.ts';
import { conforming, checkModelConformance } from '../src/model/conformance.ts';
import { parseDocument, serializeDocument } from '../src/model/document.ts';
import { validateDocument, validating } from '../src/model/validate.ts';
import { fixture, noticesJson } from './fixture.ts';

const INFO = { type: 'CreationInfo', '@id': '_:info', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'] };
const ANN = { type: 'Person', spdxId: 'urn:ann', name: 'Ann', creationInfo: '_:info' };
const CONTEXT = 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld';

function end<T>(run: Generator<number, T>): T {
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

describe('a validation in parts', () => {
  const broken: [string, (root: { [key: string]: unknown; '@graph': Record<string, unknown>[] }) => void][] = [
    ['as it is', () => {}],
    ['with members that fail in several parts', (root) => {
      const graph = root['@graph'];
      for (const at of [0, 3, Math.floor(graph.length / 2), graph.length - 1]) graph[at] = { ...graph[at], name: 5, bogus: true };
      delete graph[1]?.['type'];
    }],
    ['with a root that fails', (root) => {
      root['extra'] = 1;
      delete root['@context'];
      root['@graph'][2] = { ...root['@graph'][2], spdxId: 7 };
    }],
  ];
  for (const name of ['rich-sample.spdx.json', 'incomplete-sample.spdx.json']) for (const [label, change] of broken) {
    it(`finds the issues of the whole in ${name} ${label}`, () => {
      const root = JSON.parse(fixture(name));
      change(root);
      const text = JSON.stringify(root);
      const whole = [validateDocument(parseDocument(text)), checkModelConformance(parseDocument(text))];
      for (const chunk of [1, 7, 64]) {
        assert.deepEqual([end(validating(parseDocument(text), chunk)), end(conforming(parseDocument(text), chunk))], whole, `in parts of ${chunk}`);
      }
    });
  }
});

describe('a page that validates after it is shown', () => {
  const PACKAGES = 3000;
  const SOURCE = JSON.stringify({
    '@context': CONTEXT,
    '@graph': [INFO, ANN, ...Array.from({ length: PACKAGES }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `p${at}`, creationInfo: '_:info' })), { type: 'software_Package', spdxId: 'urn:last', name: 5, creationInfo: '_:info' }],
  });

  function open() {
    const document = globalThis.document;
    document.documentElement.lang = 'en';
    document.body.replaceChildren();
    const root = document.createElement('div');
    document.body.append(root);
    const soon: (() => void)[] = [];
    const frames: (() => void)[] = [];
    let attached = 0;
    const doc = parseDocument(SOURCE);
    mount({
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
    return { doc, root, find, soon, frames, run, attached: () => attached, click: (selector: string) => find(selector).dispatchEvent(new (document.defaultView as Window & typeof globalThis).Event('click', { bubbles: true })) };
  }

  it('shows the table first and never a result before the validation ends', () => {
    const page = open();
    const section = page.find('#validation');
    assert.equal(section.dataset['state'], 'pending');
    assert.equal(section.getAttribute('aria-busy'), 'true');
    assert.ok(page.root.querySelectorAll('tbody tr').length > 0, 'the rows are in the page');
    assert.match(page.find('#validation [role="status"]').textContent ?? '', /no result yet/);
    assert.ok(page.find('#validation progress'));
    assert.equal(section.querySelector('[data-role="schema-issues"], [data-role="model-issues"], ul, button'), null);
    assert.doesNotMatch(section.textContent ?? '', /matches the JSON Schema|Every element carries/);

    page.run(page.soon);
    assert.equal(section.dataset['state'], 'done');
    assert.equal(section.getAttribute('aria-busy'), 'false');
    assert.equal(section.querySelector('progress'), null);
    assert.match(page.find('#validation button[data-role="issue"]').textContent ?? '', new RegExp(`^/@graph/${PACKAGES + 2}/name must be string`));
    assert.match(page.find('#validation [role="status"]').textContent ?? '', /finished\. JSON Schema: [1-9]\d* issues\. Model conformance: 0 issues\./);
  });

  it('saves the same document before the validation ends, and says that the result was not known', async () => {
    const page = open();
    const blobs: Blob[] = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob: Blob): string => {
      blobs.push(blob);
      return 'blob:test';
    };
    const proto: { click(this: HTMLAnchorElement): void } = Object.getPrototypeOf(globalThis.document.createElement('a'));
    const original = proto.click;
    proto.click = () => {};
    try {
      page.click('header button[data-role="save-json"]');
    } finally {
      URL.createObjectURL = create;
      proto.click = original;
    }
    assert.equal(await blobs[0]?.text(), serializeDocument(page.doc));
    await Promise.resolve();
    assert.match(page.find('[data-role="save-notice-text"]').textContent ?? '', /saved before the validation finished/);
    page.run(page.soon);
    await Promise.resolve();
    assert.equal(page.find('[data-role="save-notice"]').hidden, true);
  });

  it('keeps one validation running when undo and redo return to a document that is still being checked', (t) => {
    // Each reading of the clock takes 1 ms, so the check takes several slices however fast the validator is.
    let clock = 0;
    t.mock.method(performance, 'now', () => (clock += 1));
    const page = open();
    page.click('button[data-role="mode-edit"]');
    page.find('tbody tr').dispatchEvent(new (globalThis.document.defaultView as Window & typeof globalThis).Event('click', { bubbles: true }));
    page.click('button[data-role="delete-object"]');
    for (let round = 0; round < 3; round += 1) {
      page.click('button[data-role="undo"]');
      page.click('button[data-role="redo"]');
    }
    for (const task of page.soon.splice(0)) task();
    assert.equal(page.soon.length, 1, 'one validation goes on');
    page.run(page.soon);
    assert.equal(page.find('#validation').dataset['state'], 'done');
  });

  it('says that it prepares the graph, and draws it after that is painted', () => {
    const page = open();
    page.click('[data-role="page-graph"]');
    assert.equal(page.attached(), 0);
    assert.match(page.find('[data-role="graph-preparing"][role="status"]').textContent ?? '', /Preparing the graph/);
    page.run(page.frames);
    assert.equal(page.attached(), 1);
    assert.equal(page.root.querySelector('[data-role="graph-preparing"]'), null);
  });
});
