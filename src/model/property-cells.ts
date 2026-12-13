import { refIds } from './document.ts';
import { isJsonObject, type Json, type JsonObject } from './json.ts';
import type { PropertyFact } from './schema-facts.generated.ts';
import type { Cell, CellKind, CellSource } from './tables.ts';

const SUMMARY_FIELDS = 4;
const SUMMARY_VALUE = 40;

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

function fieldText(value: Json): string | undefined {
  const scalar = scalarText(value);
  if (scalar !== undefined) return clipped(scalar);
  if (!Array.isArray(value)) return undefined;
  const items = value.map(scalarText);
  return items.every((item) => item !== undefined) ? `[${items.map((item) => clipped(item ?? '')).join(', ')}]` : undefined;
}

function summarized(item: JsonObject): string {
  const type = typeof item['type'] === 'string' ? item['type'] : '';
  const fields = Object.entries(item)
    .filter(([key]) => key !== 'type')
    .flatMap(([key, value]) => {
      const shown = fieldText(value);
      return shown === undefined ? [] : [`${key}: ${shown}`];
    });
  const listed = fields.slice(0, SUMMARY_FIELDS).join(', ');
  const more = fields.length > SUMMARY_FIELDS ? ', …' : '';
  if (type === '') return listed === '' ? '{…}' : `{${listed}${more}}`;
  return listed === '' ? type : `${type} (${listed}${more})`;
}

function shown(item: Json): string {
  const scalar = scalarText(item);
  if (scalar !== undefined) return scalar;
  if (isJsonObject(item)) return summarized(item);
  if (Array.isArray(item)) return `[${item.map(shown).join(', ')}]`;
  return '';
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
  const values = (Array.isArray(value) ? value : [value]).map(shown).filter((item) => item !== '');
  if (Array.isArray(value) || fact?.many === true) return { kind: 'overflow', first: values[0] ?? '', values, source };
  return { kind: 'text', text: values[0] ?? '', source };
}
