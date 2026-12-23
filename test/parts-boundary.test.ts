import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { imports } from './support/imports.ts';

const PARTS = 'src/parts/';
const ENTRIES = new Set(['src/parts/index.ts', 'src/parts/node.ts']);
const ALLOWED_BARE_IMPORTS: Readonly<Record<string, readonly string[]>> = { 'src/parts/node.ts': ['node:zlib'] };

function breaches(folders: readonly string[]): string[] {
  const inside = (path: string): boolean => path.startsWith(PARTS);
  return imports(folders).flatMap(([from, specifier, to]) => {
    if (inside(from)) return (to === null ? ALLOWED_BARE_IMPORTS[from]?.includes(specifier) : inside(to) && to !== 'src/parts/node.ts') ? [] : [`${from} imports ${specifier}`];
    return to !== null && inside(to) && !ENTRIES.has(to) ? [`${from} imports ${specifier}`] : [];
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
