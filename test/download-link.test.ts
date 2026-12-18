import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mount, type MountOptions } from '../src/app/mount.ts';
import { resolveLayout } from '../src/config/columns.ts';
import { parseDocument } from '../src/model/document.ts';
import { webAddress } from '../src/model/web-address.ts';
import { noticesJson } from './fixture.ts';

const PLAIN = ['NOASSERTION', 'NONE', '', 'example.org/a.tgz', '//example.org/a', 'git+https://example.org/a.git@v1', 'ftp://example.org/a', 'javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'https:example.org', 'https://', 'http:///x', 'https://exa mple.org/a', 'https://example.org/a b', 'https://example.org/‮gpj.exe', 'https://good.example\\@evil.example/', 'see https://example.org/a'];

function open(location: string, options: Partial<MountOptions> = {}, type = 'software_Package') {
  const document = globalThis.document;
  const view = document.defaultView;
  assert.ok(view);
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  mount({
    root,
    document: parseDocument(JSON.stringify({ '@context': 'c', '@graph': [{ type, spdxId: 'urn:p', name: 'p', software_downloadLocation: location, software_homePage: 'https://home.example/' }] })),
    parts: { title: 't', css: '', js: '', notices: noticesJson() },
    searchDelay: 0,
    attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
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

describe('a web address', () => {
  it('is an absolute http or https URL and nothing else', () => {
    for (const value of PLAIN) assert.equal(webAddress(value), null, JSON.stringify(value));
    assert.equal(webAddress('https://example.org/a.tgz?x=1#y'), 'https://example.org/a.tgz?x=1#y');
    assert.equal(webAddress('HTTP://Example.org/a'), 'http://example.org/a');
  });
});

describe('the download location of a package', () => {
  const ADDRESS = 'https://example.org/p-1.0.tgz';

  it('is a link with safe attributes in the table cell and in the details', () => {
    const page = open(ADDRESS);
    page.click(page.root.querySelector('tbody tr'));
    for (const scope of ['td[data-column="download"]', '#inspector']) {
      const [link, ...more] = page.links(scope);
      assert.deepEqual([link?.textContent, link?.getAttribute('href'), link?.getAttribute('target'), link?.getAttribute('rel'), more.length], [ADDRESS, ADDRESS, '_blank', 'noopener noreferrer', 0], scope);
    }
    assert.equal(page.links('td[data-column="homePage"]').length, 0);
    const odd = open('HTTPS://Example.org/p-1.0.tgz?x=1#y');
    assert.equal(odd.links('td[data-column="download"]')[0]?.getAttribute('href'), 'https://example.org/p-1.0.tgz?x=1#y');
  });

  it('stays plain text in both places when it is not a web address', () => {
    for (const value of PLAIN) {
      const page = open(value);
      page.click(page.root.querySelector('tbody tr'));
      assert.equal(page.links('').length, 0, value);
      assert.equal(page.root.querySelector('td[data-column="download"]')?.textContent, value);
      assert.equal(page.root.querySelector<HTMLTextAreaElement>('#inspector textarea[data-key="software_downloadLocation"]')?.value, value);
    }
  });

  it('keeps its field in Edit, with the link under it', () => {
    const page = open(ADDRESS, { mode: 'edit' });
    page.click(page.root.querySelector('tbody tr'));
    assert.equal(page.root.querySelector<HTMLTextAreaElement>('#inspector textarea[data-key="software_downloadLocation"]')?.value, ADDRESS);
    assert.equal(page.links('#inspector').length, 1);
  });

  it('opens on a click or the Enter key in View, and in Edit leaves a plain click to the cell', () => {
    const viewPage = open(ADDRESS);
    const link = viewPage.links('tbody')[0];
    assert.deepEqual([viewPage.click(link, 1), viewPage.click(link, 2), viewPage.click(link, 0)], [true, false, true]);
    const editPage = open(ADDRESS, { mode: 'edit' });
    const held = editPage.links('tbody')[0];
    assert.deepEqual([editPage.click(held, 1), editPage.click(held, 1, true), editPage.click(held, 0)], [false, true, true]);
  });

  it('is a link in a column that a configuration adds to another table', () => {
    const layout = resolveLayout({ version: 1, tables: { other: { columns: { name: {}, downloadLocation: {} } } } });
    const page = open(ADDRESS, { layout }, 'dataset_DatasetPackage');
    page.click(page.root.querySelector('button[data-tab="other"]'));
    assert.equal(page.links('tbody').length, 1);
  });
});
