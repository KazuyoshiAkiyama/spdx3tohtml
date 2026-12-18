export interface Manifest {
  categories: Record<string, string>;
  sources: { match: string; categories: string[] }[];
  tests: Record<string, { categories: string[]; reads?: string[] }>;
  smoke: Record<string, string[]>;
}
export interface Reason {
  file: string;
  category: string;
  test: string;
}

export const MANIFEST_TEST: string;
export const READS_BUILD: Record<string, { pattern: RegExp; from: string[] }>;
export const WALKS: RegExp;
export function readManifest(): Manifest;
export const isHeavy: (test: string) => boolean;
export function testFiles(): string[];
export function categoriesOf(manifest: Manifest, file: string): string[] | undefined;
export const overlaps: (a: string[], b: string[]) => boolean;
export function select(manifest: Manifest, files: string[], heavy: boolean, exists?: (file: string) => boolean): { reasons: Reason[]; unmapped: string[]; tests: string[] };
export function localImports(file: string, seen?: Set<string>): Set<string>;
export const testSources: (manifest: Manifest, test: string) => string[];
export function literalReads(manifest: Manifest, test: string): Set<string>;
export function smokeSelected(manifest: Manifest, categories: string[]): string[];
export function testFileArgs(args: string[]): { files: string[]; missing: string[] };
