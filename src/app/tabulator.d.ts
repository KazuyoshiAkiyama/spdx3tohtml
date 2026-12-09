declare module 'tabulator-tables' {
  export interface TabulatorCell {
    getValue(): unknown;
    getElement(): HTMLElement;
    getRow(): TabulatorRow;
  }

  export interface TabulatorRow {
    getData(): { key?: unknown };
    getElement(): HTMLElement;
  }

  export class TabulatorFull {
    constructor(host: HTMLElement, options: Record<string, unknown>);
    setData(data: unknown[]): unknown;
    on(event: string, callback: (event: unknown, row: TabulatorRow) => void): void;
    selectRow(id?: unknown): void;
    deselectRow(id?: unknown): void;
    scrollToRow(id: unknown, position?: string, ifVisible?: boolean): unknown;
    redraw(force?: boolean): void;
    destroy(): void;
  }
}
