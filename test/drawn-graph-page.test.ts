import assert from 'node:assert/strict';
import { it } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { documentElements } from '../src/model/drawn-graph.ts';
import { NESTED, open } from './support/table-page.ts';

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void;
const turn = (): Promise<void> => new Promise((done) => setImmediate(done));

it('frees the whole-document graph of a move to an element when a tab of the table builds its cells', async () => {
  const page = open(NESTED);
  page.tab('packages');
  page.fire(page.row('library'), 'contextmenu');
  page.click('button[data-role="menu-package-graph"]');
  assert.equal(page.page(), 'graph');
  const whole = new WeakRef(documentElements(page.mounted.getDocument(), 'simplified'));
  await turn();
  collect();
  assert.ok(whole.deref());
  page.click('button[data-role="table-view"]');
  page.tab('files');
  assert.ok(page.rows().length > 0);
  await turn();
  collect();
  assert.equal(whole.deref(), undefined);
});
