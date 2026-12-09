import type { GraphElements } from '../model/presentation.ts';

export type GraphSelectOrigin = 'node' | 'edge' | 'canvas';

export type GraphSelect = (index: number | null, origin: GraphSelectOrigin, externalId?: string) => void;

export interface GraphView {
  x: number;
  y: number;
  ratio: number;
}

export interface GraphBinding {
  update(elements: GraphElements, layout: string): void;
  show(indexes: readonly number[]): void;
  setBoxSelect(enabled: boolean): void;
  resize?(): void;
  zoom?(kind: 'in' | 'out' | 'fit'): void;
  view?(): GraphView;
  setView?(view: GraphView): void;
  destroy(): void;
}

export type GraphAttach = (
  container: HTMLElement,
  elements: GraphElements,
  layout: string,
  onSelect: GraphSelect,
  onBox: (indexes: number[]) => void,
  onDepthWheel?: (delta: number) => void,
) => GraphBinding;
