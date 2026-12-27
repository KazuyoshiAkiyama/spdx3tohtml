import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GraphSelect } from '../src/app/graph-binding.ts';
import { mount } from '../src/app/page.ts';
import { loadAssets } from '../src/assets.ts';
import { DATA_END } from '../src/html/documents.ts';
import { kernelPageStart, pageTail } from '../src/html/page.ts';
import { readFindings } from '../src/kernel/index.ts';
import { openText, runThrough } from '../src/kernel/node.ts';
import { parseDocument } from '../src/model/document.ts';
import { embeddedJson, indented, repoPath } from './fixture.ts';
import { runCli } from './support/cli.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { fakeHistory } from './support/fake-history.ts';
import { PACKED_KERNEL } from './support/kernel-mount.ts';
import { finder, freshRoot, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { loadValidator } from './support/validation.ts';
import { docOf, open, openEditor, SAMPLE, shownCellTexts, stored, undoDisabled } from './support/table-page.ts';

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

  it('goes to a related element in another tab past a search that hides it, and one undo gives both back', () => {
    const page = open(undefined, { searchDelay: 0 }), label = (): string | null => page.find('[data-role="details-panel-label"]').textContent;
    page.fire(page.row('library'), 'click');
    page.search('tool');
    const choice = page.find<HTMLSelectElement>('#details-panel [data-role="details-go-to-choice"]'), offered = [...choice.options].map((option) => option.textContent);
    assert.deepEqual(offered, ['↖︎ dependsOn: firmware', '↘︎ contains: lib.c', '↘︎ hasDeclaredLicense: MIT']);
    // The value of a select of linkedom can only be read.
    Object.defineProperty(choice, 'value', { value: choice.options[1]!.value });
    page.click('#details-panel button[data-role="details-go-to"]');
    assert.deepEqual([label(), shownCellTexts(page.root, ['name'])], ['lib.c · software_File', [['boot.bin'], ['lib.c'], ['stray.txt']]]);
    page.click('button[data-role="undo"]');
    assert.deepEqual([label(), page.find<HTMLInputElement>('input[data-role="search"]').value], ['library · software_Package', 'tool']);
  });

  // Today's page lists the related elements only beside a graph.
  it('lists the related elements in a page that the command writes with --view table, and a click shows the row of one', { skip: process.env['PAGE'] !== 'kernel' }, async () => {
    const { out: html } = await runCli(['--view', 'table', '-o', '-'], loadAssets(repoPath('dist')), { stdin: [SAMPLE] });
    assert.match(html, /<div id="app" data-view="table">/);
    const page = open(await embeddedJson(html));
    page.fire(page.row('library'), 'click');
    const choice = page.find<HTMLSelectElement>('#details-panel [data-role="details-go-to-choice"]'), names = [...choice.options].map((option) => option.textContent);
    assert.deepEqual(names, ['↖︎ dependsOn: firmware', '↘︎ contains: lib.c', '↘︎ hasDeclaredLicense: MIT']);
    page.click('#details-panel button[data-role="details-go-to"]');
    assert.deepEqual([page.inspected(), page.row('firmware').getAttribute('aria-selected'), page.row('library').getAttribute('aria-selected')], ['firmware', 'true', null]);
  });

  it('gives a field its value back when the edit would change a read-only element', () => {
    const inline = { type: 'security_Vulnerability', spdxId: 'urn:v' };
    const page = open(docOf([{ type: 'software_Package', spdxId: 'urn:p', name: 'p', x_held: [inline] }]), { mode: 'edit' });
    page.fire(page.row('p'), 'click');
    const field = (): HTMLTextAreaElement => page.find('#details-panel textarea[data-key="x_held"]'), before = field().value;
    field().value = '[]';
    page.fire(field(), 'change');
    assert.deepEqual([field().value, undoDisabled(page)], [before, true]);
  });

  it('closes the notice about View mode with a search and with undo', () => {
    const page = open(), isHidden = (): unknown => page.find('[data-role="view-notice"]').hidden;
    const ask = (): void => { page.fire(page.find('#details-panel textarea[data-key="name"]'), 'keydown', 'x'); };
    page.fire(page.row('library'), 'click');
    ask();
    assert.equal(isHidden(), false);
    page.search('lib');
    assert.equal(isHidden(), true);
    ask();
    assert.equal(isHidden(), false);
    page.click('button[data-role="undo"]');
    assert.equal(isHidden(), true);
  });

  // Today's page keeps the halves until the export.
  it('says how many halves of characters an edit of a field had', { skip: process.env['PAGE'] !== 'kernel' }, () => {
    const page = open(undefined, { mode: 'edit' });
    page.fire(page.row('library'), 'click');
    const field = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]');
    field.value = 'a\ud800';
    page.fire(field, 'change');
    assert.match(page.find('[data-role="clip-status"]').textContent!, /U\+FFFD: 1$/);
  });

  it('takes no click on a graph that still shows a removed element', async (t) => {
    // Each look at the clock is a long time after the one before, so a question waits after each step.
    let clock = 0;
    t.mock.method(performance, 'now', () => (clock += 100));
    const text = JSON.stringify({ '@graph': ['a', 'b'].map((name) => ({ type: 'software_Package', spdxId: `urn:${name}`, name })) });
    const side = openText(text), root = freshRoot(), find = finder(root);
    let click: GraphSelect = () => {}, drawn = 0;
    const page = mount({
      root, side, findings: runThrough(readFindings(side)), kernel: PACKED_KERNEL, parts: pageParts({ title: 't' }), lang: 'en', mode: 'edit', start: 'graph', grid: mountPlainGrid, nav: null, clipboard: () => undefined, loadValidator,
      attachGraph: (_host, _elements, _layout, select) => { click = select; drawn++; return fakeGraph({ update: () => void drawn++ }); },
      turn: () => new Promise((done) => setTimeout(done)),
    });
    const until = async (count: number): Promise<void> => { while (drawn < count) await new Promise((done) => setTimeout(done)); };
    const label = (): string | null => find('[data-role="details-panel-label"]').textContent;
    await until(1);
    click(0, 'node');
    await until(2);
    find('button[data-role="delete-object"]').click();
    assert.equal(side.facts().counts.packages, 1);
    click(0, 'node');
    assert.equal(label(), 'No object is selected');
    await until(3);
    click(1, 'node');
    assert.equal(label(), 'b · software_Package');
    page.unmount();
  });

  it('exports the document of the click with all that the page has, also when two exports run at once and an edit comes before they end', async (t) => {
    const parts = pageParts({ title: 'a & b', css: 'p{}', js: 'js()', graph: 'graph()', validator: 'validator()', icon: 'data:,x', view: 'table', columns: '{}', vex: '[]', licenseTexts: '{}' });
    const pack = (name: string): string => JSON.stringify({ '@graph': [{ type: 'software_Package', spdxId: 'urn:a', name }, { type: 'software_Package', spdxId: 'urn:b', name: 'x'.repeat(3 << 20) }] });
    const side = openText(pack('read')), root = freshRoot('ja'), find = finder(root), blobs: Blob[] = [];
    let clock = 0;
    const page = mount({
      root, side, findings: runThrough(readFindings(side)), kernel: PACKED_KERNEL, parts, lang: 'ja', mode: 'edit', grid: mountPlainGrid, nav: null, clipboard: () => undefined, loadValidator, attachGraph: () => fakeGraph(),
      turn: () => new Promise((done) => setTimeout(done)),
    });
    t.mock.method(URL, 'createObjectURL', (blob: Blob) => `blob:${blobs.push(blob)}`);
    t.mock.method(Object.getPrototypeOf(document.createElement('a')) as { click(): void }, 'click', () => {});
    // Each look at the clock is a long time after the one before, so the exports wait after each step.
    t.mock.method(performance, 'now', () => (clock += 100));
    find('header button[data-role="export-html"]').click();
    find('header button[data-role="export-json"]').click();
    assert.equal(blobs.length, 0);
    find('button[data-role="table-add"]').click();
    while (blobs.length < 2) await new Promise((done) => setTimeout(done));
    const texts = await Promise.all(blobs.map((blob) => blob.text())), html = texts.find((text) => text.startsWith('<!DOCTYPE'))!, json = texts.find((text) => text !== html)!;
    assert.equal(json, indented(parseDocument(pack('read'))));
    assert.equal(await embeddedJson(html), json);
    assert.equal(html.replace(/(<script type="text\/plain" id="image">)[^<]*/, '$1'), kernelPageStart({ ...parts, lang: 'ja' }, PACKED_KERNEL.packed) + DATA_END + pageTail(parts));
    assert.equal(find('[data-role="not-exported"]').hidden, false);
    page.unmount();
  });
});
