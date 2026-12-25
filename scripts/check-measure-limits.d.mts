export type Row = Record<string, string>;
export interface MeasureLimit {
  document: string;
  metric: string;
  unit: string;
  baseline: number;
  measured: string;
  limit: number;
}

export function readRows(text: string): Row[];
