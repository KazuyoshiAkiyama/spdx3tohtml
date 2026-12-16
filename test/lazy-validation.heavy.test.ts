import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openPage, packagesSource } from './support/validating-page.ts';

describe('a page that validates after it is shown', () => {
  const PACKAGES = 3000;
  const SOURCE = packagesSource(PACKAGES);
  const open = () => openPage(SOURCE);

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
});
