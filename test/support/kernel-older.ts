// Gives the kernel the older document of a comparison.
import { comparison, openingOlder, readFindings, type Given, type Kernel } from '../../src/kernel/index.ts';
import { encode, runThrough } from '../../src/kernel/node.ts';
import type { VexStatement } from '../../src/model/vex.ts';

export function openOlder(kernel: Kernel, image: Uint8Array): void {
  const older = openingOlder(kernel, image.length);
  older.add(image);
  runThrough(older.steps());
}

// Gives the cells of the findings of the older document.
export function compareWith(side: Kernel, before: string, vex?: readonly VexStatement[]): Given {
  openOlder(side, encode([new TextEncoder().encode(before)]).image);
  const { given } = runThrough(readFindings(side, vex, 'before'));
  runThrough(comparison(side, vex));
  return given;
}
