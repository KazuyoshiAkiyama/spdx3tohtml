import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { repoPath } from '../fixture.ts';

const SPECIFIER = /(?:\bimport\s*\(\s*|\bfrom\s*|\bimport\s+)(['"])([^'"\n]+)\1/g;

export function* repoSources(folder: string): Generator<string> {
  for (const entry of readdirSync(repoPath(folder), { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') yield* repoSources(path);
    } else if (/\.(ts|vue|mjs)$/.test(entry.name)) yield path;
  }
}

export function imports(folders: readonly string[]): [from: string, specifier: string, to: string | null][] {
  const found: [from: string, specifier: string, to: string | null][] = [];
  for (const file of folders.flatMap((folder) => [...repoSources(folder)])) {
    for (const [, , specifier = ''] of readFileSync(repoPath(file), 'utf8').matchAll(SPECIFIER)) {
      found.push([file, specifier, specifier.startsWith('.') ? join(dirname(file), specifier) : null]);
    }
  }
  return found;
}
