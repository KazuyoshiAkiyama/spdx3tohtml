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
  // The nodes beyond this depth fade. Null fades none.
  fade: number | null;
}

export interface GraphBinding {
  // Keeps the former graph until the last step. The same call again goes on where it stopped, unless `cancel` came between.
  // `grows` shows the new graph while it gets its nodes. Without a `view`, the same layout keeps the camera.
  draw(elements: GraphElements, layout: string, look: GraphLook, start: { view: GraphView | null; grows: boolean }): Generator<void, void>;
  cancel(): void;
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
  onDirectionChange: () => void,
) => GraphBinding;
