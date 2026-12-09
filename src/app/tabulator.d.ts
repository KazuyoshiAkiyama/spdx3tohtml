declare module 'tabulator-tables' {
  export interface TabulatorCell {
    getValue(): unknown;
    getElement(): HTMLElement;
  }

  export interface TabulatorColumn {
    updateDefinition(definition: { title?: string }): void;
  }

  export class TabulatorFull {
    constructor(host: HTMLElement, options: Record<string, unknown>);
    setData(data: unknown[]): unknown;
    on(event: string, callback: () => void): void;
    selectRow(id?: unknown): void;
    deselectRow(id?: unknown): void;
    redraw(force?: boolean): void;
    destroy(): void;
    getColumn(field: string): TabulatorColumn | false;
  }
}
