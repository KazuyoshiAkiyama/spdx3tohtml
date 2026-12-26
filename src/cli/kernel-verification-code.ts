// Computes package verification codes again.
import { createHash } from 'node:crypto';
import type { Assets } from '../assets.ts';
import type { ChunkSource, InputProblems } from '../convert/input.ts';
import { paced, read, refusing } from '../convert/kernel-stream.ts';
import { elementJson, type Operation } from '../kernel/index.ts';
import { elementId } from '../model/document.ts';
import { inlineOrReferencedNodes, referenceOf } from '../model/index.ts';
import { isNode, type Json, type JsonObject } from '../model/json.ts';
import { nodeLabel } from '../model/tabs.ts';
import type { Output } from './output.ts';

export interface Rehashed {
  problems: InputProblems;
  recomputed: number;
  changed: number;
  skipped: readonly string[];
  write(put: Output['put']): Promise<void>;
}

const plainName = (name: string): string => (name.startsWith('./') ? name.slice(2) : name);

const READ = ['type', 'spdxId', '@id', 'name', 'verifiedUsing'];

export async function rehash(source: ChunkSource, assets: Pick<Assets, 'kernel'>): Promise<Rehashed> {
  const instance = assets.kernel().start();
  return refusing('', async () => {
    const { reading, problems } = await read(source, instance), operations: Operation[] = [], skipped: string[] = [];
    let recomputed = 0, changed = 0;

    // The method with its new code, itself if the code is right, or why there is none.
    async function computed(node: number, method: Json): Promise<JsonObject | string> {
      const reference = referenceOf(method);
      if (reference !== undefined || !isNode(method)) return `the code is a reference to ${reference}, and only a code written in the package is computed`;
      if (method['algorithm'] !== 'sha1') return `the code uses ${String(method['algorithm'])}, and only a sha1 code is computed`;
      const names = method['packageVerificationCodeExcludedFile'];
      const excluded = new Set((Array.isArray(names) ? names : []).filter((name) => typeof name === 'string').map(plainName));
      const hashes: string[] = [], lacking: string[] = [];
      for await (const files of paced(reading.files(node))) {
        for (const [id, name, sha1] of files) {
          if (name !== null && excluded.has(plainName(name))) continue;
          if (sha1 === null) lacking.push(name || id);
          else hashes.push(sha1.toLowerCase());
        }
      }
      const counted = hashes.length + lacking.length;
      if (counted === 0) return 'the package contains no file to compute the code from';
      if (lacking.length > 0) return `${lacking.length} of ${counted} files have no SHA-1 hash, the first is ${lacking[0]}`;
      const hashValue = createHash('sha1').update(hashes.sort().join(''), 'ascii').digest('hex');
      return method['hashValue'] === hashValue ? method : { ...method, hashValue };
    }
    for await (const { nodes, elements } of paced(reading.elements('software_Package', READ))) {
      const used = elements.map(({ verifiedUsing: value = [] }) => (Array.isArray(value) ? value : [value]));
      const named = reading.named(new Set(used.flatMap((methods) => methods.map(referenceOf).filter((id) => id !== undefined))));
      const places = new Map(named.map((method, at) => [elementId(method), at]));
      const lookup = { at: (place: number) => named[place], first: (id: string) => places.get(id) };
      for (const [i, methods] of used.entries()) {
        const node = nodes[i]!, element = elements[i]!, before = changed;
        for (const [at, method] of methods.entries()) {
          if (inlineOrReferencedNodes(lookup, [method])[0]?.['type'] !== 'PackageVerificationCode') continue;
          const code = await computed(node, method);
          if (typeof code === 'string') {
            skipped.push(`${nodeLabel(element)}: ${code}`);
            continue;
          }
          recomputed += 1;
          if (code === method) continue;
          changed += 1;
          methods[at] = code;
        }
        if (changed > before) operations.push({ do: 'set', node, key: 'verifiedUsing', text: elementJson(Array.isArray(element['verifiedUsing']) ? methods : methods[0]!) });
      }
    }
    return {
      problems, recomputed, changed, skipped,
      write: (put) => refusing('', async () => {
        for await (const piece of paced(reading.json(operations))) await put(piece);
      }),
    };
  });
}
