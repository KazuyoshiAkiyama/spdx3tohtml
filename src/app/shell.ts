import type { Lang } from '../html/page.ts';
import type { CanvasKind } from '../model/presentation.ts';
import type { TabId } from '../model/tables.ts';

export type InteractionMode = 'view' | 'edit';
export type PageName = 'graph' | 'table';
export type LayoutName = 'dagre' | 'concentric';

export interface ShellPatch {
  counts: string;
  backHidden: boolean;
  side: boolean;
  sideOn: boolean;
  // The details panel is folded to its bar.
  collapsed: boolean;
  // The toolbar of the header is folded to its bar.
  headerFolded: boolean;
  // The element that the bar of the details panel names.
  sideLabel: string;
  undoDisabled: boolean;
  redoDisabled: boolean;
  bulkStatus: string;
  boxSelect: boolean;
  bulkDisabled: boolean;
  canvas: CanvasKind;
  unsaved: boolean;
  notice: boolean;
  // What the last save did to an edited document, or the empty string.
  saveNotice: string;
  mode: InteractionMode;
  page: PageName;
  layout: LayoutName;
}

export interface ShellHandle {
  typeHost: HTMLElement;
  popupHost: HTMLElement;
  legendHost: HTMLElement;
  trailHost: HTMLElement;
  scopeHost: HTMLElement;
  emptyHost: HTMLElement;
  depthHost: HTMLElement;
  chooserHost: HTMLElement;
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
  boxSelect(value: boolean): void;
  canvas(value: CanvasKind): void;
  lang(value: Lang): void;
  mode(value: InteractionMode): void;
  page(value: PageName): void;
  // Opens the table page on one tab.
  tab(value: TabId): void;
  // Folds the details panel to its bar, or opens it again.
  collapse(value: boolean): void;
  // Folds the toolbar of the header to its bar, or opens it again.
  foldHeader(value: boolean): void;
  // Shows the validation lists of the details panel.
  validation(): void;
  saveJson(): void;
  saveHtml(): void;
  // Save as: writes the page with its edits to a file that the person chooses.
  saveAs(): void;
  openElement(): void;
  openRelationship(): void;
  bulk(): void;
  back(): void;
  zoom(kind: 'in' | 'out' | 'fit'): void;
  palette(type: string): void;
  show(page: PageName): void;
  side(value: boolean): void;
  undo(): void;
  redo(): void;
  noticeEdit(): void;
  dismissSaveNotice(): void;
}
