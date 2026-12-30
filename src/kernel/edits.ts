// The edits of the page, made by the TypeScript of src/model/ on the few elements that they read. What any number of elements can take part in is in the kernel: a removal, and which elements a relationship joins already.
import { cellEditor, PROTECTED, type CellEditor } from '../model/cell-edit.ts';
import type { CellSource } from '../model/cell.ts';
import { isReadOnly, primaryType } from '../model/classify.ts';
import { requiredCount } from '../model/conformance.ts';
import { elementId, endpoints, graphOf, parseDocument, withGraph, type SpdxDocument } from '../model/document.ts';
import { assignRelationships, changesReadOnly, createElement, createRelationship, removeProperty, renameElement, setProperty, type AssignmentRequest, type AssignmentResult, type DeleteImpact, type RelationshipInput } from '../model/edit.ts';
import { pasteFragment, type Pasted, type PasteRefusal } from '../model/fragment.ts';
import { ELEMENT_REFERENCE_KEYS, referenceIds } from '../model/integrity.ts';
import { str, type Json, type JsonObject } from '../model/json.ts';
import { judge, type JudgedPair, type Judgment } from '../model/judgment.ts';
import type { Candidate } from '../model/suggest.ts';
import { candidatesOf, impactIn } from './details.ts';
import { argument, operationsArgument, word, type Kernel, type Operation } from './kernel.ts';
import { findingsAfter, type Findings, type Given } from './rows.ts';
import { elementAt, elementsJson, idOfNode, isDefined, nodesOfId, renameOperations } from './view.ts';

function frame({ calls }: Kernel): number[] {
  calls.call('frame');
  return [...calls.words()];
}

const inOrder = (nodes: Iterable<number>): number[] => [...new Set(nodes)].sort((a, b) => a - b);

// JSON.stringify writes a lone surrogate, and nothing else, as \ud800 to \udfff.
const HALF = /(?<!\\)(?:\\\\)*\\ud[89a-f]/g;
const halvesOf = ({ do: name, key = '', text = '' }: Operation): number => [JSON.stringify(key), name === 'rename' ? JSON.stringify(text) : text].join().match(HALF)?.length ?? 0;

export function change({ calls }: Kernel, operations: readonly Operation[]): Uint32Array {
  calls.put(operationsArgument(operations));
  calls.accepted(calls.call('edit'));
  return calls.words();
}

// The elements that go because they refer to the removed one are not in `impact`. `withoutRootElement` are the collections that have elements and lost their last root element.
export interface Removed {
  impact: DeleteImpact;
  referrers: number;
  withoutRootElement: number[];
}

export function removeNode({ calls }: Kernel, node: number, withReferrers = false): Removed {
  calls.accepted(calls.call('remove_node', node, Number(withReferrers)));
  return { impact: impactIn(calls.list(0)), referrers: word(calls.list(1), 0), withoutRootElement: [...calls.list(2)] };
}

// What is kept for each version, as long as the kernel has the version. get and set are for the shown one.
export function perVersion<T>(side: Kernel, kept = new Map<number, T>()) {
  return {
    get: (): T | undefined => kept.get(side.facts().version),
    set(value: T): void {
      const { version, versions } = side.facts();
      for (const old of kept.keys()) if (!versions.includes(old)) kept.delete(old);
      kept.set(version, value);
    },
  };
}

// `replaced` is told how many lone surrogates of an edit became U+FFFD.
export function editing(side: Kernel, first: Findings, replaced?: (count: number) => void) {
  const findings = perVersion<Findings>(side);
  findings.set(first);
  const now = (): Findings => {
    const found = findings.get();
    if (!found) throw new Error('The version has no findings');
    return found;
  };
  // The nodes ascend, because the rules take the first SpdxDocument and the first CreationInfo. `others` stand for what else the rules find in the document.
  const partOf = (nodes: Iterable<number>, others: readonly JsonObject[] = [], isShort = false): SpdxDocument => {
    const part = parseDocument(`{"@graph":${elementsJson(side, nodes, isShort)}}`);
    return others.length === 0 ? part : withGraph(part, [...graphOf(part), ...others]);
  };
  const havingIds = (ids: readonly string[]): JsonObject[] => ids.map((spdxId) => ({ spdxId }));
  const definedIn = (ids: readonly string[]): JsonObject[] => havingIds(ids.filter((id) => isDefined(side, id)));
  const isTaken = (id: string, node: number): boolean => nodesOfId(side, id).some((other) => other !== node);
  // The lists of the shown version, because the fields of the next element offer the same ones.
  let lists = { version: -1, of: new Map<string, readonly Candidate[]>() };
  const candidates = (type: string, key: string): readonly Candidate[] => {
    const { version } = side.facts(), mark = `${type}\0${key}`;
    if (lists.version !== version) lists = { version, of: new Map() };
    const list = lists.of.get(mark) ?? candidatesOf(side, type, key);
    lists.of.set(mark, list);
    return list;
  };
  // removeElementCascade of src/model/edit.ts, and false for what is read-only.
  const remove = (node: number, withReferrers = false): Removed | false => !isReadOnly(elementAt(side, node)) && withFindings(() => removeNode(side, node, withReferrers));

  function operationsOf(nodes: readonly number[], before: SpdxDocument, after: SpdxDocument): Operation[] {
    const old = graphOf(before);
    return graphOf(after).flatMap((element, at): Operation[] => {
      const former = old[at];
      if (!former) return [{ do: 'append', text: JSON.stringify(element) }];
      if (former === element) return [];
      const node = nodes[at]!, keys = new Set([...Object.keys(former), ...Object.keys(element)]);
      return [...keys].filter((key) => former[key] !== element[key]).map((key) => (element[key] === undefined ? { do: 'unset', node, key } : { do: 'set', node, key, text: JSON.stringify(element[key]) }));
    });
  }

  function withFindings<T>(edit: () => T, judgedIds?: ReadonlySet<string>): T {
    const before = now(), result = edit();
    findings.set(findingsAfter(side, before, judgedIds));
    return result;
  }

  // Gives the nodes that the operations were for.
  function make(operations: readonly Operation[], judgedIds?: ReadonlySet<string>): Uint32Array {
    const nodes = withFindings(() => change(side, operations), judgedIds), halves = operations.reduce((sum, operation) => sum + halvesOf(operation), 0);
    if (halves > 0) replaced?.(halves);
    return nodes;
  }

  // For `append`: the SpdxDocument can list every element, so the part has none of them. New ids are in no list.
  const partToAppend = (nodes: readonly number[], others: readonly JsonObject[] = []): SpdxDocument => partOf(nodes, others, true);

  // Gives the nodes of the new elements.
  function append(nodes: readonly number[], before: SpdxDocument, after: SpdxDocument, judgedIds?: ReadonlySet<string>): number[] {
    const operations = operationsOf(nodes, before, after).flatMap((operation): Operation[] => {
      if (operation.key !== 'element') return [operation];
      return (JSON.parse(operation.text!) as Json[]).map((id) => ({ ...operation, do: 'insert', text: JSON.stringify(id) }));
    });
    return [...make(operations, judgedIds).slice(graphOf(before).length - graphOf(after).length)];
  }

  // The ids of elements that references in the text name. A text that is no JSON is refused later.
  function idsIn(text: string): string[] {
    const named = new Set<string>();
    const read = (value: Json, key: string): void => {
      if (typeof value === 'string') { if (ELEMENT_REFERENCE_KEYS.has(key)) named.add(value); }
      else if (Array.isArray(value)) for (const item of value) read(item, key);
      else if (value !== null && typeof value === 'object') for (const field of Object.keys(value)) read(value[field]!, field);
    };
    try {
      read(JSON.parse(text) as Json, '');
    } catch {
      return [];
    }
    const ids = [...named];
    side.calls.put(argument(ids));
    side.calls.call('known');
    const known = side.calls.words();
    return ids.filter((_, at) => known[at] === 1);
  }

  function apply(nodes: readonly number[], before: SpdxDocument, after: SpdxDocument, at: number): boolean {
    if (changesReadOnly(before, after, at)) return false;
    make(operationsOf(nodes, before, after));
    return true;
  }

  // An id names its first node.
  const idIfFirstOfId = (node: number): string | null => {
    const id = idOfNode(side, node);
    return id !== null && nodesOfId(side, id)[0] === node ? id : null;
  };
  // How an assessment names the vulnerability of `group`, or null if it cannot.
  function vulnerabilityOf(group: string): JudgedPair['vulnerability'] | null {
    const { label, nodes, outsideId } = now().given.groups.get(group)!;
    if (nodes.length === 0) return outsideId === null ? { name: label } : { id: outsideId };
    const id = nodes.map(idIfFirstOfId).find((id) => id !== null);
    return id === undefined ? null : { id };
  }
  // The pair of a vulnerability and a package, or null if no assessment can be about it alone.
  function judgedPair(group: string, node: number): JudgedPair | null {
    const vulnerability = vulnerabilityOf(group), product = idIfFirstOfId(node), flaw = now().given.flaws.get(node)?.find((flaw) => flaw.group === group);
    const assessments = flaw ? flaw.assessments : [];
    if (product === null || vulnerability === null || assessments === null || assessments.some((at) => idIfFirstOfId(at) === null)) return null;
    return { vulnerability, product, assessments };
  }

  return {
    given: (): Given => now().given,
    judgedIds: (): ReadonlySet<string> => now().judgedIds,
    canJudge: (group: string, node: number): boolean => judgedPair(group, node) !== null,
    canName: (group: string): boolean => vulnerabilityOf(group) !== null,
    // For a pair that can be judged.
    judge(group: string, node: number, judgment: Judgment): void {
      const pair = judgedPair(group, node)!, nodes = inOrder([...frame(side), ...pair.assessments]), held = pair.assessments.map((at) => elementAt(side, at));
      const named = [pair.product, ...('id' in pair.vulnerability ? [pair.vulnerability.id] : []), ...held.flatMap((assessment) => [...endpoints(assessment).from, str(assessment, 'security_assessedElement'), str(assessment, 'suppliedBy')])];
      const before = partToAppend(nodes, definedIn([...new Set(named)].filter((id) => id !== '')));
      const { document, ids } = judge(before, { ...pair, assessments: pair.assessments.map((at) => nodes.indexOf(at)) }, judgment);
      append(nodes, before, document, new Set([...now().judgedIds, ...ids]));
    },
    editor({ index, key }: CellSource): CellEditor {
      const part = partOf([index]), editor = cellEditor(part, { index: 0, key });
      return editor.kind === 'text' ? { ...editor, candidates: () => candidates(primaryType(graphOf(part)[0]!), key) } : editor;
    },

    isTaken,
    candidates,

    // set, unset and remove give false for what is read-only.
    set({ index, key }: CellSource, value: Json): boolean {
      const own = partOf([index]), element = graphOf(own)[0]!, former = element[key];
      const id = element['spdxId'], isBeside = key === '@id' && typeof id === 'string';
      // A reference to an id that stands under both keys names the spdxId.
      if ((key === 'spdxId' || key === '@id') && typeof former === 'string' && typeof value === 'string' && former !== value && !(isBeside && former === id) && !isTaken(former, index)) {
        // A read-only element inside can name the former id too.
        if (changesReadOnly(own, renameElement(own, 0, key, value, new Map()).document, 0)) return false;
        const renames = renameOperations(side, index, former, value), setId = (id: Json): Operation => ({ do: 'set', node: index, key: 'spdxId', text: JSON.stringify(id) });
        // The library renames an `@id` only of a node without an `spdxId`.
        make(isBeside ? [setId(null), ...renames.filter((operation) => operation.do === 'rename' || operation.node !== index), setId(id)] : renames);
        return true;
      }
      // The SpdxDocument can name every element, so it is read only for a value with references, whose unknown ids it must import.
      const named = referenceIds(key, value), nodes = inOrder([index, ...(named.length > 0 ? frame(side) : [])]), at = nodes.indexOf(index);
      const before = partOf(nodes, definedIn(named));
      return apply(nodes, before, setProperty(before, at, key, value), at);
    },
    unset(node: number, key: string): boolean {
      const before = partOf([node]);
      return apply([node], before, removeProperty(before, 0, key), 0);
    },
    // The sources whose property the element has and can lose: not its name, nothing that its class requires, and nothing read-only.
    clearable(sources: readonly CellSource[]): CellSource[] {
      const keyAt = new Map(sources.map(({ index, key }) => [index, key])), nodes = inOrder(keyAt.keys()), STEP = 1000, found: CellSource[] = [];
      for (let start = 0; start < nodes.length; start += STEP) {
        const some = nodes.slice(start, start + STEP), part = partOf(some);
        graphOf(part).forEach((element, at) => {
          const index = some[at]!, key = keyAt.get(index)!;
          if (Object.hasOwn(element, key) && key !== 'name' && !PROTECTED.has(key) && requiredCount(primaryType(element), key) === 0 && !isReadOnly(element) && !changesReadOnly(part, removeProperty(part, at, key), at)) found.push({ index, key });
        });
      }
      return found;
    },
    // For what `clearable` gave.
    clear(sources: readonly CellSource[]): void {
      make(sources.map(({ index, key }) => ({ do: 'unset', node: index, key })));
    },
    // Gives the node of the new element. References that it requires name the element `about`, if they can.
    add(type: string, name: string, newId?: () => string, about?: number): number {
      const nodes = inOrder([...frame(side), ...(about === undefined ? [] : [about])]), before = partToAppend(nodes);
      return append(nodes, before, createElement(before, { type, name, ...(about !== undefined && { about: nodes.indexOf(about) }) }, newId))[0]!;
    },
    // Gives the node of the new relationship.
    relate(input: RelationshipInput): number {
      const nodes = frame(side), before = partToAppend(nodes, definedIn([input.from, ...input.to]));
      return append(nodes, before, createRelationship(before, input))[0]!;
    },
    // Joins each selected node to the target, or the target to each. What is joined already is skipped.
    assign({ selected, target, relationshipType, direction }: AssignmentRequest): Omit<AssignmentResult, 'document'> {
      const nodes = inOrder([...frame(side), target, ...selected]), places = new Map(nodes.map((node, at) => [node, at])), part = partToAppend(nodes), type = relationshipType.trim();
      const idsOf = (of: Iterable<number>): string[] => Array.from(of, (node) => elementId(graphOf(part)[places.get(node)!]!) ?? '');
      side.calls.put(argument([type, ...selected]));
      side.calls.call('joined_already', target, Number(direction === 'out'));
      // One relationship stands for all of them.
      const [from, to] = direction === 'out' ? [idsOf(side.calls.words()), idsOf([target])] : [idsOf([target]), idsOf(side.calls.words())];
      const before = withGraph(part, [...graphOf(part), { type: 'Relationship', from, to, relationshipType: type }]);
      const { document, created, skipped } = assignRelationships(before, { selected: selected.map((node) => places.get(node)!), target: places.get(target)!, relationshipType, direction });
      if (created > 0) append(nodes, before, document);
      return { created, skipped };
    },
    // `added` are the nodes of the new elements that are no relationships.
    paste(text: string): Omit<Pasted, 'document'> | PasteRefusal {
      const nodes = frame(side), before = partToAppend(nodes, havingIds(idsIn(text))), pasted = pasteFragment(before, text);
      if ('refused' in pasted) return pasted;
      const { document, added, ...counts } = pasted, made = append(nodes, before, document), start = graphOf(before).length;
      return { ...counts, added: added.map((at) => made[at - start]!) };
    },
    remove,
  };
}
