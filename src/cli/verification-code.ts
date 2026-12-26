import { createHash } from 'node:crypto';
import type { Assets } from '../assets.ts';
import { readDocument, writing, type ChunkSource, type InputProblems } from '../convert/input.ts';
import { isKindOf, primaryType } from '../model/classify.ts';
import { elementId, endpoints, graphOf, indentedPieces, withGraph, type SpdxDocument } from '../model/document.ts';
import { documentIndex, firstById, inlineOrReferencedNodes, referenceOf, type DocumentIndex } from '../model/index.ts';
import { bareObject, isNode, type Json, type JsonObject } from '../model/json.ts';
import { relationshipsOf } from '../model/links.ts';
import { nodeLabel } from '../model/tabs.ts';
import type { Output } from './output.ts';

function verificationCode(fileSha1: readonly string[]): string {
  const sorted = fileSha1.map((value) => value.toLowerCase()).sort();
  return createHash('sha1').update(sorted.join(''), 'ascii').digest('hex');
}

export interface Rehashed {
  problems: InputProblems;
  recomputed: number;
  changed: number;
  skipped: readonly string[];
  write(put: Output['put']): Promise<void>;
}

export async function rehash(source: ChunkSource, _assets: Pick<Assets, 'kernel'>): Promise<Rehashed> {
  const { document: read, problems } = await readDocument(source), { document, ...found } = recomputeVerificationCodes(read);
  return {
    problems,
    ...found,
    write: (put) => writing('An item of @graph or the root without @graph', (async () => {
      for (const piece of indentedPieces(document)) await put(piece);
    })()),
  };
}

function sha1Of(index: DocumentIndex, file: JsonObject): string | null {
  for (const method of inlineOrReferencedNodes(index, file['verifiedUsing'])) {
    if (method['type'] !== 'Hash' || method['algorithm'] !== 'sha1') continue;
    const value = method['hashValue'];
    if (typeof value === 'string' && /^[0-9a-fA-F]{40}$/.test(value)) return value;
  }
  return null;
}

function verificationCodeFiles(index: DocumentIndex, packageId: string): JsonObject[] {
  const seen = new Set<string>();
  const files: JsonObject[] = [];
  const holders = [packageId];
  for (let next = 0; next < holders.length; next += 1) {
    const holder = holders[next] ?? '';
    for (const at of relationshipsOf(index, holder)) {
      const relationship = index.graph[at];
      if (relationship?.['relationshipType'] !== 'contains' || !endpoints(relationship).from.includes(holder)) continue;
      for (const id of endpoints(relationship).to) {
        const target = firstById(index, id);
        if (seen.has(id) || !target || !isKindOf(primaryType(target), 'software_File')) continue;
        seen.add(id);
        if (target['software_fileKind'] === 'directory') holders.push(id);
        else files.push(target);
      }
    }
  }
  return files;
}

function plainName(name: string): string {
  return name.startsWith('./') ? name.slice(2) : name;
}

function recomputeVerificationCodes(doc: SpdxDocument): Omit<Rehashed, 'problems' | 'write'> & { document: SpdxDocument } {
  const index = documentIndex(doc);
  const graph = graphOf(doc);
  const skipped: string[] = [];
  let recomputed = 0;
  let changed = 0;
  const next = graph.map((obj) => {
    const methods = obj['verifiedUsing'];
    if (!isKindOf(primaryType(obj), 'software_Package') || !inlineOrReferencedNodes(index, methods).some((method) => method['type'] === 'PackageVerificationCode')) return obj;
    const label = nodeLabel(obj);
    const id = elementId(obj);
    const files = id === undefined ? [] : verificationCodeFiles(index, id);
    let touched = false;
    const rewritten = (Array.isArray(methods) ? methods : [methods ?? null]).map((method): Json => {
      const reference = referenceOf(method);
      if (reference !== undefined) {
        if (inlineOrReferencedNodes(index, method)[0]?.['type'] === 'PackageVerificationCode') skipped.push(`${label}: the code is a reference to ${reference}, and only a code written in the package is computed`);
        return method;
      }
      if (!isNode(method) || method['type'] !== 'PackageVerificationCode') return method;
      if (method['algorithm'] !== 'sha1') {
        skipped.push(`${label}: the code uses ${String(method['algorithm'])}, and only a sha1 code is computed`);
        return method;
      }
      const excluded = method['packageVerificationCodeExcludedFile'];
      const left = new Set((Array.isArray(excluded) ? excluded : []).filter((name): name is string => typeof name === 'string').map(plainName));
      const counted = files.filter((file) => typeof file['name'] !== 'string' || !left.has(plainName(file['name'])));
      if (counted.length === 0) {
        skipped.push(`${label}: the package contains no file to compute the code from`);
        return method;
      }
      const lacking = counted.filter((file) => sha1Of(index, file) === null);
      if (lacking.length > 0) {
        skipped.push(`${label}: ${lacking.length} of ${counted.length} files have no SHA-1 hash, the first is ${nodeLabel(lacking[0] ?? obj)}`);
        return method;
      }
      const value = verificationCode(counted.map((file) => sha1Of(index, file) ?? ''));
      recomputed += 1;
      if (method['hashValue'] === value) return method;
      changed += 1;
      touched = true;
      const copy = bareObject();
      for (const key of Object.keys(method)) {
        const held = method[key];
        if (held !== undefined) copy[key] = held;
      }
      copy['hashValue'] = value;
      return copy;
    });
    if (!touched) return obj;
    const copy = bareObject();
    for (const key of Object.keys(obj)) {
      const held = obj[key];
      if (held !== undefined) copy[key] = key !== 'verifiedUsing' ? held : Array.isArray(methods) ? rewritten : rewritten[0] ?? held;
    }
    return copy;
  });
  return { document: changed > 0 ? withGraph(doc, next) : doc, recomputed, changed, skipped };
}
