import { isKindOf, primaryType } from '../../src/model/classify.ts';
import { elementId, graphOf, refIds, withGraph, type SpdxDocument } from '../../src/model/document.ts';
import type { DeleteImpact, RelationshipEnd, RootCandidate } from '../../src/model/edit.ts';
import { documentIndex } from '../../src/model/index.ts';
import { withKey } from '../../src/model/integrity.ts';
import { bareObject, type Json, type JsonObject } from '../../src/model/json.ts';
import { relationshipsOf } from '../../src/model/links.ts';
import { nodeLabel } from '../../src/model/tabs.ts';
import { MEMBER_KEYS, withoutMember } from './integrity.ts';
import { eachReferrer } from './links.ts';

interface DeleteReferrer {
  index: number;
  keys: string[];
}

interface DeletePlan {
  drop: Set<number>;
  rewrite: Map<number, JsonObject>;
  impact: DeleteImpact;
  named: Map<number, Set<string>>;
}

export function deleteImpact(doc: SpdxDocument, index: number): DeleteImpact {
  return planDelete(doc, index, false).impact;
}

export function deleteReferrers(doc: SpdxDocument, index: number): DeleteReferrer[] {
  const alone = planDelete(doc, index, false);
  const full = planDelete(doc, index, true);
  return [...full.named]
    .filter(([position]) => !alone.drop.has(position))
    .sort(([left], [right]) => left - right)
    .map(([position, keys]) => ({ index: position, keys: [...keys] }));
}

interface DeleteResult {
  document: SpdxDocument;
  impact: DeleteImpact;
  referrers: number;
  withoutRootElement: number[];
}

export function removeElementCascade(doc: SpdxDocument, index: number, withReferrers = false): DeleteResult {
  const graph = graphOf(doc);
  if (index < 0 || index >= graph.length) return { document: doc, impact: { removed: 0, changed: 0, properties: 0, listed: 0, imports: 0 }, referrers: 0, withoutRootElement: [] };
  const plan = planDelete(doc, index, withReferrers);
  const next: JsonObject[] = [];
  const withoutRootElement: number[] = [];
  graph.forEach((obj, position) => {
    if (plan.drop.has(position)) return;
    const rewritten = plan.rewrite.get(position);
    if (rewritten && collectionsWithoutRootElement(obj, rewritten)) withoutRootElement.push(next.length);
    next.push(rewritten ?? obj);
  });
  return { document: withGraph(doc, next), impact: plan.impact, referrers: plan.named.size, withoutRootElement };
}

function collectionsWithoutRootElement(before: JsonObject, after: JsonObject): boolean {
  return refIds(before['rootElement']).length > 0 && refIds(after['rootElement']).length === 0 && refIds(after['element']).length > 0;
}

function isSharedId(found: { byId: ReadonlyMap<string, readonly number[]> }, id: string): boolean {
  return (found.byId.get(id)?.length ?? 0) > 1;
}

function planDelete(doc: SpdxDocument, index: number, withReferrers: boolean): DeletePlan {
  const found = documentIndex(doc);
  const plan: DeletePlan = { drop: new Set([index]), rewrite: new Map(), impact: { removed: 0, changed: 0, properties: 0, listed: 0, imports: 0 }, named: new Map() };
  const cascaded: string[] = [];
  const queue = [index];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const target = found.graph[next];
    const id = target ? elementId(target) : undefined;
    if (id === undefined || isSharedId(found, id)) continue;
    cascaded.push(id);
    for (const position of relationshipsOf(found, id)) {
      if (plan.drop.has(position)) continue;
      const rewritten = plan.rewrite.get(position);
      const relationship = rewritten ?? found.graph[position];
      if (!relationship) continue;
      const from = withoutId(relationship['from'], id);
      const to = withoutId(relationship['to'], id);
      if (from.left === 0 || to.left === 0) {
        plan.drop.add(position);
        plan.impact.removed += 1;
        if (rewritten) {
          plan.rewrite.delete(position);
          plan.impact.changed -= 1;
        }
        queue.push(position);
        continue;
      }
      if (!from.removed && !to.removed) continue;
      const trimmed = bareObject();
      for (const key of Object.keys(relationship)) {
        const kept = key === 'from' ? from.value : key === 'to' ? to.value : relationship[key];
        if (kept !== undefined) trimmed[key] = kept;
      }
      if (to.removed && trimmed['completeness'] === 'complete') trimmed['completeness'] = 'incomplete';
      plan.rewrite.set(position, trimmed);
      if (!rewritten) plan.impact.changed += 1;
    }
    if (!withReferrers) continue;
    eachReferrer(found, id, (source, key) => {
      if (MEMBER_KEYS.has(key)) return;
      if (plan.drop.has(source)) {
        plan.named.get(source)?.add(key);
        return;
      }
      plan.drop.add(source);
      plan.named.set(source, new Set([key]));
      if (plan.rewrite.delete(source)) plan.impact.changed -= 1;
      queue.push(source);
    });
  }
  const trimmed = new Set<number>();
  for (const id of cascaded) {
    eachReferrer(found, id, (source, key) => {
      if (plan.drop.has(source)) return;
      const holder = plan.rewrite.get(source) ?? found.graph[source];
      const left = MEMBER_KEYS.has(key) && holder ? withoutMember(holder[key], id) : undefined;
      if (!holder || left === undefined || left === holder[key]) {
        plan.impact.properties += 1;
        return;
      }
      plan.rewrite.set(source, withKey(holder, key, left));
      trimmed.add(source);
    });
  }
  plan.impact.listed = trimmed.size;
  for (const position of plan.drop) {
    const element = found.graph[position];
    if (element && primaryType(element) === 'SpdxDocument') plan.impact.imports += [element['import']].flat().filter((entry) => typeof entry === 'object' && entry !== null && !Array.isArray(entry)).length;
  }
  return plan;
}

function withoutId(value: Json | undefined, id: string): { value: Json | undefined; left: number; removed: boolean } {
  if (Array.isArray(value)) {
    const kept = value.filter((item) => item !== id);
    return { value: kept, left: kept.length, removed: kept.length < value.length };
  }
  if (value === id || value === undefined) return { value, left: 0, removed: value === id };
  return { value, left: 1, removed: false };
}

// What the dialogs offer to relate. Elements with the same identifier are each there.
export function relationshipEnds(doc: SpdxDocument): RelationshipEnd[] {
  return graphOf(doc).flatMap((obj, index) => {
    const id = obj['spdxId'];
    return typeof id === 'string' && id !== '' ? [{ index, id, type: primaryType(obj), name: nodeLabel(obj) }] : [];
  });
}

export function rootCandidates(doc: SpdxDocument, collection: JsonObject): RootCandidate[] {
  const found = documentIndex(doc);
  const candidates: RootCandidate[] = [];
  for (const id of new Set(refIds(collection['element']))) {
    const place = found.byId.get(id)?.[0];
    const member = place === undefined ? undefined : found.graph[place];
    if (!member) {
      candidates.push({ id, type: '', name: id });
      continue;
    }
    const type = primaryType(member);
    // The model does not let an SpdxDocument be a root.
    if (!isKindOf(type, 'SpdxDocument')) candidates.push({ id, type, name: nodeLabel(member) });
  }
  return candidates;
}
