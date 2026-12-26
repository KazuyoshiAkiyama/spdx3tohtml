import assert from 'node:assert/strict';
import { it } from 'node:test';
import { fakeGraph } from './support/fake-graph.ts';
import { open } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

it('a graph that fails to update and then fails to close is replaced by a new one, and the page says so until then', () => {
  let attached = 0;
  let lost = false;
  const fail = (): never => {
    throw new Error('the WebGL context is lost');
  };
  const { find, click, search, row, inspected, fire } = open(undefined, {
    page: 'graph',
    loadValidator,
    attachGraph: () => {
      attached += 1;
      if (attached > 1) return fakeGraph();
      return fakeGraph({
        update() {
          if (lost) fail();
        },
        destroy: fail,
      });
    },
  });
  const counts = (): string => find('[data-role="counts"]').textContent ?? '';
  assert.doesNotMatch(counts(), /The graph cannot be drawn/);

  lost = true;
  search('firmware');
  assert.match(counts(), /The graph cannot be drawn/);
  click('button[data-role="table-view"]');
  fire(row('firmware'), 'click');
  assert.equal(inspected(), 'firmware');

  click('button[data-role="graph-view"]');
  assert.equal(attached, 2);
  assert.doesNotMatch(counts(), /The graph cannot be drawn/);
});
