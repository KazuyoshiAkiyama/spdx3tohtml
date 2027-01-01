import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ClipboardApi } from '../src/app/clipboard.ts';
import type { ConnectHooks } from '../src/app/graph-binding.ts';
import { mount } from './support/mount.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { indented } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, openableDialogs, pageParts, question, finder } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';
import { removeElementCascade } from './today/edit.ts';

type Obj = Record<string, unknown>;

function documentOf(graph: Obj[]): SpdxDocument {
  return parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph }));
}

const INFO: Obj = { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:agent'], specVersion: '3.0.1' };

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

function open(source: SpdxDocument, clipboard?: ClipboardApi) {
  const document = globalThis.document;
  const root = freshRoot();
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  let onSelect: (index: number | null, origin: 'node' | 'edge' | 'background') => void = () => {};
  let hooks: ConnectHooks | undefined;
  const mounted = mount({
    root,
    document: source,
    parts: pageParts(),
    page: 'graph',
    mode: 'edit',
    searchDelay: 0,
    ...(clipboard ? { clipboard } : {}),
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: (_container, select, _box, _wheel, connect) => {
      onSelect = select;
      hooks = connect;
      return fakeGraph();
    },
  });
  const find = finder(root);
  openableDialogs(root);
  const click = (target: string | Element): void => {
    (typeof target === 'string' ? find(target) : target).dispatchEvent(new view.Event('click', { bubbles: true }));
  };
  const at = (id: string): number => graphOf(mounted.getDocument()).findIndex((obj) => obj['spdxId'] === id || obj['@id'] === id);
  return {
    root,
    find,
    click,
    asked: (): string | null => question(root),
    at,
    written: (): string => indented(mounted.getDocument()),
    remove(id: string): void {
      onSelect(at(id), 'node');
      click('button[data-role="delete-object"]');
    },
    select(id: string): void {
      onSelect(at(id), 'node');
    },
    connect(from: string, to: string): void {
      assert.ok(hooks);
      hooks.complete(at(from), at(to), { x: 1, y: 1 });
      click('[data-role="connect-type"]');
    },
    dialog: find<HTMLDialogElement>('dialog[data-role="cascade-dialog"]'),
    status: (): string => find('[data-role="bulk-status"]').textContent ?? '',
    items: (): string[] => [...root.querySelectorAll('[data-role="cascade-list"] li')].map((item) => item.textContent ?? ''),
  };
}

describe('the dialog of a delete that other objects name', () => {
  it('leaves the report of the delete on the screen after a Redo with nothing to redo', () => {
    const page = open(sample());
    page.remove('urn:b');
    page.click('button[data-role="cascade-keep"]');
    const said = page.status();
    assert.match(said, /^Deleted beta/);
    page.root.dispatchEvent(Object.assign(new (page.root.ownerDocument.defaultView as Window & typeof globalThis).Event('keydown', { bubbles: true, cancelable: true }), { key: 'y', ctrlKey: true }));
    assert.equal(page.status(), said);
  });

  it('opens with the objects that name the object, and deletes nothing until it is answered', () => {
    const source = sample();
    const page = open(source);
    page.remove('urn:b');
    assert.equal(page.dialog.open, true);
    assert.equal(page.asked(), null);
    assert.equal(page.written(), indented(source));
    assert.equal(page.find('dialog[data-role="cascade-dialog"] h2').textContent, 'Delete beta');
    assert.equal(
      page.find('[data-role="cascade-text"]').textContent,
      '2 other objects refer to it in a property. If you delete only beta, those references point to an object that does not exist. Deleting this object also deletes 1 relationships and changes 0. It is also removed from the element and rootElement lists of 1 collections.',
    );
    assert.deepEqual(page.items(), ['Annotation urn:n subject', 'Annotation second note subject']);
    assert.equal(page.find('[data-role="cascade-total"]').textContent, 'If you delete them too, 4 objects are deleted in total.');
    assert.equal(page.find('button[data-role="cascade-all"]').textContent, 'Delete them too');
    assert.equal(page.find('button[data-role="cascade-keep"]').textContent, 'Delete and leave the references');
    page.click('button[data-role="cascade-cancel"]');
    assert.equal(page.dialog.open, false);
    assert.equal(page.written(), indented(source));
    assert.equal(page.find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
  });

  it('deletes the objects that name it too, in one step of the history', () => {
    const source = sample();
    const page = open(source);
    page.remove('urn:b');
    page.click('button[data-role="cascade-all"]');
    assert.equal(page.dialog.open, false);
    assert.equal(page.written(), indented(removeElementCascade(source, 4, true).document));
    assert.deepEqual(graphOf(parseDocument(page.written())).map((obj) => obj['spdxId'] ?? obj['@id']), ['_:info', 'urn:agent', 'urn:doc', 'urn:a']);
    assert.equal(
      page.status(),
      'Deleted beta. Also deleted 2 objects that referred to it. Also deleted 1 relationships and changed 0. Removed it from the element and rootElement lists of 1 collections.',
    );
    page.click('button[data-role="undo"]');
    assert.equal(page.written(), indented(source));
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
    assert.equal(page.written(), indented(removeElementCascade(source, 4).document));
    assert.equal(graphOf(parseDocument(page.written()))[page.at('urn:n')]?.['subject'], 'urn:b');
    assert.equal(
      page.status(),
      'Deleted beta. Also deleted 1 relationships and changed 0. Removed it from the element and rootElement lists of 1 collections. 1 properties of other objects refer to it and do not change.',
    );
    page.click('button[data-role="undo"]');
    assert.equal(page.written(), indented(source));
  });

  it('stays closed when no other object names the object in a property', () => {
    const source = sample();
    const page = open(source);
    // The last element goes first, because the graph names an element by a number that a removal does not move.
    page.remove('urn:n2');
    assert.equal(page.dialog.open, false);
    assert.equal(page.asked(), null);
    assert.equal(page.at('urn:n2'), -1);
    page.remove('urn:a');
    assert.equal(page.dialog.open, false);
    assert.equal(page.asked(), 'Deleting this object also deletes 1 relationships and changes 0. It is also removed from the element and rootElement lists of 1 collections.');
    page.click('[data-role="confirm-yes"]');
    assert.equal(page.at('urn:a'), -1);
    const declined = open(source);
    declined.remove('urn:a');
    declined.click('[data-role="confirm-cancel"]');
    assert.equal(declined.written(), indented(source));
  });

  it('deletes nothing when the document changed while it asked', async () => {
    const source = sample();
    let copied = '';
    let grant: (text: string) => void = () => {};
    const page = open(source, { writeText: async (text) => void (copied = text), readText: () => new Promise((resolve) => void (grant = resolve)) });
    page.select('urn:b');
    page.click('[data-role="graph-copy"]');
    await new Promise((resolve) => setTimeout(resolve, 0));
    page.click('[data-role="graph-paste"]');
    page.remove('urn:a');
    assert.notEqual(page.asked(), null);
    grant(copied);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const pasted = page.written();
    assert.notEqual(pasted, indented(source));
    page.select('urn:a');
    page.click('[data-role="confirm-yes"]');
    assert.equal(page.asked(), null);
    assert.equal(page.written(), pasted);
  });

  it('deletes nothing when the selection moved while it asked', () => {
    const source = sample();
    const page = open(source);
    page.remove('urn:a');
    assert.notEqual(page.asked(), null);
    page.select('urn:b');
    page.click('[data-role="confirm-yes"]');
    assert.equal(page.asked(), null);
    assert.equal(page.written(), indented(source));
  });

  it('asks about a CreationInfo as about any other object', () => {
    const source = sample();
    const page = open(source);
    page.select('_:info');
    assert.equal(
      page.find('#details-panel [data-role="reference-warning"]').textContent,
      '2 properties of other objects refer to it. A dialog asks whether to delete those objects too.',
    );
    page.click('button[data-role="delete-object"]');
    assert.equal(page.dialog.open, true);
    assert.deepEqual(page.items(), ['Person Ann creationInfo', 'software_Package alpha creationInfo']);
    page.click('button[data-role="cascade-all"]');
    assert.equal(page.written(), indented(removeElementCascade(source, 0, true).document));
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
    assert.match(page.find('[data-role="cascade-text"]').textContent ?? '', /^他のオブジェクト 27 件が、プロパティでこのオブジェクトを参照しています。beta だけを削除すると、参照先のない参照が残ります。/);
    assert.equal(page.items().at(-1), 'ほか 7 件');
    assert.equal(page.find('[data-role="cascade-total"]').textContent, '参照元も削除すると、合わせて 29 件のオブジェクトを削除します。');
    assert.equal(page.find('button[data-role="cascade-all"]').textContent, '参照元も一緒に削除');
    assert.equal(page.find('button[data-role="cascade-keep"]').textContent, '参照だけ残して削除');
    assert.equal(page.find('button[data-role="cascade-cancel"]').textContent, 'キャンセル');
    page.click('button[data-role="cascade-all"]');
    assert.match(page.status(), /^beta を削除しました。 このオブジェクトを参照していたオブジェクト 27 件も削除しました。/);
  });

  it('removes a relationship that names a removed relationship, and takes the object out of one that names another', () => {
    const page = open(sample([
      { type: 'Annotation', spdxId: 'urn:n3', annotationType: 'review', subject: 'urn:r' },
      { type: 'Relationship', spdxId: 'urn:r2', from: 'urn:agent', to: ['urn:r'], relationshipType: 'delegatedTo' },
      { type: 'Relationship', spdxId: 'urn:r3', from: 'urn:agent', to: ['urn:r', 'urn:b'], relationshipType: 'other' },
      { type: 'security_Vulnerability', spdxId: 'urn:v', name: 'CVE-1' },
      { type: 'security_VexAffectedVulnAssessmentRelationship', spdxId: 'urn:s', from: 'urn:v', to: ['urn:b', 'urn:a'], relationshipType: 'affects' },
      { type: 'Relationship', spdxId: 'urn:r8', from: 'urn:agent', to: [{ type: 'software_File', spdxId: 'urn:b', name: 'inline beta' }], relationshipType: 'other' },
    ]));
    page.remove('urn:b');
    page.click('button[data-role="cascade-keep"]');
    assert.equal(
      page.status(),
      'Deleted beta. Also deleted 3 relationships and changed 1. Removed it from the element and rootElement lists of 1 collections. 2 properties of other objects refer to it and do not change.',
    );
    assert.deepEqual(['urn:r', 'urn:r2', 'urn:r3'].map(page.at), [-1, -1, -1]);
    const graph = graphOf(parseDocument(page.written()));
    assert.deepEqual(graph[page.at('urn:s')]?.['to'], ['urn:a']);
    assert.deepEqual(Object.keys(graph[page.at('urn:s')] ?? {}), ['type', 'spdxId', 'from', 'to', 'relationshipType']);
    assert.equal(graph[page.at('urn:n3')]?.['subject'], 'urn:r');
    assert.equal(JSON.stringify(graph[page.at('urn:r8')]?.['to']), '[{"type":"software_File","spdxId":"urn:b","name":"inline beta"}]');
  });

  it('says that a complete list of targets is incomplete without the object, in the same step of the history', () => {
    const complete = (spdxId: string, from: string[], to: string[]): Obj => ({ type: 'Relationship', spdxId, from, to, relationshipType: 'dependsOn', completeness: 'complete' });
    const page = open(sample([complete('urn:short', ['urn:agent'], ['urn:a', 'urn:b']), complete('urn:from', ['urn:agent', 'urn:b'], ['urn:a']), complete('urn:other', ['urn:agent'], ['urn:a'])]));
    const stated = (): unknown[] => ['urn:short', 'urn:from', 'urn:other'].map((id) => graphOf(parseDocument(page.written()))[page.at(id)]?.['completeness']);
    page.remove('urn:b');
    page.click('button[data-role="cascade-keep"]');
    assert.deepEqual(stated(), ['incomplete', 'complete', 'complete']);
    page.click('[data-role="undo"]');
    assert.deepEqual(stated(), ['complete', 'complete', 'complete']);
  });

  it('names every property of an object that names it, and counts no relationship that goes with the set as changed', () => {
    const page = open(sample([
      { type: 'software_Package', spdxId: 'urn:c', name: 'gamma', suppliedBy: 'urn:b', originatedBy: ['urn:b'] },
      { type: 'Relationship', spdxId: 'urn:r7', from: 'urn:agent', to: ['urn:b', 'urn:a'], relationshipType: 'other', originatedBy: ['urn:n'] },
    ]));
    page.remove('urn:b');
    assert.deepEqual(page.items(), ['Annotation urn:n subject', 'Annotation second note subject', 'software_Package gamma suppliedBy, originatedBy', 'Relationship urn:r7 originatedBy']);
    page.click('button[data-role="cascade-all"]');
    assert.equal(
      page.status(),
      'Deleted beta. Also deleted 4 objects that referred to it. Also deleted 1 relationships and changed 0. Removed it from the element and rootElement lists of 1 collections.',
    );
  });

  it('leaves every reference alone while another object has the same identifier', () => {
    const page = open(sample([{ type: 'software_File', spdxId: 'urn:b', name: 'beta again' }]));
    page.remove('urn:b');
    assert.equal(page.dialog.open, false);
    assert.equal(page.asked(), null);
    assert.equal(page.status(), 'Deleted beta.');
    const graph = graphOf(parseDocument(page.written()));
    assert.deepEqual(graph.map((obj) => obj['name'] ?? obj['spdxId'] ?? obj['@id']), ['_:info', 'Ann', 'doc', 'alpha', 'urn:r', 'urn:n', 'second note', 'beta again']);
    assert.deepEqual(graph[page.at('urn:doc')]?.['element'], ['urn:a', 'urn:b', 'urn:r', 'urn:n', 'urn:n2']);
    assert.deepEqual(graph[page.at('urn:r')]?.['to'], ['urn:b']);
  });

  it('lists each created object at the end of the element list of the SpdxDocument, and declares its profile', () => {
    const page = open(sample());
    const holder = (): Record<string, unknown> => graphOf(parseDocument(page.written()))[page.at('urn:doc')] ?? {};
    page.click('[data-role="palette-type"][data-type="Person"]');
    assert.equal(Object.hasOwn(holder(), 'profileConformance'), false);
    page.click('[data-role="palette-type"][data-type="software_Package"]');
    page.connect('urn:agent', 'urn:a');
    page.click('button[data-role="table-view"]');
    const alpha = [...page.root.querySelectorAll(ROW)].find((row) => row.textContent?.includes('alpha'));
    assert.ok(alpha);
    page.click(alpha);
    page.click('button[data-role="graph-view"]');
    page.click('button[data-role="bulk"]');
    page.find<HTMLOptionElement>('select[data-role="bulk-target"] option[title="urn:b"]').selected = true;
    page.find<HTMLOptionElement>('select[data-role="bulk-direction"] option[value="in"]').selected = true;
    page.click('button[data-role="bulk-apply"]');
    const made = graphOf(parseDocument(page.written())).slice(-4);
    assert.deepEqual([made[3]?.['from'], made[3]?.['to']], ['urn:b', ['urn:a']]);
    assert.deepEqual(holder()['element'], ['urn:a', 'urn:b', 'urn:r', 'urn:n', 'urn:n2', ...made.map((obj) => obj['spdxId'])]);
    assert.deepEqual(holder()['profileConformance'], ['core', 'software']);
    assert.deepEqual(Object.keys(holder()), ['type', 'spdxId', 'name', 'element', 'rootElement', 'profileConformance']);
  });
});
