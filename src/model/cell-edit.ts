import { classFields } from './catalog.ts';
import { isShownOnly, primaryType } from './classify.ts';
import { graphOf, type SpdxDocument } from './document.ts';
import { propertyCandidates, type Candidate } from './suggest.ts';
import type { CellSource } from './property-cells.ts';

export type CellEditor =
  | { kind: 'text'; value: string; candidates: readonly Candidate[] }
  | { kind: 'number'; value: number | null; integer: boolean }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'inspector' };

export type CellValue = string | number | boolean;

const IN_INSPECTOR: CellEditor = { kind: 'inspector' };

export function cellEditor(doc: SpdxDocument, source: CellSource): CellEditor {
  const obj = graphOf(doc)[source.index];
  if (!obj || isShownOnly(obj)) return IN_INSPECTOR;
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

export function parseNumber(text: string, integer: boolean): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value))) return null;
  return value;
}

// The text a cell editor holds after the same paste in Chromium: trailing line breaks go, and each other one becomes a space.
export function pastedValue(editor: Exclude<CellEditor, { kind: 'inspector' }>, text: string): CellValue | null {
  switch (editor.kind) {
    case 'text':
      return text.replace(/[\r\n]+$/, '').replace(/\r\n|[\r\n]/g, ' ');
    case 'number':
      return parseNumber(text, editor.integer);
    case 'boolean': {
      const word = text.trim().toLowerCase();
      return word === 'true' ? true : word === 'false' ? false : null;
    }
    default: {
      const exhaustive: never = editor;
      return exhaustive;
    }
  }
}
