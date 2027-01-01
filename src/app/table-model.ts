import type { Lang } from '../html/page.ts';
import type { CellEditor, CellValue } from '../model/cell-edit.ts';
import type { CellSource } from '../model/cell.ts';
import type { MarkedChange } from '../model/diff.ts';
import type { Filter } from '../model/query.ts';
import type { ColumnFilter, ColumnFilters, ColumnId, DocumentSection, Facet, Row, TableSort } from '../model/tables.ts';
import type { GridTab, TabId } from '../model/tabs.ts';
import type { Clip } from '../model/tsv.ts';
import type { PagedRows } from './table-pager.ts';
import type { SelectHow } from './table.ts';

export type TabCounts = Readonly<Record<Exclude<TabId, 'vulnerabilities'>, number> & { vulnerabilities: number | null }>;

export interface TablePageModel {
  isShown: boolean;
  lang: Lang;
  tab: TabId;
  counts: TabCounts;
  rows: PagedRows;
  total: number;
  filters: ColumnFilters;
  search: string;
  facets(column: ColumnId): readonly Facet[];
  editor(source: CellSource): CellEditor;
  sort: TableSort | null;
  selected: number | null;
  selectedRowKey: string | null;
  scope: string | null;
  // The scope as a place in the document, which a new name leaves as it is.
  scopeAt: number | null;
  graphFilter: Filter;
  panel: readonly DocumentSection[];
  document: number | null;
  diff: { oldName: string; counts: Readonly<Record<MarkedChange, number>> } | null;
}

export interface TablePageHandlers {
  tab(id: TabId): void;
  select(index: number, how?: SelectHow): void;
  selectRow(row: Row, how?: SelectHow): void;
  finding(key: string, within: number | null): void;
  editing(): boolean;
  // Without a direction, each press turns the order around.
  sort(column: ColumnId, direction?: 'asc' | 'desc'): void;
  filter(column: ColumnId, filter: ColumnFilter | null): void;
  clearFilters(): void;
  search(query: string): void;
  searchNow(query: string): void;
  packageGraph?(index: number): void;
  scope(index: number): void;
  clearScope(): void;
  showInGraph?(index: number): void;
  showInPackages?(index: number): void;
  canEdit(): boolean;
  edit(source: CellSource, value: CellValue): boolean;
  copy(value: string, done: string): Promise<boolean>;
  copyClip(clip: Clip, done: string): Promise<boolean>;
  notify(message: string): void;
  paste(): Promise<string | null>;
  inspect(source: CellSource): void;
  add(tab: GridTab): void;
  rowCountOfElement(index: number): number;
  clearColumn(title: string, sources: readonly CellSource[]): void;
  remove(index: number): void;
}
