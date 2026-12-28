import { candidatesOf, copyOf, detailsOf, hasCandidates, idOfNode, impactOf, popupOf, removalOf, rootCandidatesOf, type Kernel } from '../../src/kernel/index.ts';
import { primaryType } from '../../src/model/classify.ts';
import { elementId, graphOf, parseDocument, type SpdxDocument } from '../../src/model/document.ts';
import { copyFragment } from '../../src/model/fragment.ts';
import { documentIndex } from '../../src/model/index.ts';
import type { Inspected } from '../../src/model/inspect.ts';
import { inspect } from '../today/inspect.ts';
import { popupModel, type RelatedList } from '../../src/model/popup.ts';
import { hasPropertyCandidates, propertyCandidates } from '../../src/model/suggest.ts';
import { nodeLabel } from '../../src/model/tabs.ts';
import { same } from './kernel-views.ts';
import { deleteImpact, deleteReferrers, removeElementCascade, rootCandidates } from '../today/edit.ts';
import { relatedOf } from '../today/popup.ts';

const MOST = 400;

// Compares what the panel shows of elements that are spread over the document. `nodes` are their numbers in the kernel.
export function compareDetails(name: string, doc: SpdxDocument, side: Kernel, nodes: readonly number[]): void {
  const graph = graphOf(doc), source = documentIndex(doc), places = new Map(nodes.map((node, at) => [node, at])), placeOf = (node: number): number => places.get(node)!;
  // The kernel gives a number that is too large for JavaScript as null, as the export does.
  const written = parseDocument(JSON.stringify(doc.root));
  const placedList = ({ listed, total }: RelatedList): RelatedList => ({ total, listed: listed.map((other) => ({ ...other, index: placeOf(other.index) })) });
  const placed = ({ index, linked, ...rest }: Inspected): Inspected => ({
    ...rest, index: placeOf(index),
    linked: linked && { relations: linked.relations, licenses: linked.licenses.map((note) => ({ ...note, relationship: placeOf(note.relationship), licenses: note.licenses.map((chip) => ({ ...chip, index: chip.index === null ? null : placeOf(chip.index) })) })) },
  });
  const asked = new Map<string, [type: string, key: string]>();
  for (let at = 0; at < graph.length; at += Math.ceil(graph.length / MOST)) {
    const label = `${name}: details of ${at}`, node = nodes[at]!, { shown, related } = detailsOf(side, node, null);
    const today = inspect(source, at, null)!;
    same(label, { ...today, element: JSON.parse(JSON.stringify(today.element)) }, placed({ ...shown, element: JSON.parse(JSON.stringify(shown.element)) }));
    same(`${label}, referenced by`, relatedOf(source, at, 'referencedBy'), placedList(related.referencedBy));
    same(`${label}, references`, relatedOf(source, at, 'references'), placedList(related.references));
    same(`${label}, impact`, deleteImpact(doc, at), impactOf(side, node));
    const referrers = deleteReferrers(doc, at).map(({ index, keys }) => ({ index: nodes[index], type: primaryType(graph[index]!), name: nodeLabel(graph[index]!), keys }));
    same(`${label}, dialog of its removal`, { impact: deleteImpact(doc, at), referrers, total: graph.length - graphOf(removeElementCascade(doc, at, true).document).length }, removalOf(side, node));
    same(`${label}, root candidates`, rootCandidates(doc, graph[at]!), rootCandidatesOf(side, node));
    same(`${label}, copy`, copyFragment(doc, [at], false).text, copyOf(side, node));
    same(`${label}, popup`, popupModel(written, at), popupOf(side, node));
    same(`${label}, id`, elementId(graph[at]!) ?? null, idOfNode(side, node));
    for (const key of Object.keys(graph[at]!)) asked.set(`${primaryType(graph[at]!)} ${key}`, [primaryType(graph[at]!), key]);
  }
  for (const [label, [type, key]] of [...asked].slice(0, 60)) {
    same(`${name}: values of ${label}`, propertyCandidates(doc, type, key), candidatesOf(side, type, key));
    // The empty text is no value of a list, so the other elements decide.
    same(`${name}: there are values of ${label}`, hasPropertyCandidates(doc, type, key, ''), hasCandidates(side, type, key, ''));
  }
}
