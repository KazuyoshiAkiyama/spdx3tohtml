import { refIds } from './document.ts';
import { isJsonObject, type Json, type JsonObject } from './json.ts';
import type { PropertyFact } from './schema-facts.generated.ts';
import type { Basis } from './diff-match.ts';
import type { ChangeKind, PatchLine } from './diff.ts';
import type { VexStatus } from './vex.ts';

const SUMMARY_FIELDS = 4;
const SUMMARY_VALUE = 40;

export interface Chip {
  index: number | null;
  id: string;
  label: string;
}

export interface CellSource {
  index: number;
  key: string;
}

export type Cell =
  | { kind: 'text'; text: string; whole?: string; identifier?: true; href?: string; source?: CellSource }
  | { kind: 'number'; value: number; source?: CellSource }
  | { kind: 'chips'; chips: readonly Chip[]; unowned: boolean; source?: CellSource }
  | { kind: 'overflow'; first: string; values: readonly string[]; whole?: string; source?: CellSource }
  | { kind: 'statuses'; statuses: readonly { status: VexStatus; count?: number }[] }
  | { kind: 'findings'; findings: readonly { key: string | null; label: string; status?: VexStatus }[] }
  | { kind: 'jump'; text: string; identifier?: true; target?: number | null }
  | { kind: 'change'; change: ChangeKind; basis: Basis | null; details: readonly (readonly PatchLine[])[] };

export type CellKind = Cell['kind'];

export type ChipCell = (ids: readonly string[], source: CellSource) => Cell;

export function propertyCellKind(fact: PropertyFact): CellKind {
  if (fact.kind === 'ref') return 'chips';
  if (fact.many) return 'overflow';
  return fact.kind === 'number' || fact.kind === 'integer' ? 'number' : 'text';
}

function clipped(value: string): string {
  return value.length > SUMMARY_VALUE ? `${value.slice(0, SUMMARY_VALUE)}…` : value;
}

function scalarText(value: Json): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

type Extent = 'summary' | 'whole';

function fieldText(value: Json, extent: Extent): string | undefined {
  if (extent === 'whole') return value === null ? undefined : shown(value, extent);
  const scalar = scalarText(value);
  if (scalar !== undefined) return clipped(scalar);
  if (!Array.isArray(value)) return undefined;
  const items = value.map(scalarText);
  return items.every((item) => item !== undefined) ? `[${items.map((item) => clipped(item ?? '')).join(', ')}]` : undefined;
}

function summarized(item: JsonObject, extent: Extent): string {
  const type = typeof item['type'] === 'string' ? item['type'] : '';
  const fields = Object.entries(item)
    .filter(([key]) => key !== 'type')
    .flatMap(([key, value]) => {
      const shown = fieldText(value, extent);
      return shown === undefined ? [] : [`${key}: ${shown}`];
    });
  const kept = extent === 'summary' ? fields.slice(0, SUMMARY_FIELDS) : fields;
  const listed = kept.join(', ');
  const more = fields.length > kept.length ? ', …' : '';
  if (type === '') return listed === '' && extent === 'summary' ? '{…}' : `{${listed}${more}}`;
  return listed === '' ? type : `${type} (${listed}${more})`;
}

function shown(item: Json, extent: Extent): string {
  const scalar = scalarText(item);
  if (scalar !== undefined) return scalar;
  if (isJsonObject(item)) return summarized(item, extent);
  if (Array.isArray(item)) return `[${item.map((entry) => shown(entry, extent)).join(', ')}]`;
  return '';
}

function texts(items: readonly Json[], extent: Extent): string[] {
  return items.map((item) => shown(item, extent)).filter((item) => item !== '');
}

function blank(kind: CellKind, source: CellSource, chips: ChipCell): Cell {
  if (kind === 'chips') return chips([], source);
  if (kind === 'overflow') return { kind: 'overflow', first: '', values: [], source };
  return { kind: 'text', text: '', source };
}

export function propertyCell(obj: JsonObject, at: number, key: string, fact: PropertyFact | undefined, chips: ChipCell): Cell {
  const source: CellSource = { index: at, key };
  const value = obj[key];
  const kind = fact === undefined ? 'text' : propertyCellKind(fact);
  if (value === undefined || value === null) return blank(kind, source, chips);
  if (fact?.kind === 'ref') {
    const ids = refIds(value);
    if (ids.length > 0) return chips(ids, source);
  }
  if (kind === 'number' && typeof value === 'number') return { kind: 'number', value, source };
  const items = Array.isArray(value) ? value : [value];
  const values = texts(items, 'summary');
  const whole = texts(items, 'whole').join('\n');
  const cut = whole === values.join('\n') ? {} : { whole };
  if (Array.isArray(value) || fact?.many === true) return { kind: 'overflow', first: values[0] ?? '', values, ...cut, source };
  return { kind: 'text', text: values[0] ?? '', ...cut, source };
}
