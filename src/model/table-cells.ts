import type { Cell } from './cell.ts';
import type { ColumnId, Row } from './tables.ts';

export type Cells = Readonly<Partial<Record<ColumnId, Cell>>>;

export interface BuiltRow {
  key: string;
  index: number | null;
  cells: Cells;
  marked: boolean;
}

export const asRow = ({ key, index, cells, marked }: BuiltRow): Row => ({ key, index, marked, cells: () => cells });

// Once the tables read hold more than 1,000,000 rows, about 0.9 GB at the 0.9 kB of a row of Files in Chromium 160, the last one read keeps
// its cells and the others let theirs go. One table past the budget keeps all of them: 1,169 MiB for the 1,328,856 Files of the 1.4 GB page.
const CACHED_ROW_LIMIT = 1_000_000;
// Weak, so the tables of a replaced document go with it; their rows still count until the next eviction, which then comes early.
let cached: WeakRef<TableCells>[] = [];
let cachedRows = 0;
let beforeCells = (): void => {};

export function beforeCellsBuild(run: () => void): void {
  beforeCells = run;
}

export class TableCells {
  // null = let go: the next read builds the cells again.
  private cells: (Cells | undefined)[] | null = null;
  readonly rows: readonly TableRow[];
  private readonly rowsOfElement: (at: number) => readonly BuiltRow[];

  constructor(elements: Iterable<number>, placesOf: (at: number) => readonly { key: string; marked: boolean }[], rowsOfElement: (at: number) => readonly BuiltRow[]) {
    const rows: TableRow[] = [];
    for (const at of elements) for (const { key, marked } of placesOf(at)) rows.push(new TableRow(key, at, marked, this, rows.length));
    this.rows = rows;
    this.rowsOfElement = rowsOfElement;
  }

  cellsAt(row: number): Cells {
    const cache = this.cells ?? this.startCache();
    const known = cache[row];
    if (known) return known;
    const at = this.rows[row]?.index ?? -1;
    let first = row;
    while (first > 0 && this.rows[first - 1]?.index === at) first -= 1;
    this.rowsOfElement(at).forEach((row, step) => {
      cache[first + step] = row.cells;
    });
    const cells = cache[row];
    if (cells === undefined) throw new Error(`the rows of element ${at} disagree with its cells`);
    return cells;
  }

  private startCache(): (Cells | undefined)[] {
    beforeCells();
    cachedRows += this.rows.length;
    if (cachedRows > CACHED_ROW_LIMIT) {
      for (const table of cached) {
        const live = table.deref();
        if (live) live.cells = null;
      }
      cached = [];
      cachedRows = this.rows.length;
    }
    cached.push(new WeakRef(this));
    this.cells = new Array<Cells | undefined>(this.rows.length);
    return this.cells;
  }
}

// A class, so the 3.66 M rows of a 1.4 GB document share one cells method instead of a closure each.
class TableRow implements Row {
  readonly key: string;
  readonly index: number;
  readonly marked: boolean;
  private readonly table: TableCells;
  private readonly row: number;

  constructor(key: string, index: number, marked: boolean, table: TableCells, row: number) {
    this.key = key;
    this.index = index;
    this.marked = marked;
    this.table = table;
    this.row = row;
  }

  cells(): Cells {
    return this.table.cellsAt(this.row);
  }
}
