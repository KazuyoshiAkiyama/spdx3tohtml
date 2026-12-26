import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export const UPDATE_GOLDENS = 'npm run generate-columns';

export function lineDiff(expected: readonly string[], actual: readonly string[], above = 0): string[] {
  const common: number[][] = Array.from({ length: expected.length + 1 }, () => new Array<number>(actual.length + 1).fill(0));
  for (let row = expected.length - 1; row >= 0; row -= 1) {
    for (let column = actual.length - 1; column >= 0; column -= 1) {
      common[row]![column] = expected[row] === actual[column] ? common[row + 1]![column + 1]! + 1 : Math.max(common[row + 1]![column]!, common[row]![column + 1]!);
    }
  }
  const out: string[] = [];
  let row = 0;
  let column = 0;
  while (row < expected.length || column < actual.length) {
    if (row < expected.length && column < actual.length && expected[row] === actual[column]) {
      row += 1;
      column += 1;
    } else if (column >= actual.length || (row < expected.length && common[row + 1]![column]! >= common[row]![column + 1]!)) {
      out.push(`- ${above + row + 1}: ${expected[row]}`);
      row += 1;
    } else {
      out.push(`+ ${above + column + 1}: ${actual[column]}`);
      column += 1;
    }
  }
  return out;
}

export interface GoldenUpdate {
  changed: string;
  command: string;
}

const COLUMNS_UPDATE: GoldenUpdate = { changed: 'The default configuration', command: UPDATE_GOLDENS };

export function assertGolden(actual: string, goldenPath: string, label: string, update: GoldenUpdate = COLUMNS_UPDATE): void {
  const expected = readFileSync(goldenPath, 'utf8');
  if (actual === expected) return;
  const changes = lineDiff(expected.split('\n'), actual.split('\n'));
  assert.fail(`${label} differs from the golden file ${goldenPath}. "-" is a line of the golden, "+" a line of the current output, each with its line number.\n${changes.join('\n')}\n${update.changed} changed. If that is intended, run ${update.command} and commit the new golden files with the change.`);
}
