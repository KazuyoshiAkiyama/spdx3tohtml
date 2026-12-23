declare module 'tabulator-tables' {
  export interface TabulatorCell {
    getValue(): unknown;
    getField(): string;
    getElement(): HTMLElement;
    getRow(): TabulatorRow;
  }

  export interface TabulatorRow {
    getData(): { key?: unknown };
    getElement(): HTMLElement;
    getCell(field: string): TabulatorCell | false;
  }

  export interface TabulatorColumn {
    getField(): string;
  }

  export interface TabulatorRange {
    getRows(): TabulatorRow[];
    getColumns(): TabulatorColumn[];
    setBounds(start: TabulatorCell, end: TabulatorCell): void;
  }

  export const AccessorModule: unknown;
  export const ClipboardModule: unknown;
  export const ColumnCalcsModule: unknown;
  export const EditModule: unknown;
  export const FilterModule: unknown;
  export const FormatModule: unknown;
  export const FrozenColumnsModule: unknown;
  export const FrozenRowsModule: unknown;
  export const GroupRowsModule: unknown;
  export const HtmlTableImportModule: unknown;
  export const InteractionModule: unknown;
  export const KeybindingsModule: unknown;
  export const MenuModule: unknown;
  export const MutatorModule: unknown;
  export const PopupModule: unknown;
  export const ResizeColumnsModule: unknown;
  export const ResizeTableModule: unknown;
  export const SelectRangeModule: unknown;
  export const SelectRowModule: unknown;
  export const SortModule: unknown;
  export const TooltipModule: unknown;
  export const ValidateModule: unknown;

  export class Tabulator {
    static registerModule(modules: unknown[]): void;
    constructor(host: HTMLElement, options: Record<string, unknown>);
    setData(data: unknown[]): unknown;
    on(event: string, callback: (event: unknown, row: TabulatorRow) => void): void;
    getRow(id: unknown): TabulatorRow | false;
    getRows(): TabulatorRow[];
    getRanges(): TabulatorRange[];
    scrollToColumn(field: string, position?: string, ifVisible?: boolean): unknown;
    scrollToRow(id: unknown, position?: string, ifVisible?: boolean): unknown;
    redraw(force?: boolean): void;
    destroy(): void;
  }
}
