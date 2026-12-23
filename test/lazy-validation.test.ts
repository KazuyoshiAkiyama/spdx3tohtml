import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openPage, packagesSource } from './support/validating-page.ts';
import { indented } from './fixture.ts';

describe('a page that validates after it is shown', () => {
  const PACKAGES = 3000;
  const SOURCE = packagesSource(PACKAGES);

  it('shows the table first and never a result before the validation ends', (t) => {
    const page = openPage(SOURCE, t);
    const section = page.find('#validation');
    assert.equal(section.dataset['state'], 'pending');
    assert.equal(section.getAttribute('aria-busy'), 'true');
    assert.ok(page.root.querySelectorAll('tbody tr').length > 0, 'the rows are in the page');
    assert.equal(page.find('#validation [role="status"]').textContent, 'Validating');
    assert.equal(section.querySelector('progress'), null);
    assert.equal(section.querySelector('[data-role="schema-issues"], [data-role="model-issues"], ul, button'), null);
    assert.doesNotMatch(section.textContent ?? '', /matches the JSON Schema|Every element carries/);

    page.run(page.soon);
    assert.equal(section.dataset['state'], 'done');
    assert.equal(section.getAttribute('aria-busy'), 'false');
    assert.equal(section.querySelector('progress'), null);
    assert.match(page.find('#validation button[data-role="issue"]').textContent ?? '', new RegExp(`^/@graph/${PACKAGES + 2}/name must be string`));
    assert.match(page.find('#validation [role="status"]').textContent ?? '', /finished\. JSON Schema: [1-9]\d* issues\. Model conformance: 0 issues\./);
  });

  it('settles firstValidation when the validation ends, not before', async (t) => {
    const page = openPage(SOURCE, t);
    let settled = false;
    void page.firstValidation.then(() => (settled = true));
    await Promise.resolve();
    assert.equal(settled, false);
    page.run(page.soon);
    await page.firstValidation;
    assert.equal(page.find('#validation').dataset['state'], 'done');
  });

  it('lists the issues of the whole document once, at the indexes of the whole, after it validated in parts', (t) => {
    const root = JSON.parse(packagesSource(200));
    delete root['@context'];
    const graph = root['@graph'];
    for (const at of [2, 128]) graph[at] = { ...graph[at], name: 5 };
    for (const at of [64, 191]) delete graph[at].name;
    const page = openPage(JSON.stringify(root), t);
    page.run(page.soon);
    const texts = (list: string): (string | null)[] => [...page.root.querySelectorAll(`[data-role="${list}"] button`)].map((button) => button.textContent);
    const member = (at: number): string[] => [`/@graph/${at}/name must be string`, ...['type', 'spdxId', 'name', 'creationInfo'].map((key) => `/@graph/${at} must NOT have unevaluated properties: ${key}`)];
    assert.deepEqual(texts('schema-issues'), [...member(2), ...member(128), ...member(200 + 2), " must have required property '@context'"]);
    assert.deepEqual(texts('model-issues'), [62, 189].map((at) => `software_Package urn:p${at}: name is missing (the model requires at least 1)`));
  });

  async function save(page: ReturnType<typeof openPage>): Promise<string | undefined> {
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
      page.click('header button[data-role="save-json"]');
    } finally {
      URL.createObjectURL = create;
      proto.click = original;
    }
    const saved = await blobs[0]?.text();
    await Promise.resolve();
    return saved;
  }

  it('saves the same document before the validation ends, and says that the result was not known', async (t) => {
    const page = openPage(SOURCE, t);
    assert.equal(await save(page), indented(page.doc));
    assert.match(page.find('[data-role="save-notice-text"]').textContent ?? '', /saved before the validation finished/);
    page.run(page.soon);
    await Promise.resolve();
    assert.equal(page.find('[data-role="save-notice"]').hidden, true);
  });

  it('says nothing of the validation when it saves after the validation ends', async (t) => {
    const page = openPage(SOURCE, t);
    page.run(page.soon);
    assert.equal(await save(page), indented(page.doc));
    assert.doesNotMatch(page.find('[data-role="save-notice-text"]').textContent ?? '', /saved before the validation finished/);
    assert.equal(page.find('[data-role="save-notice"]').hidden, true);
  });
});

describe('a page that validates after it is shown', () => {
  const SOURCE = packagesSource(300);

  it('says that it prepares the graph, and draws it after that is painted', (t) => {
    const page = openPage(SOURCE, t);
    page.click('[data-role="page-graph"]');
    assert.equal(page.attached(), 0);
    assert.match(page.find('[data-role="graph-preparing"][role="status"]').textContent ?? '', /Preparing the graph/);
    page.run(page.frames);
    assert.equal(page.attached(), 1);
    assert.equal(page.root.querySelector('[data-role="graph-preparing"]'), null);
  });
});
