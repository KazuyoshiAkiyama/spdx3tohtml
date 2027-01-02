import type { SpawnSyncReturns } from 'node:child_process';

export interface Sample {
  file: string;
  fixture: string;
  options: string[];
  older?: boolean;
  group?: string;
  text: string;
}

export const LICENCE_REVIEW: string;
export const GROUPS: { id: string; title: string; note: string }[];
export const SAMPLES: Sample[];
export const ORIGINALS: { title: string; note: string; documents: { id: string; file: string; url: string; title: string; objects: number; license: string }[]; pages: { file: string; text: string }[] };
export function originalsList(): string;
export const ANDROID: { title: string; branch: string; target: string; note: string; pages: { file: string; lang: string; text: string }[] };
export const OWN_SBOM: { title: string; note: string; file: string; text: string; pages: { file: string; lang: string; text: string }[] };
export const CHECKSUMS: string;
export const CHECKED: Sample;
export function checksumLine(file: string, page: Uint8Array): string;
export function writeSample(sample: Sample, output: string): SpawnSyncReturns<string>;
export function frontPage(): string;
