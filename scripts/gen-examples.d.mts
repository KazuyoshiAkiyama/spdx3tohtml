import type { SpawnSyncReturns } from 'node:child_process';

export interface Sample {
  file: string;
  fixture: string;
  options: string[];
  older?: boolean;
  group: string;
  text: string;
}

export const FRONT_PAGE: string;
export const LICENCE_REVIEW: string;
export const GROUPS: { id: string; title: string; note: string }[];
export const SAMPLES: Sample[];
export const CHECKSUMS: string;
export const CHECKED: Sample;
export function checksumLine(file: string, page: Uint8Array): string;
export function writeSample(sample: Sample, output: string): SpawnSyncReturns<string>;
export function frontPage(): string;
