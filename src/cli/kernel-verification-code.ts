// Computes package verification codes again. The kernel holds the document, and gives each package with a code and its files.
import { createHash } from 'node:crypto';
import type { Assets } from '../assets.ts';
import type { ChunkSource, InputProblems } from '../convert/input.ts';
import { paced, read, refusing } from '../convert/kernel-stream.ts';
import { verificationCodes } from '../kernel/index.ts';
import { referenceOf } from '../model/index.ts';
import { isNode, type JsonObject } from '../model/json.ts';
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

export async function rehash(source: ChunkSource, assets: Pick<Assets, 'kernel'>): Promise<Rehashed> {
  const instance = assets.kernel().start();
  return refusing('', async () => {
    const { problems } = await read(source, instance), document = verificationCodes(instance);
    const skipped: string[] = [];
    let recomputed = 0, changed = 0;

    // The code, or why there is none.
    async function codeOf(node: number, method: JsonObject): Promise<{ value: string } | { problem: string }> {
      if (method['algorithm'] !== 'sha1') return { problem: `the code uses ${String(method['algorithm'])}, and only a sha1 code is computed` };
      const excluded = method['packageVerificationCodeExcludedFile'];
      const left = new Set((Array.isArray(excluded) ? excluded : []).filter((name) => typeof name === 'string').map(plainName));
      const hashes: string[] = [];
      let lacking = 0, firstLacking = '';
      for await (const files of paced(document.files(node))) {
        for (const [id, name, sha1] of files) {
          if (name !== null && left.has(plainName(name))) continue;
          if (sha1 !== null) hashes.push(sha1.toLowerCase());
          else if ((lacking += 1) === 1) firstLacking = name || id;
        }
      }
      const counted = hashes.length + lacking;
      if (counted === 0) return { problem: 'the package contains no file to compute the code from' };
      if (lacking > 0) return { problem: `${lacking} of ${counted} files have no SHA-1 hash, the first is ${firstLacking}` };
      return { value: createHash('sha1').update(hashes.sort().join(''), 'ascii').digest('hex') };
    }

    for await (const { node, element, codes } of paced(document.packages())) {
      const held = element['verifiedUsing']!, methods = Array.isArray(held) ? held : [held], before = changed;
      const skip = (problem: string): void => { skipped.push(`${nodeLabel(element)}: ${problem}`); };
      for (const at of codes) {
        const method = methods[at]!, reference = referenceOf(method);
        if (reference !== undefined || !isNode(method)) {
          skip(`the code is a reference to ${reference}, and only a code written in the package is computed`);
          continue;
        }
        const code = await codeOf(node, method);
        if ('problem' in code) {
          skip(code.problem);
          continue;
        }
        recomputed += 1;
        if (method['hashValue'] === code.value) continue;
        changed += 1;
        methods[at] = { ...method, hashValue: code.value };
      }
      if (changed > before) document.set(node, Array.isArray(held) ? methods : methods[0]!);
    }
    return {
      problems, recomputed, changed, skipped,
      write: (put) => refusing('', async () => {
        for await (const piece of paced(document.json())) await put(piece);
      }),
    };
  });
}
