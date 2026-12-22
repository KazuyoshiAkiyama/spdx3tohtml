import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';

const PARTS = 'src/parts/';
const ENTRIES = new Set(['src/parts/index.ts', 'src/parts/node.ts']);
// The only specifiers that are not relative which a file of src/parts may import.
const ALLOWED: Readonly<Record<string, readonly string[]>> = { 'src/parts/node.ts': ['node:zlib'] };
const SPECIFIER = /(?:\bimport\s*\(\s*|\bfrom\s*|\bimport\s+)(['"])([^'"\n]+)\1/g;

function* sources(folder: string): Generator<string> {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') yield* sources(path);
    } else if (/\.(ts|vue|mjs)$/.test(entry.name)) yield path;
  }
}

// Each import of each file, as [importing file, specifier, imported file or null when it is not relative], paths from the repository root.
function imports(folders: readonly string[]): [string, string, string | null][] {
  const found: [string, string, string | null][] = [];
  for (const file of folders.flatMap((folder) => [...sources(repoPath(folder))])) {
    for (const [, , specifier = ''] of readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
      found.push([relative(repoPath(), file), specifier, specifier.startsWith('.') ? relative(repoPath(), resolve(dirname(file), specifier)) : null]);
    }
  }
  return found;
}

function breaches(folders: readonly string[]): string[] {
  const inside = (path: string): boolean => path.startsWith(PARTS);
  return imports(folders).flatMap(([from, specifier, to]) => {
    if (inside(from)) return (to === null ? ALLOWED[from]?.includes(specifier) : inside(to) && to !== 'src/parts/node.ts') ? [] : [`${from} imports ${specifier}`];
    return to !== null && inside(to) && !ENTRIES.has(to) && from !== 'test/parts.test.ts' ? [`${from} imports ${specifier}`] : [];
  });
}

describe('src/parts', () => {
  it('imports nothing outside itself but node:zlib in its Node.js entry, which no other file of it imports, and is used only through its entries', () => {
    const all = imports(['src', 'scripts', 'test']);
    assert.ok(all.some(([, , to]) => to === 'src/parts/index.ts'));
    assert.ok(all.some(([from, specifier]) => from === 'src/parts/node.ts' && specifier === 'node:zlib'));
    assert.deepEqual(breaches(['src', 'scripts', 'test']), []);
  });
});
