import { createHash } from 'node:crypto';
import { isKindOf, primaryType } from '../model/classify.ts';
import { elementId, endpoints, graphOf, withGraph, type SpdxDocument } from '../model/document.ts';
import { documentIndex } from '../model/index.ts';
import { bareObject, isJsonObject, type Json, type JsonObject } from '../model/json.ts';
import { nodeLabel } from '../model/presentation.ts';

// The package verification code of SPDX: the SHA-1 of the SHA-1 values of
// the files of a package, in lower case, sorted in ascending order and
// joined without a separator.
export function verificationCode(fileSha1: readonly string[]): string {
  const sorted = fileSha1.map((value) => value.toLowerCase()).sort();
  return createHash('sha1').update(sorted.join(''), 'ascii').digest('hex');
}

export interface Recomputed {
  document: SpdxDocument;
  // The packages whose code was computed again, and how many of them got
  // another value.
  recomputed: number;
  changed: number;
  // One line for each package that was left as it was, with the reason.
  skipped: readonly string[];
}

function sha1Of(file: JsonObject): string | null {
  const methods = file['verifiedUsing'];
  for (const method of Array.isArray(methods) ? methods : []) {
    if (!isJsonObject(method) || method['type'] !== 'Hash' || method['algorithm'] !== 'sha1') continue;
    const value = method['hashValue'];
    if (typeof value === 'string' && /^[0-9a-fA-F]{40}$/.test(value)) return value;
  }
  return null;
}

// A file name as an excluded-file entry may write it: with or without "./".
function plainName(name: string): string {
  return name.startsWith('./') ? name.slice(2) : name;
}

// Computes again every PackageVerificationCode that a package carries in
// its verifiedUsing. The files of a package are the File elements that a
// `contains` relationship from the package names, without the directories
// and without the files that the code lists in
// packageVerificationCodeExcludedFile. The code is the `hashValue` of the
// PackageVerificationCode, as SPDX 3 names it.
//
// A package is skipped, and keeps its code, when the code is not a SHA-1
// code, when the package contains no file, or when one of its files has no
// SHA-1 hash: a code over some of the files would be a wrong code.
export function recomputeVerificationCodes(doc: SpdxDocument): Recomputed {
  const index = documentIndex(doc);
  const graph = graphOf(doc);
  const skipped: string[] = [];
  let recomputed = 0;
  let changed = 0;
  const next = graph.map((obj) => {
    const methods = obj['verifiedUsing'];
    if (!isKindOf(primaryType(obj), 'software_Package') || !Array.isArray(methods)) return obj;
    if (!methods.some((method) => isJsonObject(method) && method['type'] === 'PackageVerificationCode')) return obj;
    const label = nodeLabel(obj);
    const id = elementId(obj);
    const files: JsonObject[] = [];
    for (const at of id === undefined ? [] : index.relationshipsById.get(id) ?? []) {
      const relationship = graph[at];
      if (!relationship || relationship['relationshipType'] !== 'contains') continue;
      const ends = endpoints(relationship);
      if (!ends.from.includes(id ?? '')) continue;
      for (const end of ends.to) {
        const target = graph[index.byId.get(end)?.[0] ?? -1];
        if (target && isKindOf(primaryType(target), 'software_File') && target['software_fileKind'] !== 'directory' && !files.includes(target)) files.push(target);
      }
    }
    let touched = false;
    const rewritten = methods.map((method): Json => {
      if (!isJsonObject(method) || method['type'] !== 'PackageVerificationCode') return method;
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
      const lacking = counted.filter((file) => sha1Of(file) === null);
      if (lacking.length > 0) {
        skipped.push(`${label}: ${lacking.length} of ${counted.length} files have no SHA-1 hash, the first is ${nodeLabel(lacking[0] ?? obj)}`);
        return method;
      }
      const value = verificationCode(counted.map((file) => sha1Of(file) ?? ''));
      recomputed += 1;
      if (method['hashValue'] === value) return method;
      changed += 1;
      touched = true;
      const copy = bareObject();
      for (const key of Object.keys(method)) {
        const held = method[key];
        if (held !== undefined) copy[key] = key === 'hashValue' ? value : held;
      }
      copy['hashValue'] = value;
      return copy;
    });
    if (!touched) return obj;
    const copy = bareObject();
    for (const key of Object.keys(obj)) {
      const held = obj[key];
      if (held !== undefined) copy[key] = key === 'verifiedUsing' ? rewritten : held;
    }
    return copy;
  });
  return { document: changed > 0 ? withGraph(doc, next) : doc, recomputed, changed, skipped };
}
