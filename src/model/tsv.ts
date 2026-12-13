const NEEDS_QUOTES = /[\t\n\r"]/;

function field(value: string): string {
  return NEEDS_QUOTES.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function toTsv(lines: readonly (readonly string[])[]): string {
  return lines.map((line) => line.map(field).join('\t')).join('\n');
}
