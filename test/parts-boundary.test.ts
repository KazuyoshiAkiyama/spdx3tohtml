import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';

const SRC = repoPath('src');
const PARTS = join(SRC, 'parts');

function* sources(folder: string): Generator<string> {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') yield* sources(path);
    } else if (/\.(ts|vue|mjs)$/.test(entry.name)) yield path;
  }
}

function imports(): [string, string][] {
  const found: [string, string][] = [];
  for (const file of [...sources(SRC), ...sources(repoPath('scripts'))]) {
    for (const [, target = ''] of readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+)'/g)) {
      found.push([relative(repoPath(), file), relative(repoPath(), resolve(dirname(file), target))]);
    }
  }
  return found;
}

describe('src/parts', () => {
  it('is used only through its index, and imports nothing outside itself', () => {
    const inside = (path: string): boolean => resolve(repoPath(), path).startsWith(`${PARTS}/`);
    const all = imports();
    assert.ok(all.some(([, to]) => to === 'src/parts/index.ts'));
    assert.deepEqual(all.filter(([from, to]) => !inside(from) && inside(to) && to !== 'src/parts/index.ts'), []);
    assert.deepEqual(all.filter(([from, to]) => inside(from) && !inside(to)), []);
  });
});
