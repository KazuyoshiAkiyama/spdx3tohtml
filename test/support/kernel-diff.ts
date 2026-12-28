// The comparison of two documents by today's code and by the kernel, as texts that are equal if the results are.
import assert from 'node:assert/strict';
import { changesOf, comparison, detailsOfChange, exportPieces, graphNodes, openingOlder, type Kernel } from '../../src/kernel/index.ts';
import { encode, openImage, runThrough } from '../../src/kernel/node.ts';
import type { DocumentSide } from '../../src/model/diff-findings.ts';
import { diffDocuments, type Change, type DocumentDiff, type DiffSide } from '../../src/model/diff.ts';
import { parseDocument } from '../../src/model/document.ts';
import { NO_VEX, type VexStatement } from '../../src/model/vex.ts';

// Every change of both sides with the match and each detail in its order. Only the order of the maps, which no reader sees, is left out.
export function* diffLines(diff: DocumentDiff): Generator<string> {
  for (const side of ['before', 'after'] as const) {
    for (const map of ['elements', 'edges', 'findings'] as const) {
      const changes = [...diff[side][map] as ReadonlyMap<number | string, Change>].map(([key, change]) => [String(key), change] as const).sort(([a], [b]) => (a < b ? -1 : 1));
      for (const [key, change] of changes) {
        yield `${side} ${map} ${key} ${change.kind} ${'matchedBy' in change ? change.matchedBy : '-'}`;
        for (const detail of 'details' in change ? change.details : []) {
          const { kind } = detail;
          yield `  ${JSON.stringify(kind === 'property' ? [kind, detail.key, detail.before, detail.after] : kind === 'relationship' ? [kind, detail.change, detail.type, detail.target] : [kind, detail.vulnerability, detail.before, detail.after])}`;
        }
      }
    }
  }
  for (const [old, now] of [...diff.newPositionOf].sort(([a], [b]) => a - b)) yield `partner ${old} ${now}`;
}

export function openOlder(kernel: Kernel, image: Uint8Array): void {
  const older = openingOlder(kernel, image.length);
  older.add(image);
  runThrough(older.steps());
}

// The result of the kernel in the form of today's. The nodes of a document that was not edited are its places, and placeOf gives those of the shown one after edits.
export function kernelDiff(kernel: Kernel, statements: readonly VexStatement[] = NO_VEX, placeOf = (node: number): number => node): DocumentDiff {
  const findings = runThrough(comparison(kernel, statements));
  const sideOf = (side: DocumentSide): DiffSide => {
    const { elements, edges } = changesOf(kernel, side), place = side === 'after' ? placeOf : (node: number): number => node;
    const whole = ({ kind, matchedBy }: { kind: Change['kind']; matchedBy: Extract<Change, { kind: 'same' }>['matchedBy'] }, details: () => Extract<Change, { kind: 'changed' }>['details']): Change => (kind === 'changed' ? { kind, matchedBy, details: details() } : kind === 'same' ? { kind, matchedBy } : { kind });
    return {
      elements: new Map(Array.from(elements, ([node, change]) => [place(node), whole(change, () => detailsOfChange(kernel, node))])),
      edges: new Map(Array.from(edges, ([key, change]) => {
        const [node = -1, from = -1, to = -1] = key.split(':').map(Number);
        return [`${place(node)}:${from}:${to}`, whole(change, () => detailsOfChange(kernel, node, [from, to]))];
      })),
      findings: findings[side],
    };
  };
  return { before: sideOf('before'), after: sideOf('after'), newPositionOf: new Map(Array.from(changesOf(kernel, 'after').newNodeOf, ([old, now]) => [old, placeOf(now)])) };
}

// The text as the reader of the kernel, and so the page, has it: with U+FFFD in place of a lone surrogate, and null in place of a number that is infinite in JavaScript. JSON.stringify writes nothing else as \ud....
const asRead = (text: string): string => (/\\u[dD][89a-fA-F]|[eE]\+?\d{3}/.test(text) ? JSON.stringify(JSON.parse(text)).replace(/\\(?:\\|ud[89a-f]..)/g, (found) => (found === '\\\\' ? found : '\ufffd')) : text);

// The name of a pair begins the message of a difference, so it says how to make the pair again. Gives the lines that both have.
function assertSameLines(name: string, lines: readonly string[], expected: readonly string[]): readonly string[] {
  const found = expected.findIndex((line, i) => line !== lines[i]), at = found < 0 ? expected.length : found;
  const around = (of: readonly string[]): string => of.slice(Math.max(0, at - 1), at + 2).join('\n       ');
  if (at < Math.max(lines.length, expected.length)) assert.fail(`${name}: line ${at} of ${expected.length} and ${lines.length}\ntoday  ${around(expected)}\nkernel ${around(lines)}`);
  return lines;
}

// vexFindings of src/model/vex.ts, which both sides call, cannot read a percentile that is an object. Then both have to fail in the same way.
function linesOf(diff: () => DocumentDiff): string[] {
  try {
    return [...diffLines(diff())];
  } catch (error) {
    if (error instanceof TypeError) return [String(error)];
    throw error;
  }
}

const todayLines = (before: string, after: string, statements?: readonly VexStatement[]): string[] => linesOf(() => diffDocuments(parseDocument(asRead(before)), parseDocument(asRead(after)), statements ?? NO_VEX));
const imageOf = (text: string): Uint8Array => encode([new TextEncoder().encode(text)]).image;

export function compareDiffs(name: string, before: string, after: string, statements?: readonly VexStatement[]): readonly string[] {
  const kernel = openImage(imageOf(after));
  openOlder(kernel, imageOf(before));
  return assertSameLines(name, linesOf(() => kernelDiff(kernel, statements)), todayLines(before, after, statements));
}

// Compares the document with itself after each of the edits in the kernel, and again after they are taken back.
export function compareEdited(name: string, text: string, edits: readonly ((kernel: Kernel) => void)[]): void {
  const kernel = openImage(imageOf(text));
  openOlder(kernel, imageOf(text));
  const compare = (when: string): void => {
    const places = new Map(Array.from(graphNodes(kernel), (node, place) => [node, place]));
    const exported = Buffer.concat([...exportPieces(kernel)]).toString();
    assertSameLines(`${name} ${when}`, linesOf(() => kernelDiff(kernel, undefined, (node) => places.get(node)!)), todayLines(text, exported));
  };
  edits.forEach((edit, at) => { edit(kernel); compare(`after edit ${at}`); });
  edits.forEach((_, at) => { kernel.step(false); compare(`after undo ${at}`); });
}
