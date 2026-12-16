export interface Manifest {
  categories: Record<string, string>;
  sources: { match: string; categories: string[] }[];
  tests: Record<string, { categories: string[] }>;
  smoke: Record<string, string[]>;
}
export interface Reason {
  file: string;
  category: string;
  test: string;
}

export const ROOT: string;
export const READS_BUILD: RegExp;
export function readManifest(): Manifest;
export const isHeavy: (test: string) => boolean;
export function testFiles(): string[];
export function sourceCategories(manifest: Manifest, file: string): string[] | undefined;
export function select(manifest: Manifest, files: string[], heavy: boolean): { reasons: Reason[]; unmapped: string[]; tests: string[] };
export function localImports(file: string, seen?: Set<string>): Set<string>;
export function smokeSelected(manifest: Manifest, categories: string[]): string[];
