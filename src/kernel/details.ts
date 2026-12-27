// What the details panel shows of an element, from the answers of the kernel. The rules that read few elements are those of src/model/.
import type { DeleteImpact } from '../model/edit.ts';
import { documentIndex } from '../model/index.ts';
import { elementId, graphOf, parseDocument } from '../model/document.ts';
import { copyFragment } from '../model/fragment.ts';
import type { Inspected } from '../model/inspect.ts';
import { listedText, type LicenseTexts } from '../model/license-texts.ts';
import type { PopupRelationship, RelatedKind, RelatedList } from '../model/popup.ts';
import { hasPropertyCandidates, propertyVocabulary, type Candidate } from '../model/suggest.ts';
import { licenseNotes } from '../model/tables.ts';
import { word, type Kernel } from './kernel.ts';
import { defined, elementsJson, textsAt } from './view.ts';

const NO_ELEMENTS = { root: { '@graph': [] } };

type Counts = [type: string, count: number][];

// Does a step of what the first question about an element would wait for. True if all is done.
export const prepareReferences = ({ calls: { call } }: Kernel): boolean => call('prepare_references') === 1;

// `loops` are the relationships from only the element to itself.
export function detailsOf(side: Kernel, node: number, licenseTexts: LicenseTexts | null): { shown: Inspected; related: Record<RelatedKind, RelatedList>; loops: number[] } {
  const { calls: { call, list, text } } = side;
  call('details', node);
  const nodes = [node, ...list(0)], loops = [...list(1)], { out, in: into, related } = JSON.parse(text()) as { out: Counts; in: Counts; related: Record<RelatedKind, RelatedList> };
  // The element comes first, and again if one of its license relationships names it.
  const [element, ...rest] = graphOf(parseDocument(`{"@graph":${elementsJson(side, nodes)}}`));
  // As relationLines, which finds nothing for an empty id.
  const relations: PopupRelationship[] = elementId(element!) === '' ? [] : [
    ...out.map(([type, count]) => ({ direction: 'out' as const, type, count, text: `${type} → ${count}` })),
    ...into.map(([type, count]) => ({ direction: 'in' as const, type, count, text: `← ${type} ${count}` })),
  ];
  const nodeOf = (at: number): number => nodes[at + 1]!;
  const licenses = licenseNotes(documentIndex({ root: { '@graph': rest } }), element!).map((note) => ({
    ...note, relationship: nodeOf(note.relationship), licenses: note.licenses.map((chip) => ({ ...chip, index: chip.index === null ? null : nodeOf(chip.index) })),
  }));
  return { shown: { index: node, element: element!, linked: { relations, licenses }, listed: listedText(licenseTexts, element!) }, related, loops };
}

// deleteImpact of src/model/edit.ts.
export function impactOf({ calls }: Kernel, node: number): DeleteImpact {
  calls.call('impact', node);
  const [removed, changed, properties, listed] = calls.words() as unknown as [number, number, number, number];
  return { removed, changed, properties, listed };
}

// copyFragment needs only these parts of the document: the element, its loops, the blank nodes in use and the context.
export function copyOf(side: Kernel, node: number, loops: readonly number[]): string {
  const nodes = [...new Set([node, ...loops])];
  for (const next of nodes) {
    JSON.parse(elementsJson(side, [next]), (_, value: unknown) => {
      if (typeof value === 'string' && value.startsWith('_:')) nodes.push(...[...defined(side, value).nodes].filter((found) => !nodes.includes(found)));
      return value;
    });
  }
  nodes.sort((a, b) => a - b);
  side.calls.call('context');
  const context = side.calls.text();
  return copyFragment(parseDocument(`{${context && `"@context":${context},`}"@graph":${elementsJson(side, nodes)}}`), [nodes.indexOf(node)], false).text;
}

const isIdentity = (key: string): boolean => key === 'spdxId' || key === '@id';

function askValues({ calls: { call, put } }: Kernel, key: string, any: 0 | 1): boolean {
  put(new TextEncoder().encode(key));
  return call('values', any) === 1;
}

// As hasPropertyCandidates of src/model/suggest.ts. A value that is itself a candidate needs no question about all elements.
export const hasCandidates = (side: Kernel, type: string, key: string, shown: string): boolean =>
  hasPropertyCandidates(NO_ELEMENTS, type, key, shown) || (!isIdentity(key) && askValues(side, key, 1));

// propertyCandidates of src/model/suggest.ts.
export function candidatesOf(side: Kernel, type: string, key: string): readonly Candidate[] {
  if (isIdentity(key)) return [];
  askValues(side, key, 0);
  const { list } = side.calls, counts = list(1), vocabulary = propertyVocabulary(type, key);
  let values = textsAt(side, list(0)).map((value, at): Candidate => ({ value, count: word(counts, at) }));
  // Only an edit gives a string that comes twice, and a Map of all strings takes a fifth of the time.
  if (side.facts().version > 1) {
    const merged = new Map<string, Candidate>();
    for (const { value, count } of values) merged.set(value, { value, count: count + (merged.get(value)?.count ?? 0) });
    values = [...merged.values()];
  }
  const listed = vocabulary.map((value) => values.find((known) => known.value === value) ?? { value, count: 0 });
  return [...listed, ...values.filter(({ value }) => !vocabulary.includes(value)).sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1))];
}
