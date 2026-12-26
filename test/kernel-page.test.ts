import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fakeHistory } from './support/fake-history.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { docOf, open, openEditor, shownCellTexts, stored, undoDisabled } from './support/table-page.ts';

describe('the page that npm test mounts, and that npm run test:kernel mounts', () => {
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

  it('shows a new element that the search hides, and gives the search back with undo', () => {
    const page = open(undefined, { mode: 'edit', searchDelay: 0 }), seen = (): unknown[] => [page.find<HTMLInputElement>('input[data-role="search"]').value, shownCellTexts(page.root, ['name'])];
    const searched = ['firmware', [['firmware']]];
    page.search('firmware');
    assert.deepEqual(seen(), searched);
    page.click('button[data-role="table-add"]');
    assert.deepEqual(seen(), ['', [['firmware'], ['library'], ['tool'], ['New software_Package']]]);
    page.click('button[data-role="undo"]');
    assert.deepEqual(seen(), searched);
  });

  it('has nothing to redo after a change that follows undo', () => {
    const page = open(undefined, { searchDelay: 0 }), redoDisabled = (): boolean => page.find<HTMLButtonElement>('button[data-role="redo"]').disabled;
    page.search('firmware');
    page.click('button[data-role="undo"]');
    assert.equal(redoDisabled(), false);
    page.search('library');
    assert.equal(redoDisabled(), true);
  });

  it('gives the copy of a column the rows of all pages', () => {
    let copied: readonly string[] = [];
    const page = open(docOf(Array.from({ length: 2400 }, (_, i) => ({ type: 'software_Package', spdxId: `urn:p${i}`, name: `p${i}` }))), {
      grid: (host, spec, handlers) => {
        const grid = mountPlainGrid(host, spec, handlers);
        return { ...grid, update(model) { grid.update(model); copied = model.wholeColumn?.('name') ?? []; } };
      },
    });
    assert.deepEqual(copied, Array.from({ length: 2400 }, (_, i) => `p${i}`));
    page.search('p239');
    assert.deepEqual(copied, ['p239', ...Array.from({ length: 10 }, (_, i) => `p239${i}`)]);
  });

  it('makes no step of undo from an address with a scope', () => {
    const page = open(undefined, { nav: fakeHistory('#tab=files&scope=urn%3Afw').host });
    assert.deepEqual([shownCellTexts(page.root, ['name']), undoDisabled(page)], [[['boot.bin']], true]);
  });

  it('turns to the page of a new element', () => {
    const page = open(docOf(Array.from({ length: 1001 }, (_, i) => ({ type: 'software_Package', spdxId: `urn:p${i}`, name: `p${i}` }))), { mode: 'edit' });
    const seen = (): unknown[] => [page.find<HTMLInputElement>('input[data-role="page-number"]').value, shownCellTexts(page.root, ['name'])];
    page.click('button[data-role="table-add"]');
    assert.deepEqual(seen(), ['2', [['p1000'], ['New software_Package']]]);
  });
});
