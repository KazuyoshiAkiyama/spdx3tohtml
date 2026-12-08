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
      parts: { title: 'spdx3tohtml', css: '', js: '' },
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
    const hierarchy = root.querySelector('option[data-label="layoutHierarchy"]') as HTMLOptionElement;
    const radial = root.querySelector('option[data-label="layoutRadial"]') as HTMLOptionElement;
    assert.equal(root.querySelector('option[data-label="layoutOrganic"]'), null);
    assert.equal(hierarchy.value, 'dagre');
    assert.equal(hierarchy.selected, true);
    assert.equal(hierarchy.textContent, 'Hierarchy');
    assert.equal(radial.value, 'concentric');
    assert.equal(radial.textContent, 'Radial');
    const initial = seen.at(-1);
    assert.equal(initial?.edges.filter((edge) => edge.data.label === 'contains').length, 12);
    assert.equal(initial?.nodes.some((node) => node.data.order === 0), true);

    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'fstab';
    search.dispatchEvent(domEvent(document, 'input'));
    const rows = [...root.querySelectorAll('tbody tr')];
    assert.equal(rows.length, 1);
    assert.match(rows[0]?.textContent ?? '', /etc\/fstab/);
    const focused = seen.at(-1);
    assert.equal(focused?.nodes.length, 3);
    assert.equal(focused?.edges.filter((edge) => edge.data.label === 'contains').length, 1);
    assert.equal(focused?.edges.filter((edge) => edge.data.label === 'creationInfo').length, 2);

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
      parts: { title: 'spdx3tohtml', css: '', js: '' },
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
      parts: { title: 'spdx3tohtml', css: '', js: '' },
      confirm: () => false,
      attachGraph: () => ({ update() {}, select() {}, destroy() {} }),
    });
    assert.equal(root.querySelector('img'), null);
    assert.match(root.textContent ?? '', /evil\.example/);
  });

  it('switches the interface language without changing the SPDX document', () => {
    const { document } = parseHTML('<!DOCTYPE html><html lang="en"><div id="app"></div></html>');
    const root = document.getElementById('app');
    assert.ok(root);
    const source = parseDocument(fixture('agl-base-files.spdx.json'));
    let asked = '';
    const mounted = mount({
      root,
      document: source,
      parts: { title: 'spdx3tohtml', css: '', js: '' },
      confirm: (message) => {
        asked = message;
        return false;
      },
      attachGraph: () => ({ update() {}, select() {}, destroy() {} }),
    });
    const before = JSON.stringify(mounted.getDocument());
    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    const hierarchy = root.querySelector('option[data-label="layoutHierarchy"]') as HTMLOptionElement;
    const radial = root.querySelector('option[data-label="layoutRadial"]') as HTMLOptionElement;
    assert.equal(search.placeholder, 'Search');
    assert.equal(hierarchy.textContent, 'Hierarchy');
    assert.equal(radial.textContent, 'Radial');
    assert.equal(root.querySelector('[data-role="boxed-text"]')?.textContent, 'Containment boxes');
    assert.match(root.textContent ?? '', /Save JSON-LD/);
    assert.equal(document.documentElement.lang, 'en');

    const japanese = root.querySelector('button[data-lang="ja"]') as HTMLButtonElement;
    japanese.dispatchEvent(domEvent(document, 'click'));
    assert.equal(search.placeholder, '検索');
    assert.equal(hierarchy.textContent, '階層');
    assert.equal(radial.textContent, '放射');
    assert.equal(root.querySelector('[data-role="boxed-text"]')?.textContent, '包含ボックス');
    assert.match(root.textContent ?? '', /JSON-LD を保存/);
    assert.equal(root.textContent?.includes('Save JSON-LD'), false);
    assert.equal(document.documentElement.lang, 'ja');
    assert.equal(JSON.stringify(mounted.getDocument()), before);

    search.value = 'fstab';
    search.dispatchEvent(domEvent(document, 'input'));
    const row = root.querySelector('tbody tr');
    row?.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    const remove = root.querySelector('button[data-role="delete-object"]') as HTMLButtonElement;
    remove.dispatchEvent(domEvent(document, 'click'));
    assert.match(asked, /このオブジェクトを削除します/);
    assert.equal(JSON.stringify(mounted.getDocument()), before);

    const create = root.querySelector('button[data-role="create-element"]') as HTMLButtonElement;
    create.dispatchEvent(domEvent(document, 'click'));
    assert.match(root.textContent ?? '', /type が空です/);

    const english = root.querySelector('button[data-lang="en"]') as HTMLButtonElement;
    english.dispatchEvent(domEvent(document, 'click'));
    assert.equal(search.placeholder, 'Search');
    assert.match(root.textContent ?? '', /type is empty/);
    assert.equal(search.value, 'fstab');
    assert.equal(JSON.stringify(mounted.getDocument()), before);
  });
});

describe('graph controls', () => {
  it('opens a property card, drills into the element, and restores the main graph', () => {
    const { document } = parseHTML('<!DOCTYPE html><div id="app"></div>');
    const root = document.getElementById('app');
    assert.ok(root);
    const seen: { layout: string; parents: boolean }[] = [];
    mount({
      root,
      document: parseDocument(fixture('agl-base-files.spdx.json')),
      parts: { title: 'spdx3tohtml', css: '', js: '' },
      confirm: () => false,
      attachGraph: (_container, elements, layout) => {
        seen.push({ layout, parents: elements.nodes.some((node) => node.data.parent !== undefined) });
        return {
          update(next, nextLayout) {
            seen.push({ layout: nextLayout, parents: next.nodes.some((node) => node.data.parent !== undefined) });
          },
          select() {},
          destroy() {},
        };
      },
    });

    const boxed = root.querySelector('input[data-role="boxed"]') as HTMLInputElement;
    assert.equal(boxed.checked, false);
    assert.equal(seen.at(-1)?.layout, 'dagre');
    assert.equal(seen.at(-1)?.parents, false);
    const back = root.querySelector('button[data-role="graph-back"]') as HTMLButtonElement;
    assert.equal(back.hidden, true);

    boxed.checked = true;
    boxed.dispatchEvent(domEvent(document, 'change'));
    assert.equal(seen.at(-1)?.parents, true);
    assert.equal(seen.at(-1)?.layout, 'dagre');

    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'fstab';
    search.dispatchEvent(domEvent(document, 'input'));
    const row = root.querySelector('tbody tr');
    row?.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    const popup = root.querySelector('[data-role="graph-popup"]');
    assert.ok(popup);
    const keys = [...popup.querySelectorAll('dt')].map((node) => node.textContent);
    assert.deepEqual(keys.slice(0, 3), ['name', 'type', 'spdxId']);
    for (const value of popup.querySelectorAll('dd')) assert.equal(value.title, value.textContent);
    assert.ok(root.querySelector('#inspector input[data-key="name"]'));

    const close = popup.querySelector('button[data-role="popup-close"]') as HTMLButtonElement;
    close.dispatchEvent(domEvent(document, 'click'));
    assert.equal(root.querySelector('[data-role="graph-popup"]'), null);
    assert.ok(root.querySelector('#inspector input[data-key="name"]'));

    const inspectorDrill = root.querySelector('#inspector button[data-role="drill-down"]') as HTMLButtonElement;
    inspectorDrill.dispatchEvent(domEvent(document, 'click'));
    assert.equal(root.querySelector('[data-role="graph-popup"]') !== null, true);
    assert.equal(seen.at(-1)?.layout, 'detail');
    assert.equal(seen.at(-1)?.parents, false);
    assert.equal(back.hidden, false);
    assert.match(back.textContent ?? '', /fstab/);

    document.dispatchEvent(keyEvent(document, 'Escape'));
    assert.equal(root.querySelector('[data-role="graph-popup"]'), null);
    assert.equal(seen.at(-1)?.layout, 'detail');

    const popupDrill = root.querySelector('#inspector button[data-role="drill-down"]') as HTMLButtonElement;
    popupDrill.dispatchEvent(domEvent(document, 'click'));
    const japanese = root.querySelector('button[data-lang="ja"]') as HTMLButtonElement;
    japanese.dispatchEvent(domEvent(document, 'click'));
    assert.match(back.textContent ?? '', /グラフ/);
    assert.match(back.textContent ?? '', /fstab/);

    back.dispatchEvent(domEvent(document, 'click'));
    assert.equal(back.hidden, true);
    assert.equal(boxed.checked, true);
    assert.equal(seen.at(-1)?.layout, 'dagre');
    assert.equal(seen.at(-1)?.parents, true);
    assert.equal(root.querySelector('#inspector input[data-key="name"]') !== null, true);

    const radial = root.querySelector('option[data-label="layoutRadial"]') as HTMLOptionElement;
    const layout = radial.closest('select') as HTMLSelectElement;
    assert.ok(layout);
    radial.selected = true;
    layout.dispatchEvent(domEvent(document, 'change'));
    assert.equal(boxed.disabled, true);
    assert.equal(boxed.checked, true);
    assert.equal(seen.at(-1)?.layout, 'concentric');
    assert.equal(seen.at(-1)?.parents, false);

    const hierarchyOption = root.querySelector('option[data-label="layoutHierarchy"]') as HTMLOptionElement;
    hierarchyOption.selected = true;
    layout.dispatchEvent(domEvent(document, 'change'));
    assert.equal(boxed.disabled, false);
    assert.equal(boxed.checked, true);
    assert.equal(seen.at(-1)?.layout, 'dagre');
    assert.equal(seen.at(-1)?.parents, true);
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
  if (!view) throw new Error('The document has no window');
  return new view.Event(type, init);
}

function keyEvent(document: Document, key: string): Event {
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  const event = new view.Event('keydown', { bubbles: true });
  Object.defineProperty(event, 'key', { value: key });
  return event;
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
