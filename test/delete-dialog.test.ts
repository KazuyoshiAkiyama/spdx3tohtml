import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mount } from '../src/app/mount.ts';
import { graphOf, parseDocument, serializeDocument, type SpdxDocument } from '../src/model/document.ts';
import { removeElementCascade } from '../src/model/edit.ts';

type Obj = Record<string, unknown>;

function documentOf(graph: Obj[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

const INFO: Obj = { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:agent'], specVersion: '3.0.1' };

// beta is named by a relationship, by the lists of the document, and by an
// annotation that a second annotation names in turn.
function sample(more: Obj[] = []): SpdxDocument {
  return documentOf([
    INFO,
    { type: 'Person', spdxId: 'urn:agent', creationInfo: '_:info', name: 'Ann' },
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', element: ['urn:a', 'urn:b', 'urn:r', 'urn:n', 'urn:n2'], rootElement: ['urn:a'] },
    { type: 'software_Package', spdxId: 'urn:a', creationInfo: '_:info', name: 'alpha' },
    { type: 'software_File', spdxId: 'urn:b', name: 'beta' },
    { type: 'Relationship', spdxId: 'urn:r', from: 'urn:a', to: ['urn:b'], relationshipType: 'contains' },
    { type: 'Annotation', spdxId: 'urn:n', annotationType: 'review', subject: 'urn:b', statement: 'first' },
    { type: 'Annotation', spdxId: 'urn:n2', annotationType: 'review', subject: 'urn:n', name: 'second note' },
    ...more,
  ]);
}

function open(source: SpdxDocument, confirm: (message: string) => boolean = () => true) {
  const document = globalThis.document;
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  const confirms: string[] = [];
  let onSelect: (index: number | null, origin: 'node' | 'edge' | 'canvas') => void = () => {};
  const mounted = mount({
    root,
    document: source,
    parts: { title: 'spdx3tohtml', css: '', js: '' },
    page: 'graph',
    mode: 'edit',
    searchDelay: 0,
    confirm: (message) => {
      confirms.push(message);
      return confirm(message);
    },
    attachGraph: (_container, _elements, _layout, select) => {
      onSelect = select;
      return { update() {}, show() {}, setBoxSelect() {}, destroy() {} };
    },
  });
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  // The DOM of the tests has no modal dialog.
  for (const dialog of root.querySelectorAll('dialog')) {
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new view.Event('close'));
    };
    Object.defineProperty(dialog, 'open', { get: () => dialog.hasAttribute('open') });
  }
  const click = (selector: string): void => {
    find(selector).dispatchEvent(new view.Event('click', { bubbles: true }));
  };
  const at = (id: string): number => graphOf(mounted.getDocument()).findIndex((obj) => obj['spdxId'] === id || obj['@id'] === id);
  return {
    root,
    find,
    click,
    confirms,
    at,
    written: (): string => serializeDocument(mounted.getDocument()),
    // Selects an object and presses the delete button of the inspector.
    remove(id: string): void {
      onSelect(at(id), 'node');
      click('button[data-role="delete-object"]');
    },
    select(id: string): void {
      onSelect(at(id), 'node');
    },
    dialog: find<HTMLDialogElement>('dialog[data-role="cascade-dialog"]'),
    status: (): string => find('[data-role="bulk-status"]').textContent ?? '',
    items: (): string[] => [...root.querySelectorAll('[data-role="cascade-list"] li')].map((item) => item.textContent ?? ''),
  };
}

describe('the dialog of a delete that other objects name', () => {
  it('opens with the objects that name the object, and deletes nothing until it is answered', () => {
    const source = sample();
    const page = open(source);
    page.remove('urn:b');
    assert.equal(page.dialog.open, true);
    assert.deepEqual(page.confirms, []);
    assert.equal(page.written(), serializeDocument(source));
    assert.equal(page.find('dialog[data-role="cascade-dialog"] h2').textContent, 'Delete beta');
    assert.equal(
      page.find('[data-role="cascade-text"]').textContent,
      '2 other objects name it in a property. A delete of beta alone leaves them with a reference to nothing. Deleting this object removes 1 relationships and changes 0. The element and rootElement lists of 1 collections lose it.',
    );
    // The type, the name or else the identifier, and the property.
    assert.deepEqual(page.items(), ['Annotation urn:n subject', 'Annotation second note subject']);
    assert.equal(page.find('[data-role="cascade-total"]').textContent, 'With them, the delete removes 4 objects in all.');
    assert.equal(page.find('button[data-role="cascade-all"]').textContent, 'Delete them too');
    assert.equal(page.find('button[data-role="cascade-keep"]').textContent, 'Delete and leave the references');
    page.click('button[data-role="cascade-cancel"]');
    assert.equal(page.dialog.open, false);
    assert.equal(page.written(), serializeDocument(source));
    assert.equal(page.find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
  });

  it('deletes the objects that name it too, in one step of the history', () => {
    const source = sample();
    const page = open(source);
    page.remove('urn:b');
    page.click('button[data-role="cascade-all"]');
    assert.equal(page.dialog.open, false);
    assert.equal(page.written(), serializeDocument(removeElementCascade(source, 4, true).document));
    assert.deepEqual(graphOf(parseDocument(page.written())).map((obj) => obj['spdxId'] ?? obj['@id']), ['_:info', 'urn:agent', 'urn:doc', 'urn:a']);
    assert.equal(
      page.status(),
      'Deleted beta. Also deleted 2 objects that named it. Removed 1 relationships and changed 0. Took it out of the element and rootElement lists of 1 collections.',
    );
    page.click('button[data-role="undo"]');
    assert.equal(page.written(), serializeDocument(source));
    assert.equal(page.find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
    page.click('button[data-role="redo"]');
    assert.equal(page.at('urn:n2'), -1);
  });

  it('deletes the one object and leaves the references, as a delete did before', () => {
    const source = sample();
    const page = open(source);
    page.remove('urn:b');
    page.click('button[data-role="cascade-keep"]');
    assert.equal(page.dialog.open, false);
    assert.equal(page.written(), serializeDocument(removeElementCascade(source, 4).document));
    assert.equal(graphOf(parseDocument(page.written()))[page.at('urn:n')]?.['subject'], 'urn:b');
    assert.equal(
      page.status(),
      'Deleted beta. Removed 1 relationships and changed 0. Took it out of the element and rootElement lists of 1 collections. 1 properties of other objects name it and stay as they are.',
    );
    page.click('button[data-role="undo"]');
    assert.equal(page.written(), serializeDocument(source));
  });

  it('stays closed when no other object names the object in a property', () => {
    const source = sample();
    const page = open(source);
    // A relationship goes with alpha: the page asks as before, and no dialog opens.
    page.remove('urn:a');
    assert.equal(page.dialog.open, false);
    assert.deepEqual(page.confirms, ['Delete alpha. This also removes 1 relationships and changes 0. The element and rootElement lists of 1 collections lose it.']);
    assert.equal(page.at('urn:a'), -1);
    // Nothing hangs on the second annotation: it goes at once.
    page.remove('urn:n2');
    assert.equal(page.dialog.open, false);
    assert.equal(page.confirms.length, 1);
    assert.equal(page.at('urn:n2'), -1);
    // A declined question deletes nothing.
    const declined = open(source, () => false);
    declined.remove('urn:a');
    assert.equal(declined.written(), serializeDocument(source));
  });

  it('asks about a CreationInfo as about any other object', () => {
    const source = sample();
    const page = open(source);
    page.select('_:info');
    assert.equal(
      page.find('#inspector [data-role="reference-warning"]').textContent,
      '2 properties of other objects name it. The delete asks whether to delete those objects too.',
    );
    page.click('button[data-role="delete-object"]');
    assert.equal(page.dialog.open, true);
    // alpha goes with the CreationInfo, the relationship with alpha, and so on down the chain.
    assert.deepEqual(page.items(), ['Person Ann creationInfo', 'software_Package alpha creationInfo']);
    page.click('button[data-role="cascade-all"]');
    assert.equal(page.written(), serializeDocument(removeElementCascade(source, 0, true).document));
    assert.equal(page.at('urn:agent'), -1);
    assert.equal(page.at('urn:a'), -1);
    assert.equal(page.at('urn:r'), -1);
    assert.notEqual(page.at('urn:b'), -1);
  });

  it('lists twenty objects and counts the rest, and follows the language', () => {
    const notes = Array.from({ length: 25 }, (_, place): Obj => ({ type: 'Annotation', spdxId: `urn:more:${place}`, annotationType: 'review', subject: 'urn:b' }));
    const page = open(sample(notes));
    page.remove('urn:b');
    const items = page.items();
    assert.equal(items.length, 21);
    assert.equal(items.at(-1), 'and 7 more');
    page.click('button[data-lang="ja"]');
    assert.equal(page.find('dialog[data-role="cascade-dialog"] h2').textContent, 'beta を削除');
    assert.match(page.find('[data-role="cascade-text"]').textContent ?? '', /^他のオブジェクト 27 件が、Property でこのオブジェクトを指しています。beta だけを削除すると、その参照は指す先を失います。/);
    assert.equal(page.items().at(-1), 'ほか 7 件');
    assert.equal(page.find('[data-role="cascade-total"]').textContent, '参照元も削除すると、合わせて 29 件のオブジェクトを削除します。');
    assert.equal(page.find('button[data-role="cascade-all"]').textContent, '参照元も一緒に削除');
    assert.equal(page.find('button[data-role="cascade-keep"]').textContent, '参照だけ残して削除');
    assert.equal(page.find('button[data-role="cascade-cancel"]').textContent, 'キャンセル');
    page.click('button[data-role="cascade-all"]');
    assert.match(page.status(), /^beta を削除しました。 このオブジェクトを指していたオブジェクト 27 件も削除しました。/);
  });
});
