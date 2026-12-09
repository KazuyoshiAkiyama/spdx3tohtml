declare module 'tabulator-tables' {
  export interface TabulatorCell {
    getValue(): unknown;
    getElement(): HTMLElement;
  }

  export interface TabulatorColumn {
    updateDefinition(definition: { title?: string }): void;
  }

  export interface TabulatorRow {
    getData(): { index?: unknown };
    getElement(): HTMLElement;
  }

  export class TabulatorFull {
    constructor(host: HTMLElement, options: Record<string, unknown>);
    setData(data: unknown[]): unknown;
    on(event: string, callback: (event: unknown, row: TabulatorRow) => void): void;
    selectRow(id?: unknown): void;
    deselectRow(id?: unknown): void;
    redraw(force?: boolean): void;
    destroy(): void;
    getColumn(field: string): TabulatorColumn | false;
  }
}
