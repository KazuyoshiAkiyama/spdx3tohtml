import type { Lang } from '../html/page.ts';
import type { CanvasKind } from '../model/presentation.ts';

export type InteractionMode = 'view' | 'edit';
export type PageName = 'graph' | 'table';
export type LayoutName = 'dagre' | 'concentric';

export interface ShellPatch {
  counts: string;
  back: string;
  backHidden: boolean;
  bulkStatus: string;
  boxed: boolean;
  boxedDisabled: boolean;
  boxSelect: boolean;
  bulkDisabled: boolean;
  canvas: CanvasKind;
  unsaved: boolean;
  notice: boolean;
  mode: InteractionMode;
  page: PageName;
  layout: LayoutName;
}

export interface ShellHandle {
  typeHost: HTMLElement;
  popupHost: HTMLElement;
  legendHost: HTMLElement;
  graphHost: HTMLElement;
  tableHost: HTMLElement;
  inspector: HTMLElement;
  validation: HTMLElement;
  dialogHost: HTMLElement;
  setLang(lang: Lang): void;
  setMode(mode: InteractionMode): void;
  setPage(page: PageName): void;
  setNotice(visible: boolean): void;
  patch(next: ShellPatch): void;
}

export interface ShellBus {
  search(value: string): void;
  layout(value: LayoutName): void;
  boxed(value: boolean): void;
  boxSelect(value: boolean): void;
  canvas(value: CanvasKind): void;
  lang(value: Lang): void;
  mode(value: InteractionMode): void;
  page(value: PageName): void;
  saveJson(): void;
  saveHtml(): void;
  openElement(): void;
  openRelationship(): void;
  bulk(): void;
  back(): void;
  zoom(kind: 'in' | 'out' | 'fit'): void;
  palette(type: string): void;
  show(page: PageName): void;
  noticeEdit(): void;
}
