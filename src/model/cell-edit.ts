import { classFields } from './catalog.ts';
import { primaryType } from './classify.ts';
import { graphOf, type SpdxDocument } from './document.ts';
import { propertyCandidates, type Candidate } from './suggest.ts';
import type { CellSource } from './tables.ts';

// How the property behind a table cell is edited. A list, an object, and a
// text of several lines do not fit a cell, so the inspector edits them.
export type CellEditor =
  // The candidates are the values to offer while the person types. A
  // property without any is a plain text field.
  | { kind: 'text'; value: string; candidates: readonly Candidate[] }
  // The value is null while the element lacks the property.
  | { kind: 'number'; value: number | null; integer: boolean }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'inspector' };

export type CellValue = string | number | boolean;

const IN_INSPECTOR: CellEditor = { kind: 'inspector' };

// The editor for a property as the document holds it now. The stored value
// decides, and the schema decides for a property that the element lacks.
export function cellEditor(doc: SpdxDocument, source: CellSource): CellEditor {
  const obj = graphOf(doc)[source.index];
  if (!obj) return IN_INSPECTOR;
  const type = primaryType(obj);
  const field = classFields(type).find((entry) => entry.key === source.key);
  if (field?.many) return IN_INSPECTOR;
  const value = obj[source.key];
  const candidates = propertyCandidates(doc, type, source.key);
  if (typeof value === 'string') return value.includes('\n') ? IN_INSPECTOR : { kind: 'text', value, candidates };
  if (typeof value === 'number') return { kind: 'number', value, integer: field?.kind === 'integer' };
  if (typeof value === 'boolean') return { kind: 'boolean', value };
  if (value !== undefined) return IN_INSPECTOR;
  switch (field?.kind) {
    case 'number':
    case 'integer':
      return { kind: 'number', value: null, integer: field.kind === 'integer' };
    case 'boolean':
      return { kind: 'boolean', value: false };
    case 'object':
      return IN_INSPECTOR;
    default:
      return { kind: 'text', value: '', candidates };
  }
}

// The number that a text names, or null when it names none.
export function parseNumber(text: string, integer: boolean): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value))) return null;
  return value;
}
