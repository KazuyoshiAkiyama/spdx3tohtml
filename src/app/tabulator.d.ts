declare module 'tabulator-tables' {
  export interface TabulatorCell {
    getValue(): unknown;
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

  export class TabulatorFull {
    constructor(host: HTMLElement, options: Record<string, unknown>);
    setData(data: unknown[]): unknown;
    on(event: string, callback: (event: unknown, row: TabulatorRow) => void): void;
    getRow(id: unknown): TabulatorRow | false;
    getRows(): TabulatorRow[];
    getRanges(): TabulatorRange[];
    scrollToRow(id: unknown, position?: string, ifVisible?: boolean): unknown;
    redraw(force?: boolean): void;
    destroy(): void;
  }
}
