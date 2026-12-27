import { escapeHtmlText } from '../html/escape.ts';

const NEEDS_QUOTES = /[\t\n\r"]/;

function field(value: string): string {
  return NEEDS_QUOTES.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function toTsv(lines: readonly (readonly string[])[]): string {
  return lines.map((line) => line.map(field).join('\t')).join('\n');
}

// Excel starts a new row at a plain <br> of a pasted cell and keeps only this one inside the cell.
const SAME_CELL_BREAK = '<br style="mso-data-placement:same-cell">';
// Most of millions of cells need no escape, and one test is faster than four replacements.
const NEEDS_ESCAPE = /[&<>"\r\n]/;

export function toHtmlTable(lines: readonly (readonly string[])[]): string {
  const cell = (value: string): string => `<td>${NEEDS_ESCAPE.test(value) ? escapeHtmlText(value).replace(/\r\n?|\n/g, SAME_CELL_BREAK) : value}</td>`;
  return `<table>${lines.map((line) => `<tr>${line.map(cell).join('')}</tr>`).join('')}</table>`;
}

export interface Clip {
  text: string;
  html?: string;
  count: number;
}

export function clipOf(lines: readonly (readonly string[])[]): Clip {
  const count = lines.reduce((sum, line) => sum + line.length, 0);
  return count > 1 ? { text: toTsv(lines), html: toHtmlTable(lines), count } : { text: lines.flat().join(''), count };
}
