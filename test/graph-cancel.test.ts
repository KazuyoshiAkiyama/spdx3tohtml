import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import { text } from '../src/app/i18n.ts';
import type { GraphAttach, GraphBinding } from '../src/app/graph-binding.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { graphOf } from '../src/model/document.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { open, SAMPLE } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

function slowPage(t: TestContext, more: Partial<Parameters<typeof open>[1]> = {}) {
  let isSlow = true, shown: GraphElements | null = null, canceled = 0;
  // A test that fails during a drawing would otherwise never end.
  t.after(() => { isSlow = false; });
  const turn = (): Promise<void> => new Promise((done) => setTimeout(done));
  // Each step outlasts `TASK_MS`, so the page ends its task after it.
  let now = 0;
  t.mock.method(performance, 'now', () => (now += 20));
  let select: Parameters<GraphAttach>[1] | undefined;
  const binding: Partial<GraphBinding> = {
    *draw(elements) {
      while (isSlow && shown !== elements) yield;
      shown = elements;
    },
    cancel() { canceled += 1; },
    destroy() { shown = null; },
  };
  const page = open(SAMPLE, { page: 'graph', loadValidator, turn, attachGraph: (_host, onSelect) => {
    select = onSelect;
    return fakeGraph(binding);
  }, ...more });
  const wait = async (isDone: () => boolean): Promise<void> => { for (let n = 0; !isDone(); n++) { assert.ok(n < 2000, 'it never ends'); await turn(); } };
  const isDrawing = (): boolean => !page.find('[data-role="graph-drawing"]').hidden;
  return {
    ...page, isDrawing,
    select: (index: number): void => select!(index, 'node'),
    shown: () => shown, canceled: () => canceled,
    slow: (is: boolean): void => { isSlow = is; },
    drawn: () => wait(() => !isDrawing()),
    asked: async (): Promise<void> => { for (let n = 0; n < 40; n++) await turn(); },
    isPressed: (style: string): boolean => page.find(`[data-role="graph-${style}"]`).getAttribute('aria-pressed') === 'true',
    counts: (): string => page.find('[data-role="counts"]').textContent ?? '',
  };
}

it('Cancel goes back to the graph before, with its undo, also after several changes', async (t) => {
  const page = slowPage(t);
  page.slow(false);
  await page.drawn();
  const before = page.shown(), counts = page.counts();
  assert.ok(before);
  page.slow(true);
  page.click('[data-role="graph-full"]');
  page.search('firmware');
  await page.asked();
  assert.ok(page.isDrawing());
  assert.equal(page.find('[data-role="graph-status"]').textContent, text('en', 'graphDrawing'));
  assert.equal(page.shown(), before);
  page.click('[data-role="graph-cancel"]');
  await page.drawn();
  assert.ok(page.isPressed('simplified'));
  assert.equal(page.find<HTMLInputElement>('input[data-role="search"]').value, '');
  assert.ok(page.find<HTMLButtonElement>('[data-role="undo"]').disabled);
  assert.equal(page.shown(), before);
  assert.equal(page.counts(), counts);
});

it('Cancel of the first graph shows none, and a button draws it', async (t) => {
  const page = slowPage(t);
  await page.asked();
  page.click('[data-role="graph-cancel"]');
  await page.asked();
  assert.ok(!page.isDrawing());
  assert.equal(page.shown(), null);
  page.slow(false);
  page.click('[data-role="draw-graph"]');
  await page.drawn();
  assert.ok(page.shown());
  assert.equal(page.root.querySelector('[data-role="draw-graph"]'), null);
});

it('Cancel after an edit keeps the edit', async (t) => {
  const page = slowPage(t, { mode: 'edit' });
  page.slow(false);
  await page.drawn();
  page.slow(true);
  page.click('[data-role="palette-type"][data-type="software_Package"]');
  await page.asked();
  const isEdited = (): boolean => !page.find<HTMLButtonElement>('[data-role="undo"]').disabled;
  assert.ok(isEdited());
  page.click('[data-role="graph-cancel"]');
  await page.asked();
  assert.ok(isEdited());
  assert.deepEqual([page.counts(), page.find('[data-role="legend"]').textContent], ['', '']);
  assert.ok(page.root.querySelector('[data-role="draw-graph"]'));
});

it('the table opens while the graph is drawn, and the drawing is not lost', async (t) => {
  const page = slowPage(t);
  await page.asked();
  page.click('[data-role="table-view"]');
  assert.ok(!page.isDrawing());
  assert.ok(page.rows().length > 0);
  page.click('[data-role="graph-view"]');
  page.slow(false);
  await page.drawn();
  assert.ok(page.shown());
  assert.equal(page.canceled(), 0);
});

it('Cancel keeps an edit that was undone during the drawing, for a redo', async (t) => {
  const page = slowPage(t, { mode: 'edit' }), add = '[data-role="palette-type"][data-type="software_Package"]';
  page.slow(false);
  await page.drawn();
  page.click(add);
  page.click('[data-role="undo"]');
  await page.drawn();
  page.slow(true);
  page.click(add);
  const added = graphOf(page.mounted.getDocument()).length;
  page.click('[data-role="undo"]');
  await page.asked();
  page.click('[data-role="graph-cancel"]');
  page.slow(false);
  page.click('[data-role="redo"]');
  await page.drawn();
  assert.equal(graphOf(page.mounted.getDocument()).length, added);
});

it('Cancel takes back a search that the page has not started', async (t) => {
  const page = slowPage(t, { searchDelay: 50 });
  page.slow(false);
  await page.drawn();
  page.slow(true);
  page.click('[data-role="graph-full"]');
  await page.asked();
  const field = page.find<HTMLInputElement>('input[data-role="search"]');
  field.value = 'firmware';
  page.fire(field, 'input');
  page.click('[data-role="graph-cancel"]');
  page.slow(false);
  await new Promise((done) => setTimeout(done, 80));
  await page.drawn();
  assert.deepEqual([field.value, page.isPressed('simplified')], ['', true]);
});

it('the popup is that of a node selected during the drawing', async (t) => {
  const page = slowPage(t);
  page.slow(false);
  await page.drawn();
  page.slow(true);
  page.click('[data-role="graph-full"]');
  await page.asked();
  page.select(2);
  assert.ok(page.isDrawing());
  assert.match(page.find('[data-role="popup-title"]').textContent ?? '', /firmware/);
  page.click('[data-role="graph-cancel"]');
});
