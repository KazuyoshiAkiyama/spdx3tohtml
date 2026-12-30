import type { Lang } from '../html/page.ts';
import type { GraphStyle } from '../model/presentation.ts';
import type { TabId } from '../model/tabs.ts';
import type { ExportNotice } from './export-as.ts';
import type { InteractionMode, ViewName, Screen } from './screen.ts';

export type LayoutName = 'dagre' | 'concentric';

export interface ShellValues {
  counts: string;
  backHidden: boolean;
  detailsLabel: string;
  undoDisabled: boolean;
  redoDisabled: boolean;
  bulkStatus: string;
  boxSelect: boolean;
  bulkDisabled: boolean;
  graphStyle: GraphStyle;
  notExported: boolean;
  saving: boolean;
  exportNotice: ExportNotice;
  layout: LayoutName;
  // The package tree can show the selected element.
  isPackage: boolean;
  // A graph is not complete.
  isDrawing: boolean;
}

export interface GraphHosts {
  popupHost: HTMLElement;
  legendHost: HTMLElement;
  breadcrumbHost: HTMLElement;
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
  packagesHost: HTMLElement | null;
  detailsPanel: HTMLElement;
  validation: HTMLElement;
  dialogHost: HTMLElement;
  setLang(lang: Lang): void;
  show(screen: Screen): void;
  update(next: ShellValues): void;
}

export interface ShellCommands {
  search(value: string): void;
  searchNext(value: string, step: 1 | -1): void;
  layout(value: LayoutName): void;
  boxSelect(value: boolean): void;
  graphStyle(value: GraphStyle): void;
  lang(value: Lang): void;
  mode(value: InteractionMode): void;
  page(value: ViewName): void;
  tab(value: TabId): void;
  collapse(value: boolean): void;
  collapseHeader(value: boolean): void;
  menu(open: boolean): void;
  validation(): void;
  licenses(): void;
  exportJson(): void;
  exportHtml(): void;
  exportAs(): void;
  save(): void;
  openElement(): void;
  openRelationship(): void;
  bulk(): void;
  copy(): void;
  paste(): void;
  back(): void;
  // Goes back to the graph before the one that the page draws.
  cancelGraph(): void;
  zoom(kind: 'in' | 'out' | 'fit'): void;
  palette(type: string): void;
  show(page: ViewName): void;
  detailsPanel(value: boolean): void;
  undo(): void;
  redo(): void;
  closeEditNotice(): void;
  dismissExportNotice(): void;
  exportReceived(): void;
}
