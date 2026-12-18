import assert from 'node:assert/strict';
import { parseDocument } from '../../src/model/document.ts';
import { mount } from '../../src/app/mount.ts';
import type { GraphElements } from '../../src/model/presentation.ts';
import { fixture, noticesJson } from '../fixture.ts';

export const NEUTRAL = '#607089';

export function page(source: string = fixture('agl-base-files.spdx.json')) {
  const { document, root } = freshPage();
  const seen: GraphElements[] = [];
  const views: unknown[] = [];
  let onSelect: (index: number | null, origin: 'node' | 'edge' | 'canvas') => void = () => {};
  mount({
    root,
    document: parseDocument(source),
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson() },
    page: 'graph',
    searchDelay: 0,
    confirm: () => false,
    attachGraph: (_container, elements, _layout, select) => {
      seen.push(elements);
      onSelect = select;
      return {
        update(next) {
          seen.push(next);
        },
        show() {},
        setBoxSelect() {},
        view: () => ({ x: 0.2, y: 0.7, ratio: 0.5 }),
        setView(view) {
          views.push(view);
        },
        destroy() {},
      };
    },
  });
  const click = (selector: string): void => {
    const target = root.querySelector(selector);
    assert.ok(target, selector);
    target.dispatchEvent(domEvent(document, 'click'));
  };
  const nodeOf = (label: string): number => {
    const found = seen.at(-1)?.nodes.find((node) => node.data.label === label);
    assert.ok(found, label);
    return found.data.index;
  };
  return { document, root, seen, views, click, nodeOf, select: (index: number) => onSelect(index, 'node') };
}

export function freshPage(): { document: Document; root: HTMLElement } {
  const document = globalThis.document;
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  return { document, root };
}

export function domEvent(document: Document, type: string, init?: EventInit): Event {
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  return new view.Event(type, init);
}
