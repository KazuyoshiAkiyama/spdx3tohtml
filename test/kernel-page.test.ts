import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { open, openEditor, shownCellTexts, stored, undoDisabled } from './support/table-page.ts';

const isKernel = process.env['PAGE'] === 'kernel';

describe(`the page that PAGE=${process.env['PAGE'] ?? ''} names`, () => {
  it('is the page on the kernel for "kernel", and the page of today without it', () => {
    const { root } = open();
    assert.equal(root.textContent!.includes('Not part of this page yet'), isKernel);
  });

  it('shows packages, takes a new version of one, and gives the old one back', () => {
    const page = open(undefined, { mode: 'edit' }), versions = (): string[][] => shownCellTexts(page.root, ['name', 'version']);
    const before = [['firmware', ''], ['library', ''], ['tool', '']];
    assert.deepEqual(versions(), before);
    const input = openEditor(page.cell('library', 'version'))!;
    input.value = '2.0';
    page.fire(input, 'keydown', 'Enter');
    assert.deepEqual([versions()[1], stored(page, 3, 'software_packageVersion'), undoDisabled(page)], [['library', '2.0'], '2.0', false]);
    page.click('button[data-role="undo"]');
    assert.deepEqual([versions(), stored(page, 3, 'software_packageVersion'), undoDisabled(page)], [before, undefined, true]);
  });
});
