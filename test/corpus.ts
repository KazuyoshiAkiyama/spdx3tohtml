import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { repoPath } from './fixture.ts';

type Expected = { exit: 2 } | { exit: 0; schema: number; model: number };

export interface Sample {
  file: string;
  url?: string;
  sha256?: string;
  about?: string;
  expect: Expected;
}

export interface Source {
  id: string;
  origin: string;
  revision?: string;
  license: string;
  licenseBasis: string;
  samples: Sample[];
}

export const SOURCES: readonly Source[] = JSON.parse(readFileSync(repoPath('fixtures', 'corpus', 'manifest.json'), 'utf8')).sources;

export const SAMPLES: readonly Sample[] = SOURCES.flatMap((source) => source.samples);

export function isFetched(sample: Sample): boolean {
  return sample.file.startsWith('fixtures/external/');
}

export function isValid(sample: Sample): boolean {
  return sample.expect.exit === 0 && sample.expect.schema === 0;
}

export function sampleText(sample: Sample): string {
  return readFileSync(repoPath(sample.file), 'utf8');
}

export function presentOrSkip(sample: Sample, t: TestContext): boolean {
  if (existsSync(repoPath(sample.file))) return true;
  if (!isFetched(sample)) assert.fail(`${sample.file} is in fixtures/corpus/manifest.json and is missing`);
  if (process.env['CORPUS'] === 'all') assert.fail(`${sample.file} is missing and CORPUS=all. Run: node scripts/fetch-samples.mjs`);
  t.skip(`${sample.file} is not fetched. Run: node scripts/fetch-samples.mjs`);
  return false;
}
