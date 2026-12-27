import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ROOT_LIST_LIMIT } from '../src/app/delete-dialog.ts';
import { mount } from '../src/app/mount.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { removeElementCascade } from '../src/model/edit.ts';
import { indented } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { checkModelConformance, loadValidator } from './support/validation.ts';
import { freshRoot, openableDialogs, pageParts, finder } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';

type Obj = Record<string, unknown>;

function documentOf(graph: Obj[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

const FILE = (id: string, name: string): Obj => ({ type: 'software_File', spdxId: id, name });

function sample(more: Obj[] = []): SpdxDocument {
  return documentOf([
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', element: ['urn:doc', 'urn:sbom', 'urn:a', 'urn:b'], rootElement: ['urn:sbom'] },
    { type: 'software_Sbom', spdxId: 'urn:sbom', name: 'sbom', element: ['urn:a', 'urn:b', 'urn:c', 'urn:doc', 'urn:elsewhere', ...more.map((obj) => String(obj['spdxId']))], rootElement: ['urn:a'] },
    { type: 'Bundle', spdxId: 'urn:bundle', name: 'bundle', element: ['urn:a', 'urn:c'], rootElement: ['urn:a'] },
    { type: 'software_Package', spdxId: 'urn:a', name: 'alpha' },
    FILE('urn:b', 'beta'),
    FILE('urn:c', 'gamma'),
    ...more,
  ]);
}

function open(source: SpdxDocument) {
  const document = globalThis.document;
  const root = freshRoot();
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  let onSelect: (index: number | null, origin: 'node' | 'edge' | 'background') => void = () => {};
  const mounted = mount({
    root,
    document: source,
    parts: pageParts(),
    page: 'graph',
    mode: 'edit',
    searchDelay: 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: (_container, _elements, _layout, select) => {
      onSelect = select;
      return fakeGraph();
    },
  });
  const find = finder(root);
  openableDialogs(root);
  const fire = (selector: string, type: string): void => {
    find(selector).dispatchEvent(new view.Event(type, { bubbles: true }));
  };
  const graph = () => graphOf(mounted.getDocument());
  const at = (id: string): number => graph().findIndex((obj) => obj['spdxId'] === id);
  const options = (): HTMLOptionElement[] => [...root.querySelectorAll<HTMLOptionElement>('[data-role="root-list"] option')];
  return {
    find,
    click: (selector: string): void => fire(selector, 'click'),
    written: (): string => indented(mounted.getDocument()),
    document: (): SpdxDocument => mounted.getDocument(),
    roots: (id: string): unknown => JSON.parse(JSON.stringify(graph()[at(id)]?.['rootElement'])),
    remove(id: string): void {
      onSelect(at(id), 'node');
      fire('button[data-role="delete-object"]', 'click');
    },
    choose(...ids: string[]): void {
      // The DOM of the tests keeps one selected option in a list, also in
      // a list of many, so the attribute is set in the place of the property.
      for (const option of options()) option.toggleAttribute('selected', ids.includes(option.value));
      fire('[data-role="root-list"]', 'change');
    },
    search(value: string): void {
      find<HTMLInputElement>('[data-role="root-search"]').value = value;
      fire('[data-role="root-search"]', 'input');
    },
    dialog: find<HTMLDialogElement>('dialog[data-role="root-dialog"]'),
    set: find<HTMLButtonElement>('button[data-role="root-set"]'),
    undo: find<HTMLButtonElement>('button[data-role="undo"]'),
    status: (): string => find('[data-role="bulk-status"]').textContent ?? '',
    listed: (): string[] => options().map((option) => option.textContent ?? ''),
    modelIssues: (): string[] => [...root.querySelectorAll('[data-role="model-issue"]')].map((item) => item.textContent ?? ''),
  };
}

describe('the dialog of a collection that a delete leaves without a root', () => {
  it('opens after the delete is done, with the members that can be a root', () => {
    const source = sample();
    const page = open(source);
    page.remove('urn:a');
    assert.equal(page.written(), indented(removeElementCascade(source, 3).document));
    assert.equal(page.dialog.open, true);
    assert.equal(page.find('dialog[data-role="root-dialog"] h2').textContent, 'Choose the root elements');
    assert.equal(
      page.find('[data-role="root-text"]').textContent,
      'The delete left sbom without a root element. Choose its root elements from the 3 elements that it contains. If you close this dialog, rootElement stays empty and the validation reports it under Model conformance.',
    );
    assert.deepEqual(page.listed(), ['software_File beta', 'software_File gamma', 'urn:elsewhere']);
    assert.equal(page.set.disabled, true);
    assert.equal(
      page.status(),
      'Deleted alpha. Removed it from the element and rootElement lists of 3 collections. The rootElement of 2 collections is empty now.',
    );
  });

  it('sets the chosen members as the roots, in a step of the history after the delete', () => {
    const source = sample();
    const page = open(source);
    page.remove('urn:a');
    const deleted = page.written();
    page.choose('urn:b', 'urn:c');
    assert.equal(page.set.disabled, false);
    page.click('button[data-role="root-set"]');
    assert.deepEqual(page.roots('urn:sbom'), ['urn:b', 'urn:c']);
    assert.deepEqual(Object.keys(graphOf(page.document())[1] ?? {}), ['type', 'spdxId', 'name', 'element', 'rootElement']);
    assert.equal(page.status(), 'Set the rootElement of sbom to 2 elements.');
    assert.equal(page.dialog.open, true);
    assert.match(page.find('[data-role="root-text"]').textContent ?? '', /^The delete left bundle without a root element\. Choose its root elements from the 1 elements that it contains\./);
    assert.deepEqual(page.listed(), ['software_File gamma']);
    assert.equal(page.set.disabled, true);
    page.choose('urn:c');
    page.click('button[data-role="root-set"]');
    assert.equal(page.dialog.open, false);
    assert.deepEqual(page.roots('urn:bundle'), ['urn:c']);
    assert.deepEqual(checkModelConformance(page.document()).filter((issue) => issue.key === 'rootElement'), []);
    page.click('button[data-role="undo"]');
    assert.deepEqual(page.roots('urn:bundle'), []);
    assert.deepEqual(page.roots('urn:sbom'), ['urn:b', 'urn:c']);
    page.click('button[data-role="undo"]');
    assert.equal(page.written(), deleted);
    page.click('button[data-role="undo"]');
    assert.equal(page.written(), indented(source));
    assert.equal(page.undo.disabled, true);
    assert.equal(page.dialog.open, false);
  });

  it('leaves rootElement empty when it is closed, and the model check reports it', () => {
    const source = sample();
    const page = open(source);
    page.remove('urn:a');
    const deleted = page.written();
    page.choose('urn:b');
    page.click('button[data-role="root-later"]');
    assert.equal(page.dialog.open, true);
    assert.match(page.find('[data-role="root-text"]').textContent ?? '', /^The delete left bundle /);
    assert.equal(page.set.disabled, true);
    page.dialog.close();
    assert.equal(page.dialog.open, false);
    assert.equal(page.written(), deleted);
    assert.deepEqual(page.roots('urn:sbom'), []);
    assert.deepEqual(page.roots('urn:bundle'), []);
    assert.deepEqual(page.modelIssues(), [
      'software_Sbom urn:sbom: rootElement is missing (the model requires at least 1)',
      'Bundle urn:bundle: rootElement is missing (the model requires at least 1)',
    ]);
    page.click('button[data-role="undo"]');
    assert.equal(page.written(), indented(source));
    assert.equal(page.undo.disabled, true);
  });

  // Today's page overwrites the inline element.
  it('refuses the roots of a collection that keeps an inline read-only one, and says so', { skip: process.env['PAGE'] !== 'kernel' }, () => {
    const inline = { type: 'security_Vulnerability', name: 'CVE-2026-0001' };
    const page = open(documentOf([{ type: 'Bundle', spdxId: 'urn:bundle', name: 'bundle', element: ['urn:a', 'urn:b'], rootElement: ['urn:a', inline] }, FILE('urn:a', 'alpha'), FILE('urn:b', 'beta')]));
    const source = page.written();
    page.remove('urn:a');
    const deleted = page.written();
    page.choose('urn:b');
    page.click('button[data-role="root-set"]');
    assert.equal(page.written(), deleted);
    assert.deepEqual(page.roots('urn:bundle'), [inline]);
    assert.equal(page.status(), 'Elements of the Security profile are read-only: the page does not change or delete them. It creates only security_Vulnerability');
    assert.equal(page.dialog.open, false);
    page.click('button[data-role="undo"]');
    assert.equal(page.written(), source);
    assert.equal(page.undo.disabled, true);
  });

  it('says so in the table view too, which hides the toolbar of the graph', { skip: process.env['PAGE'] !== 'kernel' }, () => {
    const inline = { type: 'security_Vulnerability', name: 'CVE-2026-0001' };
    const page = open(documentOf([{ type: 'Bundle', spdxId: 'urn:bundle', name: 'bundle', element: ['urn:a', 'urn:b'], rootElement: ['urn:a', inline] }, FILE('urn:a', 'alpha'), FILE('urn:b', 'beta')]));
    page.remove('urn:a');
    page.click('[data-role="table-view"]');
    page.choose('urn:b');
    page.click('button[data-role="root-set"]');
    assert.equal(page.find('[data-role="clip-status"]').textContent, 'Elements of the Security profile are read-only: the page does not change or delete them. It creates only security_Vulnerability');
  });

  it('stays closed when the collection keeps a root, or keeps no member', () => {
    const page = open(sample());
    page.remove('urn:b');
    assert.equal(page.dialog.open, false);
    assert.equal(page.status(), 'Deleted beta. Removed it from the element and rootElement lists of 2 collections.');
    page.remove('urn:sbom');
    assert.equal(page.dialog.open, true);
    assert.deepEqual(page.listed(), ['software_Package alpha']);
    page.dialog.close();
    const alone = open(documentOf([{ type: 'Bundle', spdxId: 'urn:bundle', element: ['urn:a'], rootElement: ['urn:a'] }, FILE('urn:a', 'alpha')]));
    alone.remove('urn:a');
    assert.equal(alone.dialog.open, false);
    assert.deepEqual(alone.roots('urn:bundle'), []);
    assert.deepEqual(alone.modelIssues(), []);
  });

  it('narrows a long list with the search, keeps what is chosen, and follows the language', () => {
    const many = Array.from({ length: ROOT_LIST_LIMIT + 5 }, (_, place) => FILE(`urn:more:${place}`, `file ${place}`));
    const page = open(sample(many));
    page.remove('urn:a');
    assert.equal(page.listed().length, ROOT_LIST_LIMIT + 1);
    assert.equal(page.listed().at(-1), 'and 8 more');
    page.choose('urn:b');
    page.search(`file ${ROOT_LIST_LIMIT + 4}`);
    assert.deepEqual(page.listed(), ['software_File beta', `software_File file ${ROOT_LIST_LIMIT + 4}`]);
    assert.equal(page.set.disabled, false);
    page.click('button[data-lang="ja"]');
    assert.equal(page.find('dialog[data-role="root-dialog"] h2').textContent, 'ルート要素を選ぶ');
    assert.match(page.find('[data-role="root-text"]').textContent ?? '', /^削除によって、sbom のルート要素がなくなりました。sbom に含まれる要素 308 件から、新しいルート要素を選んでください。/);
    assert.equal(page.set.textContent, 'rootElement に設定');
    assert.equal(page.find('button[data-role="root-later"]').textContent, '空のままにする');
    assert.deepEqual(page.listed(), ['software_File beta', `software_File file ${ROOT_LIST_LIMIT + 4}`]);
    page.click('button[data-role="root-set"]');
    assert.deepEqual(page.roots('urn:sbom'), ['urn:b']);
    assert.equal(page.status(), 'sbom の rootElement に 1 件の要素を設定しました。');
  });
});
