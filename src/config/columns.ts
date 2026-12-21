import { COLUMN_PROPERTY, GRID_TABS, propertyColumnId, propertyColumnKind, TAB_CELL_KINDS, tabProperties, type Column, type ColumnAlign, type ColumnId, type ConfigurableColumnId, type ColumnLevel, type GridTab, type KnownColumnId, type TableLayout, type TableSpec } from '../model/tables.ts';
import type { CellKind } from '../model/property-cells.ts';
import { DEFAULT_CONFIG } from './default-config.generated.ts';
import { COLUMN_WIDTH_RULES } from './schema.ts';

interface ColumnSettings {
  level?: ColumnLevel;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  align?: ColumnAlign;
  help?: string;
  monospace?: boolean;
  wrap?: boolean;
}

interface TableSettings {
  pinned?: boolean;
  columns: Record<string, ColumnSettings>;
}

export interface ColumnConfig {
  version: 1;
  tables: Partial<Record<GridTab, TableSettings>>;
}

export class ConfigError extends Error {}

const PROFILE_PREFIX = /^[a-z]+_/;

function bareName(name: string): string {
  return name.replace(PROFILE_PREFIX, '');
}

function externalName(id: KnownColumnId): string {
  const property = COLUMN_PROPERTY[id];
  return property === undefined ? id : bareName(property);
}

function namesOf(tab: GridTab): ReadonlyMap<string, KnownColumnId> {
  return new Map((Object.keys(TAB_CELL_KINDS[tab]) as KnownColumnId[]).map((id) => [externalName(id), id]));
}

export const COLUMN_NAMES: Readonly<Record<GridTab, ReadonlyMap<string, KnownColumnId>>> = {
  packages: namesOf('packages'),
  vulnerabilities: namesOf('vulnerabilities'),
  files: namesOf('files'),
  licenses: namesOf('licenses'),
  relationships: namesOf('relationships'),
  other: namesOf('other'),
};

function checkedWidths(path: string, settings: ColumnSettings): void {
  for (const { setting, relation, bound } of COLUMN_WIDTH_RULES) {
    const value = settings[setting];
    const limit = settings[bound];
    if (value === undefined || limit === undefined) continue;
    if (relation === 'greater' ? value > limit : value < limit) {
      throw new ConfigError(`${path}.${setting}: must not be ${relation} than ${bound} (${limit})`);
    }
  }
}

function distance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, at) => at);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current.push(Math.min((previous[column] ?? 0) + 1, (current[column - 1] ?? 0) + 1, (previous[column - 1] ?? 0) + cost));
    }
    previous = current;
  }
  return previous[right.length] ?? 0;
}

const SUGGESTIONS = 3;

function nearest(name: string, candidates: readonly string[]): string[] {
  const limit = Math.max(2, Math.floor(name.length / 3));
  return candidates
    .map((candidate) => ({ candidate, away: distance(name.toLowerCase(), candidate.toLowerCase()) }))
    .filter(({ away }) => away <= limit)
    .sort((left, right) => left.away - right.away || (left.candidate < right.candidate ? -1 : 1))
    .slice(0, SUGGESTIONS)
    .map(({ candidate }) => candidate);
}

function carriedBy(tab: GridTab, name: string): GridTab[] {
  return GRID_TABS.filter((other) => other !== tab && [...tabProperties(other).keys()].some((key) => key === name || bareName(key) === bareName(name)));
}

export interface ResolvedColumn {
  id: ConfigurableColumnId;
  kind: CellKind;
}

function spellings(keys: readonly string[]): string[] {
  return keys.map((key) => (keys.filter((other) => bareName(other) === bareName(key)).length > 1 ? key : bareName(key)));
}

export function resolveColumnName(tab: GridTab, name: string, path: string): ResolvedColumn {
  const known = COLUMN_NAMES[tab].get(name);
  if (known !== undefined) return { id: known, kind: TAB_CELL_KINDS[tab][known] ?? 'text' };
  const bare = bareName(name);
  const keys = [...tabProperties(tab).keys()];
  const sharing = keys.filter((key) => bareName(key) === bare);
  const chosen = sharing.length === 1 ? sharing[0] : sharing.find((key) => key === name);
  if (chosen === undefined && sharing.length > 1) {
    throw new ConfigError(`${path}: ambiguous column. Several properties of this table are called ${bare}. Write one of ${sharing.join(', ')}`);
  }
  if (chosen !== undefined) {
    const backing = [...COLUMN_NAMES[tab]].find(([, id]) => COLUMN_PROPERTY[id] === chosen);
    if (backing !== undefined) throw new ConfigError(`${path}: ${chosen} is the property of the known column ${backing[0]}. Write ${backing[0]}`);
    if (sharing.length === 1 && name !== bare) {
      throw new ConfigError(`${path}: write the bare name ${bare}. The profile prefix is only accepted when two properties of this table share one bare name`);
    }
    return { id: propertyColumnId(chosen), kind: propertyColumnKind(tab, chosen) ?? 'text' };
  }
  const accepted = `Known columns: ${[...COLUMN_NAMES[tab].keys()].join(', ')}. Any SPDX 3.0.1 property of the elements in this table is also accepted`;
  const elsewhere = carriedBy(tab, name);
  if (elsewhere.length > 0) {
    throw new ConfigError(`${path}: unknown column. ${name} is an SPDX property, but no element of the ${tab} table can carry it. Write it under ${elsewhere.map((other) => `tables.${other}.columns`).join(' or ')} instead. ${accepted}`);
  }
  const close = nearest(bare, [...new Set([...COLUMN_NAMES[tab].keys(), ...spellings(keys)])]);
  const hint = close.length === 0 ? '' : ` Did you mean ${close.join(', ')}?`;
  throw new ConfigError(`${path}: unknown column.${hint} ${accepted}`);
}

function tableSpec(tab: GridTab, table: TableSettings): TableSpec {
  const columns = Object.entries(table.columns).map(([name, settings]) => {
    const path = `tables.${tab}.columns.${name}`;
    const { id, kind } = resolveColumnName(tab, name, path);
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
