import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { mount } from '../src/app/mount.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { fixture } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, pageParts } from './support/page.ts';

function page() {
  const document = globalThis.document;
  const root = freshRoot();
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  const seen: { elements: GraphElements; layout: string }[] = [];
  let onSelect: (index: number | null, origin: 'node' | 'edge' | 'canvas') => void = () => {};
  const mounted = mount({
    root,
    document: parseDocument(fixture('agl-base-files.spdx.json')),
    parts: pageParts(),
    page: 'graph',
    searchDelay: 0,
    attachGraph: (_container, elements, layout, select) => {
      seen.push({ elements, layout });
      onSelect = select;
      return fakeGraph({ update: (next, nextLayout) => void seen.push({ elements: next, layout: nextLayout }) });
    },
  });
  // The DOM of the tests has no modal dialog.
  for (const dialog of root.querySelectorAll('dialog')) {
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => dialog.removeAttribute('open');
  }
  const find = <T extends Element>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const click = (selector: string): void => {
    find(selector).dispatchEvent(new view.Event('click', { bubbles: true }));
  };
  const key = (name: string, more: { ctrlKey?: boolean; shiftKey?: boolean } = {}, target: EventTarget = document): Event => {
    const event = new view.Event('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'key', { value: name });
    Object.defineProperty(event, 'ctrlKey', { value: more.ctrlKey ?? false });
    Object.defineProperty(event, 'metaKey', { value: false });
    Object.defineProperty(event, 'shiftKey', { value: more.shiftKey ?? false });
    target.dispatchEvent(event);
    return event;
  };
  const search = (value: string): void => {
    const field = find<HTMLInputElement>('input[data-role="search"]');
    field.value = value;
    field.dispatchEvent(new view.Event('input'));
  };
  const nodeOf = (label: string): number => {
    const found = seen.at(-1)?.elements.nodes.find((node) => node.data.label === label);
    assert.ok(found, label);
    return found.data.index;
  };
  return {
    root, view, mounted, seen, find, click, key, search, nodeOf,
    select: (index: number) => onSelect(index, 'node'),
    drawn: () => seen.at(-1)?.elements.nodes.length ?? 0,
    names: () => graphOf(mounted.getDocument()).map((obj) => obj['name']),
  };
}

describe('undo and redo', () => {
  it('starts with both buttons disabled in the header', () => {
    const { find } = page();
    const undo = find<HTMLButtonElement>('header button[data-role="undo"]');
    const redo = find<HTMLButtonElement>('header button[data-role="redo"]');
    assert.equal(undo.textContent, 'Undo');
    assert.equal(undo.disabled, true);
    assert.equal(redo.disabled, true);
  });

  it('draws every toolbar action as an icon whose name is the tooltip, in both languages', () => {
    const { find, click } = page();
    const names: Record<string, [string, string]> = {
      menu: ['Menu', 'メニュー'],
      'page-table': ['Table', '表'],
      'page-graph': ['Graph', 'グラフ'],
      'mode-view': ['View', '表示'],
      'mode-edit': ['Edit', '編集'],
      undo: ['Undo', '元に戻す'],
      redo: ['Redo', 'やり直す'],
      'export-json': ['Export JSON-LD', 'JSON-LD をエクスポート'],
      'export-html': ['Export HTML', 'HTML をエクスポート'],
      'view-human': ['Human', '見やすく'],
      'view-graph': ['Graph', '厳密'],
      'zoom-in': ['Zoom in', '拡大'],
      'zoom-out': ['Zoom out', '縮小'],
      'zoom-fit': ['Fit', '全体'],
    };
    const check = (lang: 0 | 1): void => {
      for (const [role, name] of Object.entries(names)) {
        const button = find<HTMLButtonElement>(`button[data-role="${role}"]`);
        assert.ok(button.querySelector('svg.icon path')?.getAttribute('d'), `${role} has no icon`);
        assert.equal(button.querySelector('svg')?.getAttribute('aria-hidden'), 'true', role);
        assert.equal(button.getAttribute('title'), name[lang], role);
        assert.equal(button.getAttribute('aria-label'), name[lang], role);
      }
      assert.equal(find('button[data-role="export-json"]').textContent, 'JSON-LD');
      assert.equal(find('button[data-role="export-html"]').textContent, 'HTML');
      assert.equal(find('button[data-role="undo"] [data-label]').className, 'tool-label sr-only');
    };
    check(0);
    click('button[data-lang="ja"]');
    check(1);
    assert.notEqual(find('button[data-role="undo"] path').getAttribute('d'), find('button[data-role="redo"] path').getAttribute('d'));
  });

  it('undoes a search, a view switch, and a drill, and redoes them', () => {
    const { find, click, search, seen, drawn, select, nodeOf, root } = page();
    const all = drawn();
    search('fstab');
    assert.equal(drawn(), 2);
    assert.equal(find<HTMLButtonElement>('button[data-role="undo"]').disabled, false);
    click('button[data-role="undo"]');
    assert.equal(drawn(), all);
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').value, '');
    assert.equal(find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
    click('button[data-role="redo"]');
    assert.equal(drawn(), 2);
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').value, 'fstab');
    click('button[data-role="undo"]');

    click('button[data-role="view-graph"]');
    assert.ok(drawn() > all);
    click('button[data-role="undo"]');
    assert.equal(drawn(), all);
    assert.equal(find('button[data-role="view-human"]').getAttribute('aria-pressed'), 'true');

    select(nodeOf('base-files'));
    click('[data-role="graph-popup"] button[data-role="drill-down"]');
    assert.equal(seen.at(-1)?.layout, 'detail');
    click('button[data-role="undo"]');
    assert.equal(seen.at(-1)?.layout, 'dagre');
    assert.equal(root.querySelector('[data-role="trail"]'), null);
    click('button[data-role="redo"]');
    assert.equal(seen.at(-1)?.layout, 'detail');
  });

  it('brings back a deleted element with one undo and clears the Not exported mark', () => {
    const { find, click, select, nodeOf, names, key } = page();
    click('button[data-role="mode-edit"]');
    select(nodeOf('etc/fstab'));
    click('button[data-role="delete-object"]');
    click('button[data-role="confirm-yes"]');
    assert.equal(names().includes('etc/fstab'), false);
    assert.equal(find<HTMLElement>('[data-role="not-exported"]').hidden, false);
    key('z', { ctrlKey: true });
    assert.equal(names().includes('etc/fstab'), true);
    assert.equal(find<HTMLElement>('[data-role="not-exported"]').hidden, true);
    assert.match(find('[data-role="side-label"]').textContent ?? '', /fstab/);
    key('z', { ctrlKey: true, shiftKey: true });
    assert.equal(names().includes('etc/fstab'), false);
    key('z', { ctrlKey: true });
    key('y', { ctrlKey: true });
    assert.equal(names().includes('etc/fstab'), false);
  });

  it('keeps the last 100 steps and drops the oldest first', () => {
    const { find, click, search } = page();
    for (let step = 1; step <= 105; step += 1) search(`q${step}`);
    const undo = find<HTMLButtonElement>('button[data-role="undo"]');
    let undone = 0;
    while (!undo.disabled && undone < 200) {
      click('button[data-role="undo"]');
      undone += 1;
    }
    assert.equal(undone, 100);
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').value, 'q5');
    let redone = 0;
    const redo = find<HTMLButtonElement>('button[data-role="redo"]');
    while (!redo.disabled && redone < 200) {
      click('button[data-role="redo"]');
      redone += 1;
    }
    assert.equal(redone, 100);
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').value, 'q105');
  });

  it('leaves Ctrl+Z to the browser while the focus is in a text field', () => {
    const { find, search, drawn, key } = page();
    search('fstab');
    const event = key('z', { ctrlKey: true }, find('input[data-role="search"]'));
    assert.equal(event.defaultPrevented, false);
    assert.equal(drawn(), 2);
  });

  it('records nothing for a selection, a mode switch, or a language switch', () => {
    const { find, click, select, nodeOf } = page();
    select(nodeOf('base-files'));
    click('button[data-role="mode-edit"]');
    click('button[data-lang="ja"]');
    click('button[data-role="page-table"]');
    assert.equal(find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
  });
});

describe('view mode', () => {
  it('locks the inspector fields and answers an attempt with the notice', () => {
    const { find, click, select, nodeOf, key, mounted, view } = page();
    const before = JSON.stringify(mounted.getDocument());
    select(nodeOf('etc/fstab'));
    const name = find<HTMLTextAreaElement>('#inspector textarea[data-key="name"]');
    assert.equal(name.hasAttribute('readonly'), true);
    assert.equal(find('#inspector').getAttribute('data-editable'), 'false');
    assert.equal(find<HTMLElement>('[data-role="view-notice"]').hidden, true);
    key('x', {}, name);
    assert.equal(find<HTMLElement>('[data-role="view-notice"]').hidden, false);

    click('button[data-role="notice-edit"]');
    assert.equal(find<HTMLElement>('[data-role="view-notice"]').hidden, true);
    assert.equal(find('#inspector textarea[data-key="name"]').hasAttribute('readonly'), false);
    assert.equal(find('#inspector').getAttribute('data-editable'), 'true');
    click('button[data-role="mode-view"]');

    const blocked = key('Delete');
    assert.equal(blocked.defaultPrevented, true);
    assert.equal(find<HTMLElement>('[data-role="view-notice"]').hidden, false);
    assert.equal(JSON.stringify(mounted.getDocument()), before);
    assert.equal(view.document.querySelector('dialog[open]'), null);
  });

  it('deletes the selection with the Delete key in Edit mode', () => {
    const { click, select, nodeOf, key, names } = page();
    click('button[data-role="mode-edit"]');
    select(nodeOf('etc/fstab'));
    key('Delete');
    click('button[data-role="confirm-yes"]');
    assert.equal(names().includes('etc/fstab'), false);
  });

  it('deletes the selection with the Backspace key in Edit mode, and not while typing in a field', () => {
    const { find, click, select, nodeOf, key, names } = page();
    click('button[data-role="mode-edit"]');
    select(nodeOf('etc/fstab'));
    key('Backspace', {}, find('#inspector textarea[data-key="name"]'));
    assert.equal(names().includes('etc/fstab'), true);
    assert.equal(find('dialog[data-role="confirm-dialog"]').hasAttribute('open'), false);
    key('Backspace');
    click('button[data-role="confirm-yes"]');
    assert.equal(names().includes('etc/fstab'), false);
  });
});
