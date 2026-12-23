import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { repoPath } from '../fixture.ts';

const SPECIFIER = /(?:\bimport\s*\(\s*|\bfrom\s*|\bimport\s+)(['"])([^'"\n]+)\1/g;

/** The source files under a folder, as absolute paths. */
export function* sources(folder: string): Generator<string> {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') yield* sources(path);
    } else if (/\.(ts|vue|mjs)$/.test(entry.name)) yield path;
  }
}

/** Each import in the files under the folders: the importing file and, for a relative specifier, the imported file, both relative to the repository. */
export function imports(folders: readonly string[]): [from: string, specifier: string, to: string | null][] {
  const found: [from: string, specifier: string, to: string | null][] = [];
  for (const file of folders.flatMap((folder) => [...sources(repoPath(folder))])) {
    for (const [, , specifier = ''] of readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
      found.push([relative(repoPath(), file), specifier, specifier.startsWith('.') ? relative(repoPath(), resolve(dirname(file), specifier)) : null]);
    }
  }
  return found;
}
