import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openPage, packagesSource } from './support/validating-page.ts';
import { indented } from './fixture.ts';
import { openableDialogs } from './support/page.ts';
import { cellSelector, ROW } from './support/table-page.ts';

describe('a page that validates after it is shown', () => {
  const PACKAGES = 3000;
  const SOURCE = packagesSource(PACKAGES);

  it('shows the table first and never a result before the validation ends', (t) => {
    const page = openPage(SOURCE, t);
    const section = page.find('#validation');
    assert.equal(page.loaded(), 0, 'the validator waits until the rows are painted');
    page.run(page.frames);
    assert.equal(page.loaded(), 1);
    assert.equal(section.dataset['state'], 'pending');
    assert.equal(section.getAttribute('aria-busy'), 'true');
    assert.ok(page.root.querySelectorAll(ROW).length > 0, 'the rows are in the page');
    assert.equal(page.find('#validation [role="status"]').textContent, 'Validating');
    assert.equal(section.querySelector('progress'), null);
    assert.equal(section.querySelector('[data-role="schema-issues"], [data-role="model-issues"], ul, button'), null);
    assert.doesNotMatch(section.textContent ?? '', /matches the JSON Schema|Every object has/);

    page.run(page.soon);
    assert.equal(section.dataset['state'], 'done');
    assert.equal(section.getAttribute('aria-busy'), 'false');
    assert.equal(section.querySelector('progress'), null);
    assert.match(page.find('#validation button[data-role="issue"]').textContent ?? '', new RegExp(`^/@graph/${PACKAGES + 2}/name must be string`));
    assert.match(page.find('#validation [role="status"]').textContent ?? '', /finished\. JSON Schema: [1-9]\d* issues\. Model conformance: 0 issues\./);
  });

  it('lists the issues of the whole document once, at the indexes of the whole, after it validated in parts', (t) => {
    const root = JSON.parse(packagesSource(200));
    delete root['@context'];
    const graph = root['@graph'];
    for (const at of [2, 128]) graph[at] = { ...graph[at], name: 5 };
    for (const at of [64, 191]) delete graph[at].name;
    const page = openPage(JSON.stringify(root), t);
    page.run(page.frames);
    page.run(page.soon);
    const texts = (list: string): (string | null)[] => [...page.root.querySelectorAll(`[data-role="${list}"] button`)].map((button) => button.textContent);
    const member = (at: number): string[] => [`/@graph/${at}/name must be string`, ...['type', 'spdxId', 'name', 'creationInfo'].map((key) => `/@graph/${at} must NOT have unevaluated properties: ${key}`)];
    assert.deepEqual(texts('schema-issues'), [...member(2), ...member(128), ...member(200 + 2), " must have required property '@context'"]);
    assert.deepEqual(texts('model-issues'), [62, 189].map((at) => `software_Package urn:p${at}: name is missing (the model requires at least 1)`));
  });

  it('keeps the page of the table and the focus when the result arrives after a page turn', (t) => {
    const root = JSON.parse(packagesSource(2100));
    // A package leads the graph, so a result that showed the first element would turn the table back to page 1.
    root['@graph'].push(...root['@graph'].splice(0, 2));
    const page = openPage(JSON.stringify(root), t);
    page.run(page.frames);
    // linkedom's focus() and blur() only send events and never move activeElement, so these two track the focus.
    let focused: HTMLElement | null = null;
    t.mock.method(globalThis.HTMLElement.prototype, 'focus', function focus(this: HTMLElement) {
      focused = this;
    });
    t.mock.method(globalThis.HTMLElement.prototype, 'blur', () => {
      focused = null;
    });
    const owner = page.root.ownerDocument;
    Object.defineProperty(owner, 'activeElement', { configurable: true, get: () => (focused?.isConnected === true ? focused : owner.body) });
    t.after(() => Reflect.deleteProperty(owner, 'activeElement'));
    const next = page.find('button[data-role="page-next"]');
    const shown = (): (string | null | undefined)[] => [page.find<HTMLInputElement>('input[data-role="page-number"]').value, page.find(`.tabulator-tableholder ${cellSelector('name')}`).textContent, page.find('#validation').dataset['state']];
    next.focus();
    page.click('button[data-role="page-next"]');
    assert.deepEqual(shown(), ['2', 'p1000', 'pending']);
    assert.ok(page.soon.length > 0, 'the validation waits for its next slice');

    page.run(page.soon);
    assert.deepEqual(shown(), ['2', 'p1000', 'done']);
    assert.equal(owner.activeElement, next);
  });

  it('starts again after an edit and drops the run before it, and knows the result of a version again', (t) => {
    const root = JSON.parse(packagesSource(PACKAGES));
    root['@graph'].splice(2, 0, root['@graph'].pop());
    const page = openPage(JSON.stringify(root), t, { mode: 'edit' });
    openableDialogs(page.root);
    const shown = (): unknown[] => [page.find('#validation').dataset['state'], page.root.querySelectorAll('#validation button[data-role="issue"]').length > 0, page.loaded()];
    page.run(page.frames);
    assert.deepEqual(shown(), ['pending', false, 1]);
    page.click(ROW);
    page.click('button[data-role="delete-object"]');
    page.click('button[data-role="confirm-yes"]');
    assert.deepEqual(shown(), ['pending', false, 2]);
    page.run(page.soon);
    assert.deepEqual(shown(), ['done', false, 2]);
    page.click('button[data-role="undo"]');
    assert.deepEqual(shown(), ['pending', false, 3]);
    page.run(page.soon);
    assert.deepEqual(shown(), ['done', true, 3]);
    page.click('button[data-role="redo"]');
    assert.deepEqual([...shown(), page.soon.length], ['done', false, 3, 0]);
  });

  async function exportFile(page: ReturnType<typeof openPage>): Promise<string | undefined> {
    const blobs: Blob[] = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob: Blob): string => {
      blobs.push(blob);
      return 'blob:test';
    };
    const proto: { click(this: HTMLAnchorElement): void } = Object.getPrototypeOf(globalThis.document.createElement('a'));
    const original = proto.click;
    proto.click = () => {};
    try {
      page.click('header button[data-role="export-json"]');
    } finally {
      URL.createObjectURL = create;
      proto.click = original;
    }
    const exported = await blobs[0]?.text();
    await Promise.resolve();
    return exported;
  }

  it('exports the same document before the validation ends, and says that the result was not known', async (t) => {
    const page = openPage(SOURCE, t);
    page.run(page.frames);
    assert.equal(await exportFile(page), indented(page.doc));
    assert.match(page.find('[data-role="export-notice-text"]').textContent ?? '', /exported before the validation finished/);
    page.run(page.soon);
    await Promise.resolve();
    assert.equal(page.find('[data-role="export-notice"]').hidden, true);
  });

  it('says nothing of the validation when it exports after the validation ends', async (t) => {
    const page = openPage(SOURCE, t);
    page.run(page.frames);
    page.run(page.soon);
    assert.equal(await exportFile(page), indented(page.doc));
    assert.doesNotMatch(page.find('[data-role="export-notice-text"]').textContent ?? '', /exported before the validation finished/);
    assert.equal(page.find('[data-role="export-notice"]').hidden, true);
  });
});

describe('a page that validates after it is shown', () => {
  const SOURCE = packagesSource(300);

  it('says that it prepares the graph, and draws it after that is painted', (t) => {
    const page = openPage(SOURCE, t);
    page.click('[data-role="graph-view"]');
    assert.equal(page.attached(), 0);
    assert.match(page.find('[data-role="graph-preparing"][role="status"]').textContent ?? '', /Preparing the graph/);
    page.run(page.frames);
    assert.equal(page.attached(), 1);
    assert.equal(page.root.querySelector('[data-role="graph-preparing"]'), null);
  });

  it('shows the counts of the graph that it draws after the notice', (t) => {
    const page = openPage(SOURCE, t);
    page.click('[data-role="graph-view"]');
    page.run(page.frames);
    assert.match(page.find('[data-role="counts"]').textContent ?? '', /^Nodes [1-9]/);
  });
});
