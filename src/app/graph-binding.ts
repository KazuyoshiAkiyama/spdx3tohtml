import type { GraphElements } from '../model/presentation.ts';

export type GraphSelectOrigin = 'node' | 'edge' | 'canvas';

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

export interface GraphBinding {
  update(elements: GraphElements, layout: string): void;
  show(indexes: readonly number[]): void;
  center?(index: number): void;
  setBoxSelect(enabled: boolean): void;
  setNodeDrag?(enabled: boolean): void;
  setConnect?(source: number | null): void;
  setDepthFade?(value: number | null): void;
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
  connect?: ConnectHooks,
) => GraphBinding;
