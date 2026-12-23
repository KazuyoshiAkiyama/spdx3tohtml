import assert from 'node:assert/strict';
import { parseDocument } from '../../src/model/document.ts';
import { mount } from '../../src/app/mount.ts';
import type { GraphElements, GraphNodeData } from '../../src/model/presentation.ts';
import { fixture, noticesJson } from '../fixture.ts';

export const NEUTRAL = '#607089';

export function page(source: string = fixture('agl-base-files.spdx.json')) {
  const { document, root } = freshPage();
  const seen: GraphElements[] = [];
  const views: unknown[] = [];
  const fades: (number | null)[] = [];
  let onSelect: (index: number | null, origin: 'node' | 'edge' | 'canvas') => void = () => {};
  let onWheel: (delta: number) => void = () => {};
  mount({
    root,
    document: parseDocument(source),
    parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
    page: 'graph',
    searchDelay: 0,
    confirm: () => false,
    attachGraph: (_container, elements, _layout, select, _box, onDepthWheel) => {
      seen.push(elements);
      onSelect = select;
      if (onDepthWheel) onWheel = onDepthWheel;
      return {
        update(next) {
          seen.push(next);
        },
        show() {},
        setBoxSelect() {},
        setDepthFade(next) {
          fades.push(next);
        },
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
  const node = (label: string): GraphNodeData | undefined => seen.at(-1)?.nodes.find((entry) => entry.data.label === label)?.data;
  const nodeOf = (label: string): number => {
    const found = node(label);
    assert.ok(found, label);
    return found.index;
  };
  const zoned = (ghost: boolean): number => seen.at(-1)?.nodes.filter((entry) => (entry.data.zone === 'ghost') === ghost).length ?? 0;
  return {
    document,
    root,
    seen,
    views,
    fades,
    click,
    node,
    nodeOf,
    select: (index: number) => onSelect(index, 'node'),
    pick: (label: string) => onSelect(nodeOf(label), 'node'),
    wheel: (delta: number) => onWheel(delta),
    drawn: () => zoned(false),
    ghosts: () => zoned(true),
    get slider(): HTMLElement {
      const found = root.querySelector<HTMLElement>('[data-role="depth"]');
      assert.ok(found);
      return found;
    },
  };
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
