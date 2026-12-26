import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mount, type MountOptions } from '../src/app/mount.ts';
import { parseDocument } from '../src/model/document.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

const NAMES = ['alpha', 'beta', 'gamma', 'alphabet'];

function open(options: Partial<MountOptions> = {}) {
  const document = globalThis.document;
  const view = document.defaultView;
  assert.ok(view);
  const root = freshRoot();
  const centered: number[] = [];
  mount({
    root,
    document: parseDocument(JSON.stringify({ '@context': 'c', '@graph': NAMES.map((name) => ({ type: 'software_Package', spdxId: `urn:${name}`, name })) })),
    parts: pageParts(options.page === 'graph' ? { view: 'graph' as const } : {}),
    searchDelay: 60_000,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: () => fakeGraph({ center: (index) => centered.push(index) }),
    ...options,
  });
  const find = <T extends HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const key = (target: Element, name: string, more: object = {}): void => {
    target.dispatchEvent(Object.assign(new view.Event('keydown', { bubbles: true, cancelable: true }), { key: name, ...more }));
  };
  return { root, find, key, centered, status: () => find('[data-role="bulk-status"]').textContent };
}

describe('the search field of the graph view', () => {
  it('goes from one matching node to the next with Enter, and back with Shift+Enter', () => {
    const page = open({ page: 'graph' });
    const search = page.find<HTMLInputElement>('input[data-role="search"]');
    search.value = 'alpha';
    for (const [shiftKey, shown] of [[false, '1 of 2: alpha'], [false, '2 of 2: alphabet'], [false, '1 of 2: alpha'], [true, '2 of 2: alphabet']] as const) {
      page.key(search, 'Enter', { shiftKey });
      assert.ok(page.status()?.startsWith(shown), page.status() ?? '');
    }
    assert.deepEqual(page.centered, [0, 3, 0, 3]);
  });

  it('goes through every node without a text, and says when no node matches', () => {
    const page = open({ page: 'graph' });
    const search = page.find<HTMLInputElement>('input[data-role="search"]');
    for (const _ of NAMES) page.key(search, 'Enter');
    assert.deepEqual(page.centered, [0, 1, 2, 3]);
    search.value = 'nothing has this name';
    page.key(search, 'Enter');
    assert.equal(page.status(), 'No node matches the search');
    assert.equal(page.centered.length, 4);
  });

  it('leaves a confirmed word of an input method alone', () => {
    const page = open({ page: 'graph' });
    page.key(page.find('input[data-role="search"]'), 'Enter', { isComposing: true });
    assert.deepEqual(page.centered, []);
  });
});

describe('the names of controls', () => {
  it('gives each field of the details the name of its property', () => {
    for (const mode of ['view', 'edit'] as const) {
      const page = open({ mode });
      page.find(ROW).click();
      const fields = [...page.root.querySelectorAll<HTMLElement>('#details-panel .property :is(textarea, input)[data-key]')];
      assert.deepEqual(fields.map((field) => field.dataset['key']), ['type', 'spdxId', 'name']);
      for (const field of fields) assert.ok(page.find(`label[for="${field.id}"]`).textContent?.startsWith(field.dataset['key'] ?? '-'));
      assert.equal(new Set(fields.map((field) => field.id)).size, fields.length);
    }
  });

  it('says which heading sorts the table', () => {
    const page = open();
    const sorts = (): (string | null)[] => [...page.root.querySelectorAll('.tabulator-header .tabulator-col[aria-sort]:not(.menu-cell)')].slice(0, 2).map((head) => head.getAttribute('aria-sort'));
    assert.deepEqual(sorts(), ['none', 'none']);
    page.find('.tabulator-header button[data-column="name"]').click();
    assert.deepEqual(sorts(), ['ascending', 'none']);
    page.find('.tabulator-header button[data-column="name"]').click();
    assert.deepEqual(sorts(), ['descending', 'none']);
  });

  it('ties each tab to the panel, and names the panel after the open tab', () => {
    const page = open();
    page.find('button[data-tab="files"]').click();
    const panel = page.find('[role="tabpanel"]');
    assert.equal(panel.getAttribute('aria-labelledby'), page.find('button[data-tab="files"]').id);
    for (const tab of page.root.querySelectorAll('[role="tab"]')) assert.equal(tab.getAttribute('aria-controls'), panel.id);
  });
});
