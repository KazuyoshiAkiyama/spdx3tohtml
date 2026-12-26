import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openPage, packagesSource } from './support/validating-page.ts';
import { ROW } from './support/table-page.ts';

describe('a page that validates after it is shown', () => {
  const PACKAGES = 3000;
  const SOURCE = packagesSource(PACKAGES);

  it('keeps one validation running when undo and redo return to a document that is still being checked', (t) => {
    const page = openPage(SOURCE, t);
    page.run(page.frames);
    page.click('button[data-role="mode-edit"]');
    page.find(ROW).dispatchEvent(new (globalThis.document.defaultView as Window & typeof globalThis).Event('click', { bubbles: true }));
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
});
