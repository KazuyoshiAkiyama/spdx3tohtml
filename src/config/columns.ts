import { COLUMN_PROPERTY, GRID_TABS, TAB_CELL_KINDS, type Column, type ColumnAlign, type ColumnId, type ColumnLevel, type GridTab, type TableLayout } from '../model/tables.ts';
import { DEFAULT_CONFIG } from './default-config.generated.ts';

export interface ColumnSettings {
  level?: ColumnLevel;
  width?: number;
  align?: ColumnAlign;
  help?: string;
}

export interface ColumnConfig {
  version: 1;
  tables: Partial<Record<GridTab, { columns: Record<string, ColumnSettings> }>>;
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

function tableColumns(tab: GridTab, columns: Readonly<Record<string, ColumnSettings>>): readonly Column[] {
  const names = COLUMN_NAMES[tab];
  return Object.entries(columns).map(([name, settings]) => {
    const id = names.get(name);
    const kind = id === undefined ? undefined : TAB_CELL_KINDS[tab][id];
    if (id === undefined || kind === undefined) {
      throw new ConfigError(`tables.${tab}.columns.${name}: unknown column. Known columns: ${[...names.keys()].join(', ')}`);
    }
    const { level, width, align, help } = settings;
    return {
      id,
      kind,
      ...(level === undefined ? {} : { level }),
      ...(width === undefined ? {} : { width }),
      ...(align === undefined ? {} : { align }),
      ...(help === undefined ? {} : { help }),
    };
  });
}

function layoutOf(config: ColumnConfig): Partial<Record<GridTab, readonly Column[]>> {
  return Object.fromEntries(
    GRID_TABS.flatMap((tab) => {
      const table = config.tables[tab];
      return table === undefined ? [] : [[tab, tableColumns(tab, table.columns)]];
    }),
  );
}

function completeLayout(config: ColumnConfig): TableLayout {
  const layout = layoutOf(config);
  return Object.fromEntries(GRID_TABS.map((tab) => {
    const columns = layout[tab];
    if (columns === undefined) throw new ConfigError(`tables.${tab}: missing`);
    return [tab, columns];
  })) as TableLayout;
}

export const DEFAULT_LAYOUT: TableLayout = completeLayout(DEFAULT_CONFIG);

export function resolveLayout(config: ColumnConfig, base: TableLayout = DEFAULT_LAYOUT): TableLayout {
  return { ...base, ...layoutOf(config) };
}
