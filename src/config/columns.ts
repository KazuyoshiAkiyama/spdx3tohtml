import { COLUMN_PROPERTY, GRID_TABS, TAB_CELL_KINDS, type Column, type ColumnAlign, type ColumnId, type ColumnLevel, type GridTab, type TableLayout, type TableSpec } from '../model/tables.ts';
import { DEFAULT_CONFIG } from './default-config.generated.ts';

export interface ColumnSettings {
  level?: ColumnLevel;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  align?: ColumnAlign;
  help?: string;
  monospace?: boolean;
  wrap?: boolean;
}

export interface TableSettings {
  pinned?: boolean;
  columns: Record<string, ColumnSettings>;
}

export interface ColumnConfig {
  version: 1;
  tables: Partial<Record<GridTab, TableSettings>>;
}

export class ConfigError extends Error {}

const PROFILE_PREFIX = /^[a-z]+_/;

function externalName(id: ColumnId): string {
  return COLUMN_PROPERTY[id]?.replace(PROFILE_PREFIX, '') ?? id;
}

function namesOf(tab: GridTab): ReadonlyMap<string, ColumnId> {
  return new Map((Object.keys(TAB_CELL_KINDS[tab]) as ColumnId[]).map((id) => [externalName(id), id]));
}

export const COLUMN_NAMES: Readonly<Record<GridTab, ReadonlyMap<string, ColumnId>>> = {
  packages: namesOf('packages'),
  files: namesOf('files'),
  licenses: namesOf('licenses'),
  relationships: namesOf('relationships'),
  other: namesOf('other'),
};

function checkedWidths(path: string, { width, minWidth, maxWidth }: ColumnSettings): void {
  if (minWidth !== undefined && maxWidth !== undefined && minWidth > maxWidth) {
    throw new ConfigError(`${path}.minWidth: must not be greater than maxWidth (${maxWidth})`);
  }
  if (width !== undefined && minWidth !== undefined && width < minWidth) {
    throw new ConfigError(`${path}.width: must not be less than minWidth (${minWidth})`);
  }
  if (width !== undefined && maxWidth !== undefined && width > maxWidth) {
    throw new ConfigError(`${path}.width: must not be greater than maxWidth (${maxWidth})`);
  }
}

function tableSpec(tab: GridTab, table: TableSettings): TableSpec {
  const names = COLUMN_NAMES[tab];
  const columns = Object.entries(table.columns).map(([name, settings]) => {
    const path = `tables.${tab}.columns.${name}`;
    const id = names.get(name);
    const kind = id === undefined ? undefined : TAB_CELL_KINDS[tab][id];
    if (id === undefined || kind === undefined) {
      throw new ConfigError(`${path}: unknown column. Known columns: ${[...names.keys()].join(', ')}`);
    }
    checkedWidths(path, settings);
    const { level, width, minWidth, maxWidth, align, help, monospace, wrap } = settings;
    return {
      id,
      kind,
      ...(level === undefined ? {} : { level }),
      ...(width === undefined ? {} : { width }),
      ...(minWidth === undefined ? {} : { minWidth }),
      ...(maxWidth === undefined ? {} : { maxWidth }),
      ...(align === undefined ? {} : { align }),
      ...(help === undefined ? {} : { help }),
      ...(monospace === undefined ? {} : { monospace }),
      ...(wrap === undefined ? {} : { wrap }),
    };
  });
  return { pinned: table.pinned ?? true, columns };
}

function layoutOf(config: ColumnConfig): Partial<Record<GridTab, TableSpec>> {
  return Object.fromEntries(
    GRID_TABS.flatMap((tab) => {
      const table = config.tables[tab];
      return table === undefined ? [] : [[tab, tableSpec(tab, table)]];
    }),
  );
}

function completeLayout(config: ColumnConfig): TableLayout {
  const layout = layoutOf(config);
  return Object.fromEntries(GRID_TABS.map((tab) => {
    const spec = layout[tab];
    if (spec === undefined) throw new ConfigError(`tables.${tab}: missing`);
    return [tab, spec];
  })) as TableLayout;
}

export const DEFAULT_LAYOUT: TableLayout = completeLayout(DEFAULT_CONFIG);

export function resolveLayout(config: ColumnConfig, base: TableLayout = DEFAULT_LAYOUT): TableLayout {
  return { ...base, ...layoutOf(config) };
}
