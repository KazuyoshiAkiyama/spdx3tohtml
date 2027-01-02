import assert from 'node:assert/strict';
import { it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { CLIPBOARD_KEY } from '../src/model/fragment.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { messages } from './support/page.ts';
import { open, SAMPLE } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

function graphPage() {
  let pick: (indexes: number[]) => void = () => {};
  const page = open(SAMPLE, {
    page: 'graph',
    loadValidator,
    attachGraph: (...args) => {
      pick = args[2];
      return fakeGraph();
    },
  });
  const graph = graphOf(parseDocument(SAMPLE));
  // The DOM of the tests has no selection.
  let marked = false;
  Object.defineProperty(page.document, 'getSelection', { configurable: true, value: () => ({ isCollapsed: !marked }) });
  // What the browser's copy event gives a page: the text lands on the clipboard only when the page cancels the event.
  const copy = (): { text: string | undefined; taken: boolean } => {
    const data = new Map<string, string>();
    const event = new globalThis.Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { setData: (type: string, value: string) => void data.set(type, value) } });
    page.document.dispatchEvent(event);
    return { text: data.get('text/plain'), taken: event.defaultPrevented };
  };
  return {
    copy,
    markText: () => void (marked = true),
    pick: (...ids: string[]) => pick(ids.map((id) => graph.findIndex((obj) => obj['spdxId'] === id))),
    status: () => page.find('[data-role="clip-status"]').textContent,
  };
}

function fragment(text: string | undefined): { key: unknown; ids: unknown[]; targets: unknown[] } {
  assert.ok(text, 'the copy event wrote no text/plain');
  const root = JSON.parse(text);
  const objects: Record<string, unknown>[] = root['@graph'];
  return { key: root[CLIPBOARD_KEY], ids: objects.map((obj) => obj['spdxId']), targets: objects.flatMap((obj) => obj['to'] ?? []) };
}

it('Ctrl+C on the graph leaves the clipboard alone while no node is picked', () => {
  const page = graphPage();
  assert.deepEqual(page.copy(), { text: undefined, taken: false });
});

it('Ctrl+C on the graph leaves marked text to the browser, also with a node picked', () => {
  const page = graphPage();
  page.pick('urn:lib');
  page.markText();
  assert.deepEqual(page.copy(), { text: undefined, taken: false });
});

it('Ctrl+C on the graph copies the one picked node as a fragment that Paste takes', () => {
  const page = graphPage();
  page.pick('urn:lib');
  const copied = page.copy();
  assert.equal(copied.taken, true, 'the page did not take the copy event, so the browser copies its own selection');
  assert.deepEqual(fragment(copied.text), { key: { version: 1 }, ids: ['urn:lib'], targets: [] });
  assert.equal(page.status(), messages('en', ['clipCopied', { elements: 1, relationships: 0 }]));
});

it('Ctrl+C on the graph copies several picked nodes with the relationships among them', () => {
  const page = graphPage();
  page.pick('urn:fw', 'urn:lib', 'urn:fw-file');
  const copied = page.copy();
  assert.equal(copied.taken, true, 'the page did not take the copy event, so the browser copies its own selection');
  const { key, ids, targets } = fragment(copied.text);
  assert.deepEqual(key, { version: 1 });
  assert.deepEqual([...ids].sort(), ['urn:fw', 'urn:fw-file', 'urn:lib', 'urn:r1', 'urn:r3']);
  // r3 also points at the tool, which is not picked.
  assert.deepEqual([...targets].sort(), ['urn:fw-file', 'urn:lib']);
  assert.equal(page.status(), messages('en', ['clipCopied', { elements: 3, relationships: 2 }]));
});
