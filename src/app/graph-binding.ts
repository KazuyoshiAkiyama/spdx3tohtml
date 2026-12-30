import type { GraphElements } from '../model/presentation.ts';

export type GraphSelectOrigin = 'node' | 'edge' | 'background';

export type GraphSelect = (index: number | null, origin: GraphSelectOrigin, externalId?: string) => void;

export interface GraphView {
  x: number;
  y: number;
  ratio: number;
}

export interface ConnectHooks {
  probe(source: number, target: number): boolean;
  complete(source: number, target: number, at: { x: number; y: number }): void;
  label(key: 'connect' | 'cannotConnect'): string;
}

export interface GraphLook {
  picked: readonly number[];
  // The depth at which the nodes fade.
  fade: number | null;
}

export interface GraphBinding {
  // Draws in steps. The former graph stays until the last one. Without a cancel, a call with the same elements goes on where the last one stopped.
  // With `grows` the user sees the new graph while it gets its nodes. Without a `view` it keeps the camera.
  draw(elements: GraphElements, layout: string, look: GraphLook, start: { view: GraphView | null; grows: boolean }): Generator<void, void>;
  // Takes back a drawing that has not ended.
  cancel(): void;
  // Changes the look of the shown graph in steps.
  show(look: GraphLook): Generator<void, void>;
  center(index: number): void;
  setBoxSelect(enabled: boolean): void;
  setNodeDrag(enabled: boolean): void;
  setConnect(source: number | null): void;
  resize(): void;
  zoom(kind: 'in' | 'out' | 'fit'): void;
  view(): GraphView;
  setView(view: GraphView): void;
  destroy(): void;
}

export type GraphAttach = (
  container: HTMLElement,
  onSelect: GraphSelect,
  onBox: (indexes: number[]) => void,
  onDepthWheel: (delta: number) => void,
  connect: ConnectHooks,
  // The place of the graph got another shape, for which the layout differs.
  redraw: () => void,
) => GraphBinding;
