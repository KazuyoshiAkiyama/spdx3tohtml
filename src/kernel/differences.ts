// The comparison with an older document, which is kernel/src/difference.rs.
import { classAndSuperclasses } from '../model/classify.ts';
import type { ChangeKind, Detail, DiffSide } from '../model/diff.ts';
import { compareFindings, type DocumentSide } from '../model/diff-findings.ts';
import type { MatchKey } from '../model/diff-match.ts';
import { parseDocument } from '../model/document.ts';
import { CLASS_PARENTS } from '../model/schema-facts.generated.ts';
import { NO_VEX, vexFindings, type Finding, type VexStatement } from '../model/vex.ts';
import { argument, NONE, word, wordsAsBytes, type Kernel } from './kernel.ts';
import { security } from './rows.ts';

// Takes the image of the older document as opening() of document.ts takes that of the shown one, which is open before.
export function openingOlder({ calls: { call, view } }: Kernel, length: number) {
  const image = call('image_room', length) >>> 0;
  let at = 0;
  return {
    add(chunk: Uint8Array): void {
      view(image + at, chunk.length).set(chunk);
      at += chunk.length;
    },
    *steps(): Generator<void, void> {
      let left;
      while ((left = call('open_older')) === 2) yield;
      if (left !== 0) throw new Error('The data of the page cannot be read');
    },
  };
}

const isOlder = (side: DocumentSide): number => Number(side === 'before');
const VALUE_CLASSES = CLASS_PARENTS.map(([name]) => name).filter((name) => !classAndSuperclasses(name).includes('Element'));

// The findings of vexFindings, with nodes in place of the places in the part of the document that it reads.
function findingsIn(kernel: Kernel, statements: readonly VexStatement[], side: DocumentSide): readonly Finding[] {
  const { nodes, graph } = security(kernel, statements, side);
  return vexFindings(parseDocument(`{"@graph":${graph}}`), statements).findings.map((finding) => ({
    ...finding,
    element: finding.element === null ? null : word(nodes, finding.element),
    product: finding.product?.kind === 'element' ? { ...finding.product, index: word(nodes, finding.product.index) } : finding.product,
  }));
}

// Compares the older document with the version that is shown, and gives the changes of the findings. The kernel keeps the others for the version. After an edit, an undo or a redo between two steps, start again.
export function* comparison(kernel: Kernel, statements: readonly VexStatement[] = NO_VEX): Generator<void, Record<DocumentSide, DiffSide['findings']>> {
  const { call, put, text, list } = kernel.calls;
  put(new TextEncoder().encode(VALUE_CLASSES.join('\n')));
  call('start_comparing');
  while (call('compare_next') === 1) yield;
  yield;
  const before = findingsIn(kernel, statements, 'before');
  yield;
  const after = findingsIn(kernel, statements, 'after');
  yield;
  const textsOf = (findings: readonly Finding[], side: DocumentSide): Map<number, string> => {
    const nodes = [...new Set(findings.flatMap(({ element, product }) => [...(element === null ? [] : [element]), ...(product?.kind === 'element' ? [product.index] : [])]))];
    put(wordsAsBytes(nodes));
    call('id_texts', isOlder(side));
    const texts = JSON.parse(text()) as string[];
    return new Map(nodes.map((node, at) => [node, texts[at]!]));
  };
  const texts = { before: textsOf(before, 'before'), after: textsOf(after, 'after') };
  call('changes', 0);
  const partners = pairsIn(list(4));
  const { findings, statuses } = compareFindings(before, after, (node, side) => texts[side].get(node)!, (node) => partners.get(node));
  put(argument([...statuses].flatMap(([node, details]) => details.flatMap(({ vulnerability, before, after }) => [node, vulnerability, before ?? '', after ?? '']))));
  call('note_statuses');
  return findings;
}

const pairsIn = (words: Uint32Array): Map<number, number> => new Map(Array.from({ length: words.length / 2 }, (_, at) => [word(words, at * 2), word(words, at * 2 + 1)]));

// The names have the order of `Kind` in kernel/src/difference.rs and of `Basis` in matching.rs.
const KINDS: readonly ChangeKind[] = ['added', 'removed', 'changed', 'same'];
const BASES: readonly (MatchKey | null)[] = [null, 'spdxId', 'packageUrl', 'name', 'content', 'root'];

export interface KernelChange {
  kind: ChangeKind;
  matchedBy: MatchKey | null;
}

export interface SideChanges {
  elements: ReadonlyMap<number, KernelChange>;
  // By the node of the relationship and the places of its two ends, joined with ":".
  edges: ReadonlyMap<string, KernelChange>;
  // The node in the shown document of each element of the older one that has a partner.
  newNodeOf: ReadonlyMap<number, number>;
}

export function changesOf({ calls: { call, list } }: Kernel, side: DocumentSide): SideChanges {
  call('changes', isOlder(side));
  const [nodes, codes, rows, rowCodes, partners] = [0, 1, 2, 3, 4].map(list) as [Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint32Array];
  const changeOf = (code: number): KernelChange => ({ kind: KINDS[code % 4]!, matchedBy: BASES[code >> 2]! });
  return {
    elements: new Map(Array.from(nodes, (node, at) => [node, changeOf(word(codes, at))])),
    edges: new Map(Array.from(rowCodes, (code, at) => [rows.subarray(at * 3, at * 3 + 3).join(':'), changeOf(code)])),
    newNodeOf: pairsIn(partners),
  };
}

// The details of a changed element of the shown document, or of a changed row of a relationship with the places of its two ends.
export function detailsOfChange({ calls: { call, text } }: Kernel, node: number, [from, to]: readonly [number, number] = [NONE, NONE]): Detail[] {
  call('change_details', node, from, to);
  return JSON.parse(text()) as Detail[];
}
