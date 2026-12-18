export type Row = Record<string, string>;
export interface Ceiling {
  document: string;
  metric: string;
  unit: string;
  baseline: number;
  measured: string;
  ceiling: number;
}

export function readRows(text: string): Row[];
