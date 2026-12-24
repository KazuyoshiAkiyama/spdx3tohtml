import type { GraphBinding } from '../../src/app/graph-binding.ts';

export function fakeGraph(overrides: Partial<GraphBinding> = {}): GraphBinding {
  return {
    update() {},
    show() {},
    center() {},
    setBoxSelect() {},
    setNodeDrag() {},
    setConnect() {},
    setDepthFade() {},
    resize() {},
    zoom() {},
    view: () => ({ x: 0.5, y: 0.5, ratio: 1 }),
    setView() {},
    destroy() {},
    ...overrides,
  };
}
