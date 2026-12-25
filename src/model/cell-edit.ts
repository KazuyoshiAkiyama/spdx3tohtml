import { classProperties } from './catalog.ts';
import { isShownOnly, primaryType } from './classify.ts';
import { graphOf, type SpdxDocument } from './document.ts';
import { propertyCandidates, type Candidate } from './suggest.ts';
import type { CellSource } from './cell.ts';
import { carriesExactly, isDecimal } from './json.ts';

export type CellEditor =
  | { kind: 'text'; value: string; candidates: () => readonly Candidate[] }
  | { kind: 'number'; value: number | null; integer: boolean }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'detailsPanel' };

export type CellValue = string | number | boolean;

export const PROTECTED = new Set(['type', 'spdxId', '@id']);

const IN_DETAILS_PANEL: CellEditor = { kind: 'detailsPanel' };

export function cellEditor(doc: SpdxDocument, source: CellSource): CellEditor {
  const obj = graphOf(doc)[source.index];
  if (!obj || isShownOnly(obj)) return IN_DETAILS_PANEL;
  const type = primaryType(obj);
  const field = classProperties(type).find((entry) => entry.key === source.key);
  if (field?.many) return IN_DETAILS_PANEL;
  const value = obj[source.key];
  const candidates = (): readonly Candidate[] => propertyCandidates(doc, type, source.key);
  if (typeof value === 'string') return value.includes('\n') ? IN_DETAILS_PANEL : { kind: 'text', value, candidates };
  if (typeof value === 'number') return { kind: 'number', value, integer: field?.kind === 'integer' };
  if (typeof value === 'boolean') return { kind: 'boolean', value };
  if (value !== undefined) return IN_DETAILS_PANEL;
  switch (field?.kind) {
    case 'number':
    case 'integer':
      return { kind: 'number', value: null, integer: field.kind === 'integer' };
    case 'boolean':
      return { kind: 'boolean', value: false };
    case 'object':
      return IN_DETAILS_PANEL;
    default:
      return { kind: 'text', value: '', candidates };
  }
}

type NumberRefusal = { kind: 'inexact'; number: string } | { kind: 'notNumber' };
type ParsedNumber = { kind: 'value'; value: number } | { kind: 'empty' } | NumberRefusal;
export type ParsedCell = { kind: 'value'; value: CellValue } | NumberRefusal | { kind: 'notBoolean' };

export function parseNumber(text: string, integer: boolean): ParsedNumber {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'empty' };
  if (!isDecimal(trimmed)) return { kind: 'notNumber' };
  const value = Number(trimmed);
  if (!carriesExactly(value, trimmed)) return { kind: 'inexact', number: trimmed };
  return integer && !Number.isInteger(value) ? { kind: 'notNumber' } : { kind: 'value', value };
}

// The text a cell editor holds after the same paste in Chromium: trailing line breaks go, and each other one becomes a space.
export function pastedValue(editor: Exclude<CellEditor, { kind: 'detailsPanel' }>, text: string): ParsedCell {
  switch (editor.kind) {
    case 'text':
      return { kind: 'value', value: text.replace(/[\r\n]+$/, '').replace(/\r\n|[\r\n]/g, ' ') };
    case 'number': {
      const parsed = parseNumber(text, editor.integer);
      return parsed.kind === 'empty' ? { kind: 'notNumber' } : parsed;
    }
    case 'boolean': {
      const word = text.trim().toLowerCase();
      return word === 'true' || word === 'false' ? { kind: 'value', value: word === 'true' } : { kind: 'notBoolean' };
    }
    default: {
      const exhaustive: never = editor;
      return exhaustive;
    }
  }
}
