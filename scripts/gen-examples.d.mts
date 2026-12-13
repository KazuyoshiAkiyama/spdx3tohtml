import type { SpawnSyncReturns } from 'node:child_process';

export interface Sample {
  file: string;
  fixture: string;
  options: string[];
  group: string;
  text: string;
}

export const FRONT_PAGE: string;
export const LICENCE_REVIEW: string;
export const GROUPS: { id: string; title: string; note: string }[];
export const SAMPLES: Sample[];
export function sampleArguments(sample: Sample, output: string): string[];
export function writeSample(sample: Sample, output: string): SpawnSyncReturns<string>;
export function frontPage(): string;
