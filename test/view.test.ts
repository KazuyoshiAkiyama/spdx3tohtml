import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { mount } from '../src/app/mount.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { fixture, repoPath } from './fixture.ts';

describe('mount', () => {
  it('lists the package, filters rows, and keeps extension keys after a rename', () => {
    const { document } = parseHTML('<!DOCTYPE html><div id="app"></div>');
    const root = document.getElementById('app');
    assert.ok(root);
    const source = parseDocument(fixture('agl-base-files.spdx.json'));
    const seen: GraphElements[] = [];
    const mounted = mount({
      root,
      document: source,
      parts: { title: 'SPDX Workbench', css: '', js: '' },
      confirm: () => false,
      attachGraph: (_container, elements) => {
        seen.push(elements);
        return {
          update(next: GraphElements) {
            seen.push(next);
          },
          select() {},
          destroy() {},
        };
      },
    });

    assert.match(root.textContent ?? '', /base-files/);
    assert.equal(seen.at(-1)?.edges.length, 12);

    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'fstab';
    search.dispatchEvent(domEvent(document, 'input'));
    const rows = [...root.querySelectorAll('tbody tr')];
    assert.equal(rows.length, 1);
    assert.match(rows[0]?.textContent ?? '', /etc\/fstab/);
    assert.equal(seen.at(-1)?.nodes.length, 2);
    assert.equal(seen.at(-1)?.edges.length, 1);

    rows[0]?.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    const name = root.querySelector('input[data-key="name"]') as HTMLInputElement;
    name.value = 'etc/fstab-renamed';
    name.dispatchEvent(domEvent(document, 'change'));
    const updated = graphOf(mounted.getDocument()).find((obj) => obj['name'] === 'etc/fstab-renamed');
    assert.ok(updated);
    assert.ok(Array.isArray(updated['extension']));
    assert.equal(root.querySelector('button[data-key="spdxId"]'), null);
  });

  it('selects the object named by a validation path', () => {
    const { document } = parseHTML('<!DOCTYPE html><div id="app"></div>');
    const root = document.getElementById('app');
    assert.ok(root);
    const source = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [{ type: 'software_Package', name: 'broken' }],
    }));
    mount({
      root,
      document: source,
      parts: { title: 'SPDX Workbench', css: '', js: '' },
      confirm: () => true,
      attachGraph: () => ({ update() {}, select() {}, destroy() {} }),
    });
    const issue = root.querySelector('button[data-role="issue"]') as HTMLButtonElement;
    assert.ok(issue);
    issue.dispatchEvent(domEvent(document, 'click'));
    const name = root.querySelector('input[data-key="name"]') as HTMLInputElement;
    assert.equal(name.value, 'broken');
  });

  it('does not inject markup from a property value', () => {
    const { document } = parseHTML('<!DOCTYPE html><div id="app"></div>');
    const root = document.getElementById('app');
    assert.ok(root);
    mount({
      root,
      document: parseDocument(JSON.stringify({
        '@context': 'c',
        '@graph': [{
          type: 'software_Package',
          spdxId: 'urn:x',
          name: '<img src="https://evil.example/x">',
        }],
      })),
      parts: { title: 'SPDX Workbench', css: '', js: '' },
      confirm: () => false,
      attachGraph: () => ({ update() {}, select() {}, destroy() {} }),
    });
    assert.equal(root.querySelector('img'), null);
    assert.match(root.textContent ?? '', /evil\.example/);
  });
});

describe('app source', () => {
  it('does not assign HTML strings', () => {
    const files = sourceFiles(repoPath('src'));
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      assert.equal(/\binnerHTML\b/.test(text), false, file);
      assert.equal(/\binsertAdjacentHTML\b/.test(text), false, file);
      assert.equal(/\bdocument\.write\b/.test(text), false, file);
    }
  });
});

function domEvent(document: Document, type: string, init?: EventInit): Event {
  const view = document.defaultView;
  if (!view) throw new Error('window がありません');
  return new view.Event(type, init);
}

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path));
    else if (name.endsWith('.ts') || name.endsWith('.css')) found.push(path);
  }
  return found;
}
