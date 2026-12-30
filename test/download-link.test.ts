import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mount, type MountOptions } from './support/mount.ts';
import { resolveLayout } from '../src/config/columns.ts';
import { parseDocument } from '../src/model/document.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

const PLAIN = ['NOASSERTION', 'NONE', '', 'example.org/a.tgz', '//example.org/a', 'git+https://example.org/a.git@v1', 'ftp://example.org/a', 'javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'https:example.org', 'https://', 'http:///x', 'https://exa mple.org/a', 'https://example.org/a b', 'https://example.org/‮gpj.exe', 'https://good.example\\@evil.example/', 'see https://example.org/a'];

const FIELDS = [
  { id: 'download', field: 'downloadLocation', key: 'software_downloadLocation' },
  { id: 'homePage', field: 'homePage', key: 'software_homePage' },
] as const;

function open(key: string, location: string, options: Partial<MountOptions> = {}, type = 'software_Package') {
  const document = globalThis.document;
  const view = document.defaultView;
  assert.ok(view);
  const root = freshRoot();
  mount({
    root,
    document: parseDocument(JSON.stringify({ '@context': 'c', '@graph': [{ type, spdxId: 'urn:p', name: 'p', [key]: location }] })),
    parts: pageParts(),
    searchDelay: 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: () => fakeGraph(),
    ...options,
  });
  const click = (target: Element | null | undefined, detail = 0, ctrlKey = false): boolean => {
    assert.ok(target);
    const event = new view.Event('click', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'detail', { value: detail });
    Object.defineProperty(event, 'ctrlKey', { value: ctrlKey });
    target.dispatchEvent(event);
    return !event.defaultPrevented;
  };
  const links = (scope: string): HTMLAnchorElement[] => [...root.querySelectorAll<HTMLAnchorElement>(`${scope} a`)];
  return { root, click, links };
}

for (const { id, field, key } of FIELDS) describe(`the ${field} of a package`, () => {
  const ADDRESS = 'https://example.org/p-1.0.tgz';

  it('is a link with safe attributes in the table cell and in the details', () => {
    const page = open(key, ADDRESS);
    page.click(page.root.querySelector(ROW));
    for (const scope of [cellSelector(id), '#details-panel']) {
      const [link, ...more] = page.links(scope);
      assert.deepEqual([link?.textContent, link?.getAttribute('href'), link?.getAttribute('target'), link?.getAttribute('rel'), more.length], [ADDRESS, ADDRESS, '_blank', 'noopener noreferrer', 0], scope);
    }
    const odd = open(key, 'HTTPS://Example.org/p-1.0.tgz?x=1#y');
    assert.equal(odd.links(cellSelector(id))[0]?.getAttribute('href'), 'https://example.org/p-1.0.tgz?x=1#y');
  });

  it('stays plain text in both places when it is not a web address', () => {
    for (const value of PLAIN) {
      const page = open(key, value);
      page.click(page.root.querySelector(ROW));
      assert.equal(page.links('').length, 0, value);
      assert.equal(page.root.querySelector(cellSelector(id))?.textContent, value);
      assert.equal(page.root.querySelector<HTMLTextAreaElement>(`#details-panel textarea[data-key="${key}"]`)?.value, value);
    }
  });

  it('keeps its field in Edit, with the link under it', () => {
    const page = open(key, ADDRESS, { mode: 'edit' });
    page.click(page.root.querySelector(ROW));
    assert.equal(page.root.querySelector<HTMLTextAreaElement>(`#details-panel textarea[data-key="${key}"]`)?.value, ADDRESS);
    assert.equal(page.links('#details-panel').length, 1);
  });

  it('opens on a click or the Enter key in View, and in Edit leaves a plain click to the cell', () => {
    const viewPage = open(key, ADDRESS);
    const link = viewPage.links('.tabulator-tableholder')[0];
    assert.deepEqual([viewPage.click(link, 1), viewPage.click(link, 2), viewPage.click(link, 0)], [true, false, true]);
    const editPage = open(key, ADDRESS, { mode: 'edit' });
    const held = editPage.links('.tabulator-tableholder')[0];
    assert.deepEqual([editPage.click(held, 1), editPage.click(held, 1, true), editPage.click(held, 0)], [false, true, true]);
  });

  it('is a link in a column that a configuration adds to another table', () => {
    const layout = resolveLayout({ version: 1, tables: { other: { columns: { name: {}, [field]: {} } } } });
    const page = open(key, ADDRESS, { layout }, 'dataset_DatasetPackage');
    page.click(page.root.querySelector('button[data-tab="other"]'));
    assert.equal(page.links('.tabulator-tableholder').length, 1);
  });
});
