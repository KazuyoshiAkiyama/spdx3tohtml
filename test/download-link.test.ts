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

const PLAIN = ['NOASSERTION', 'NONE', '', 'example.org/a.tgz', '//example.org/a', 'git+ssh://git@github.com/o/r.git@v1', 'git+git://example.org/a.git@v1', 'git://example.org/a.git', 'git+javascript:alert(1)', 'git+https:///x', 'ftp://example.org/a', 'javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'https:example.org', 'https://', 'http:///x', 'https://exa mple.org/a', 'https://example.org/a b', 'https://example.org/‮gpj.exe', 'https://good.example\\@evil.example/', 'see https://example.org/a'];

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

describe('the link of a git location', () => {
  const HASH = 'fbedea549fe9ca468af44588771ed257c2dbc6f1';
  const LINKS: Readonly<Record<string, string>> = {
    [`git+https://github.com/o/r@${HASH}`]: `https://github.com/o/r/commit/${HASH}`,
    [`git+https://github.com/o/r.git@${HASH}#sub/dir`]: `https://github.com/o/r/commit/${HASH}`,
    [`git+https://github.com/o/r.git#${HASH}`]: `https://github.com/o/r/commit/${HASH}`,
    'git+https://github.com/o/r@fbedea5': 'https://github.com/o/r/commit/fbedea5',
    [`GIT+HTTPS://user:secret@GitHub.com/o/r.git/@${HASH}`]: `https://github.com/o/r/commit/${HASH}`,
    [`git+https://gitlab.com/g/sub/r.git@${HASH}`]: `https://gitlab.com/g/sub/r/-/commit/${HASH}`,
    [`git+https://gitlab.freedesktop.org/o/r.git@${HASH}`]: `https://gitlab.freedesktop.org/o/r/-/commit/${HASH}`,
    [`git+https://bitbucket.org/o/r.git@${HASH}`]: `https://bitbucket.org/o/r/commits/${HASH}`,
    [`git+https://codeberg.org/o/r.git@${HASH}`]: `https://codeberg.org/o/r/commit/${HASH}`,
    [`git+https://codeberg.org/o/r.git@${HASH.toUpperCase()}`]: `https://codeberg.org/o/r/commit/${HASH}`,
    [`git+https://github.com/o/r?x=1@${HASH}`]: 'https://github.com/o/r?x=1',
    [`git+https://git.sr.ht/~o/r@${HASH}`]: `https://git.sr.ht/~o/r/commit/${HASH}`,
    [`git+https://chromium.googlesource.com/a/b/r@${HASH}`]: `https://chromium.googlesource.com/a/b/r/+/${HASH}`,
    'git+https://github.com/o/r.git@v1.2/x@y': 'https://github.com/o/r',
    'git+https://github.com/o/r.git#example1/content': 'https://github.com/o/r',
    'git+https://github.com/o/r': 'https://github.com/o/r',
    [`git+https://gitlab.example/o/r.git@${HASH}`]: `https://gitlab.example/o/r/-/commit/${HASH}`,
    [`git+https://git.kernel.org/pub/scm/fs/r.git@${HASH}`]: `https://git.kernel.org/pub/scm/fs/r.git/commit/?id=${HASH}`,
    [`git+https://git.kernel.org#${HASH}`]: 'https://git.kernel.org',
    [`git+https://gerrit.automotivelinux.org/gerrit/src/r.git@${HASH}`]: `https://git.automotivelinux.org/src/r/commit/?id=${HASH}`,
    'git+https://gerrit.automotivelinux.org/gerrit/src/r.git@trout': 'https://git.automotivelinux.org/src/r',
    [`git+https://git.savannah.gnu.org/git/r.git@${HASH}`]: `https://git.savannah.gnu.org/cgit/r.git/commit/?id=${HASH}`,
    [`git+https://git.kernel.org/pub/scm/fs/r@${HASH}`]: `https://git.kernel.org/pub/scm/fs/r.git/commit/?id=${HASH}`,
    [`git+http://user@gerrit.automotivelinux.org/gerrit/src/r@${HASH}`]: `https://git.automotivelinux.org/src/r/commit/?id=${HASH}`,
    'git+https://git.kernel.org/pub/scm/fs/r.git@v1.2': 'https://git.kernel.org/pub/scm/fs/r.git',
    [`git+https://git.yoctoproject.org/r.git@${HASH}`]: `https://git.yoctoproject.org/r/commit/?id=${HASH}`,
    [`git+https://git.example/@team/r.git@${HASH}#sub`]: `https://git.example/@team/r.git/commit/${HASH}`,
    [`git+http://git.example:8080/r/#${HASH}`]: `http://git.example:8080/r/commit/${HASH}`,
    [`git+https://github.com.evil.example/o/r@${HASH}`]: `https://github.com.evil.example/o/r/commit/${HASH}`,
    'git+https://git.example/r.git@v1.2': 'https://git.example/r.git',
    'git+https://git.example/r.git#sub': 'https://git.example/r.git',
    'git+https://git.example/?p=r.git@v1': 'https://git.example/?p=r.git',
  };

  it('leads to the commit if the location has its hash, and else to the repository, and keeps the text', () => {
    for (const [location, address] of Object.entries(LINKS)) {
      const page = open('software_downloadLocation', location), [link] = page.links(cellSelector('download'));
      assert.deepEqual([link?.textContent, link?.getAttribute('href')], [location, address]);
    }
  });
});
