import type { SortColumn } from '../model/query.ts';
import { TabulatorFull, type TabulatorCell, type TabulatorRow } from 'tabulator-tables';

export interface TableRecord {
  index: number;
  type: string;
  id: string;
  name: string;
  relationshipType: string;
}

export interface TableModel {
  setRows(rows: TableRecord[], selected: number | null): void;
  setTitles(titles: Record<SortColumn, string>): void;
  redraw(): void;
}

const FIELDS: readonly SortColumn[] = ['type', 'id', 'name', 'relationshipType'];

export function textCell(owner: Document, value: unknown): HTMLElement {
  const node = owner.createElement('span');
  node.textContent = value == null ? '' : String(value);
  return node;
}

export function canMountTabulator(view: Window | null): boolean {
  return typeof view?.getComputedStyle === 'function';
}

export function mountTabulator(
  host: HTMLElement,
  onSelect: (index: number) => void,
  onSort: (column: SortColumn) => void,
): TableModel {
  let signature = '';
  let ready = false;
  let pendingRows: TableRecord[] | null = null;
  let pendingSelected: number | null = null;
  let pendingTitles: Record<SortColumn, string> | null = null;
  const table = new TabulatorFull(host, {
    index: 'index',
    height: '100%',
    layout: 'fitColumns',
    renderVertical: 'virtual',
    renderHorizontal: 'basic',
    selectableRows: true,
    autoColumns: false,
    reactiveData: false,
    debugInvalidOptions: false,
    data: [],
    rowFormatter(row: TabulatorRow) {
      const element = row.getElement();
      if (element.tabIndex === 0) return;
      element.tabIndex = 0;
      const choose = (): void => {
        const index = row.getData().index;
        if (typeof index === 'number') onSelect(index);
      };
      element.addEventListener('click', choose);
      element.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        choose();
      });
    },
    columns: FIELDS.map((field) => ({
      field,
      title: field,
      headerSort: false,
      formatter(cell: TabulatorCell) {
        return textCell(cell.getElement().ownerDocument, cell.getValue());
      },
      headerClick() {
        onSort(field);
      },
    })),
  });
  function selectPending(): void {
    table.deselectRow();
    if (pendingSelected !== null && pendingRows?.some((row) => row.index === pendingSelected)) {
      table.selectRow(pendingSelected);
    }
  }

  function writeTitles(): void {
    if (!pendingTitles) return;
    for (const field of FIELDS) {
      const column = table.getColumn(field);
      const title = pendingTitles[field];
      if (column && title !== undefined) column.updateDefinition({ title });
    }
  }

  function writeRows(): void {
    if (!pendingRows) return;
    const rows = pendingRows;
    const next = JSON.stringify(rows);
    if (next !== signature) {
      signature = next;
      void Promise.resolve(table.setData(rows)).then(() => {
        selectPending();
        table.redraw(true);
      });
      return;
    }
    selectPending();
  }

  table.on('tableBuilt', () => {
    ready = true;
    writeTitles();
    writeRows();
  });

  return {
    setRows(rows, selected) {
      pendingRows = rows;
      pendingSelected = selected;
      if (ready) writeRows();
    },
    setTitles(titles) {
      pendingTitles = titles;
      if (ready) writeTitles();
    },
    redraw() {
      if (ready) table.redraw(true);
    },
  };
}
