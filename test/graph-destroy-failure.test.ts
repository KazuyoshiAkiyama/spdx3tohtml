import assert from 'node:assert/strict';
import { it } from 'node:test';
import { text } from '../src/app/i18n.ts';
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
        *draw() { if (lost) fail(); },
        destroy: fail,
      });
    },
  });
  const failed = text('en', 'graphFailed');
  const counts = (): string => find('[data-role="counts"]').textContent ?? '';
  assert.ok(!counts().includes(failed));

  lost = true;
  search('firmware');
  assert.ok(counts().includes(failed));
  click('button[data-role="table-view"]');
  fire(row('firmware'), 'click');
  assert.equal(inspected(), 'firmware');

  click('button[data-role="graph-view"]');
  assert.equal(attached, 2);
  assert.ok(!counts().includes(failed));
});
