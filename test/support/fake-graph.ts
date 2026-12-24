import type { GraphBinding } from '../../src/app/graph-binding.ts';

// A graph that draws nothing, with the camera Sigma starts with.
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
