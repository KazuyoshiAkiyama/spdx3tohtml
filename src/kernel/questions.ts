// What the page asks about an edit before it is made: the dialog of a removal, the types that a new relationship can have, and what a copy takes.
import { relationshipEnds, type DeleteImpact, type RelationshipEnd, type RootCandidate } from '../model/edit.ts';
import { parseDocument } from '../model/document.ts';
import { copyFragment, type Copied } from '../model/fragment.ts';
import { legalRelationshipClasses, legalRelationshipTypes, type RelationshipClassChoice } from '../model/relationship-rules.ts';
import { impactIn } from './details.ts';
import { matchesOf } from './graph.ts';
import { word, wordsAsBytes, type Kernel } from './kernel.ts';
import { elementsJson } from './view.ts';

// `referrers` go too if the user wants it, and then `total` elements go.
export interface Removal {
  impact: DeleteImpact;
  referrers: readonly { index: number; type: string; name: string; keys: readonly string[] }[];
  total: number;
}

export function removalOf({ calls }: Kernel, node: number): Removal {
  calls.call('removal', node);
  return { impact: impactIn(calls.list(0)), total: word(calls.list(1), 0), referrers: JSON.parse(calls.text()) as Removal['referrers'] };
}

// The elements that can become the rootElement of a collection.
export function rootCandidatesOf({ calls }: Kernel, node: number): RootCandidate[] {
  calls.call('root_candidates', node);
  return JSON.parse(calls.text()) as RootCandidate[];
}

// Not all elements at once, because the memory of the kernel never gets smaller.
const ELEMENTS_AT_ONCE = 1 << 11;

// relationshipEnds of src/model/edit.ts, of the whole document. A caller can end the task between two steps, but an edit between them ends the question.
// shortcut: it reads each element as a whole for its id, type and name. The kernel can give only those if the dialogs open too slowly.
export function* relationshipEndsOf(side: Kernel): Generator<void, RelationshipEnd[]> {
  const nodes = yield* matchesOf(side, { style: 'full' }), found: RelationshipEnd[] = [];
  for (let from = 0; from < nodes.length; from += ELEMENTS_AT_ONCE) {
    const read = nodes.subarray(from, from + ELEMENTS_AT_ONCE);
    for (const end of relationshipEnds(parseDocument(`{"@graph":${elementsJson(side, read, true)}}`))) found.push({ ...end, index: read[end.index]! });
    yield;
  }
  return found;
}

// The two elements, and what joins them already. An element is not joined to itself.
function pairOf({ calls }: Kernel, source: number, target: number) {
  calls.call('pair', source, target);
  return parseDocument(calls.text());
}
export const legalTypesOf = (side: Kernel, source: number, target: number): string[] => (source === target ? [] : legalRelationshipTypes(pairOf(side, source, target), 0, 1));
export const legalClassesOf = (side: Kernel, source: number, target: number): RelationshipClassChoice[] => (source === target ? [] : legalRelationshipClasses(pairOf(side, source, target), 0, 1));

// copyFragment of src/model/fragment.ts, on what it reads of the document.
export function copiedOf(side: Kernel, nodes: readonly number[], onlyPastable = true): Copied {
  const { calls } = side, chosen = new Set(nodes);
  calls.put(wordsAsBytes(chosen));
  calls.call('fragment');
  const read = calls.words();
  calls.call('context');
  const context = calls.text();
  return copyFragment(parseDocument(`{${context && `"@context":${context},`}"@graph":${elementsJson(side, read)}}`), [...read.keys()].filter((at) => chosen.has(read[at]!)), onlyPastable);
}

// What the details panel copies, also of an element that no paste takes.
export const copyOf = (side: Kernel, node: number): string => copiedOf(side, [node], false).text;
