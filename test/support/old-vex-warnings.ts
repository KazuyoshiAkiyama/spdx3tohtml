import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { oneLine } from '../../src/cli/one-line.ts';
import { parseOpenVex } from '../../src/cli/openvex.ts';
import { parseDocument } from '../../src/model/document.ts';
import { purlKey, vexFacts } from '../../src/model/vex.ts';

const WARNING = / matches no package$/;

const groupKey = (label: string): string => purlKey(label) ?? label;

// The table code of today still groups products the way the warnings of 0.10.0 did, so this rule follows that code.
export function warningsFromTable(documentPath: string, vexPaths: readonly string[]): { lines: string[]; mayHaveMergedSpellings: boolean } {
  const statements = vexPaths.flatMap((path) => parseOpenVex(readFileSync(path, 'utf8'), basename(path)));
  const lines = new Set<string>();
  const unmatchedKeys = new Set<string>();
  for (const { product, claims } of vexFacts(parseDocument(readFileSync(documentPath, 'utf8')), statements).findings) {
    if (product?.kind !== 'unmatched') continue;
    unmatchedKeys.add(groupKey(product.label));
    for (const { source } of claims) lines.add(`Warning: ${source}: ${product.label === '' ? 'a product without a package URL' : oneLine(product.label)} matches no package`);
  }
  // shortcut: flags every spelling pair of one key, also when the two products never shared a vulnerability; narrow it when a test needs exact lines there.
  const spellings = new Map<string, Set<string>>();
  for (const { label } of statements.flatMap(({ products }) => products)) {
    const key = groupKey(label);
    if (unmatchedKeys.has(key)) spellings.set(key, (spellings.get(key) ?? new Set()).add(label));
  }
  return { lines: [...lines], mayHaveMergedSpellings: [...spellings.values()].some((labels) => labels.size > 1) };
}

export const warningsOf = (err: string): string[] => err.split('\n').filter((line) => WARNING.test(line));

export function bySpelling(lines: readonly string[]): string[] {
  return [...new Set(lines.map((line) => line.replace(/^(Warning: [^:]*: )(.*)( matches no package)$/, (_, head: string, label: string, tail: string) => `${head}${groupKey(label)}${tail}`)))].sort();
}
