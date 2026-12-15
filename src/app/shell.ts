import type { Lang } from '../html/page.ts';
import type { CanvasKind } from '../model/presentation.ts';
import type { TabId } from '../model/tables.ts';
import type { Screen } from './screen.ts';

export type InteractionMode = 'view' | 'edit';
export type PageName = 'graph' | 'table';
export type LayoutName = 'dagre' | 'concentric';

export interface ShellPatch {
  counts: string;
  backHidden: boolean;
  sideLabel: string;
  undoDisabled: boolean;
  redoDisabled: boolean;
  bulkStatus: string;
  boxSelect: boolean;
  bulkDisabled: boolean;
  canvas: CanvasKind;
  unsaved: boolean;
  saveNotice: string;
  layout: LayoutName;
}

export interface GraphHosts {
  popupHost: HTMLElement;
  legendHost: HTMLElement;
  trailHost: HTMLElement;
  scopeHost: HTMLElement;
  emptyHost: HTMLElement;
  depthHost: HTMLElement;
  chooserHost: HTMLElement;
  graphHost: HTMLElement;
}

export interface TableHosts {
  tableHost: HTMLElement;
}

export interface ShellHandle {
  typeHost: HTMLElement;
  graph: GraphHosts | null;
  table: TableHosts | null;
  inspector: HTMLElement;
  validation: HTMLElement;
  dialogHost: HTMLElement;
  setLang(lang: Lang): void;
  show(screen: Screen): void;
  patch(next: ShellPatch): void;
}

export interface ShellBus {
  search(value: string): void;
  searchNext(value: string, step: 1 | -1): void;
  layout(value: LayoutName): void;
  boxSelect(value: boolean): void;
  canvas(value: CanvasKind): void;
  lang(value: Lang): void;
  mode(value: InteractionMode): void;
  page(value: PageName): void;
  tab(value: TabId): void;
  collapse(value: boolean): void;
  foldHeader(value: boolean): void;
  menu(open: boolean): void;
  validation(): void;
  licenses(): void;
  saveJson(): void;
  saveHtml(): void;
  saveAs(): void;
  openElement(): void;
  openRelationship(): void;
  bulk(): void;
  copy(): void;
  paste(): void;
  back(): void;
  zoom(kind: 'in' | 'out' | 'fit'): void;
  palette(type: string): void;
  show(page: PageName): void;
  side(value: boolean): void;
  undo(): void;
  redo(): void;
  closeOffer(): void;
  dismissSaveNotice(): void;
}
