import type { GraphBinding, GraphLook } from '../../src/app/graph-binding.ts';
import type { GraphElements } from '../../src/model/presentation.ts';

// `drawn` gets each graph that the page draws.
export function fakeGraph(overrides: Partial<GraphBinding> = {}, drawn: (elements: GraphElements, layout: string, look: GraphLook) => void = () => {}): GraphBinding {
  return {
    *draw(elements, layout, look) { drawn(elements, layout, look); },
    cancel() {},
    *show() {},
    center() {},
    setBoxSelect() {},
    setNodeDrag() {},
    setConnect() {},
    resize() {},
    zoom() {},
    view: () => ({ x: 0.5, y: 0.5, ratio: 1 }),
    setView() {},
    destroy() {},
    ...overrides,
  };
}
