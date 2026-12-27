// Computes package verification codes again.
import { createHash } from 'node:crypto';
import type { Assets } from '../assets.ts';
import type { ChunkSource, InputProblems } from '../convert/input.ts';
import { paced, read, refusing } from '../convert/kernel-stream.ts';
import { elementJson, type Operation } from '../kernel/index.ts';
import { isKindOf, primaryType } from '../model/classify.ts';
import { elementId } from '../model/document.ts';
import { inlineOrReferencedNodes, referenceOf, type NodeLookup } from '../model/index.ts';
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

const READ = ['type', 'spdxId', '@id', 'name', 'verifiedUsing', 'algorithm', 'hashValue'];

interface CountedFile {
  label: string;
  name: string | undefined;
  sha1: string | undefined;
}

function sha1Of(lookup: NodeLookup, file: JsonObject): string | undefined {
  return inlineOrReferencedNodes(lookup, file['verifiedUsing'])
    .filter((method) => method['type'] === 'Hash' && method['algorithm'] === 'sha1')
    .map((method) => method['hashValue'])
    .find((value): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value))?.toLowerCase();
}

// The method with its new code, itself if the code is right, or why there is none.
function computed(method: Json, files: readonly CountedFile[]): JsonObject | string {
  const reference = referenceOf(method);
  if (reference !== undefined || !isNode(method)) return `the code is a reference to ${reference}, and only a code written in the package is computed`;
  if (method['algorithm'] !== 'sha1') return `the code uses ${String(method['algorithm'])}, and only a sha1 code is computed`;
  const names = method['packageVerificationCodeExcludedFile'];
  const excluded = new Set((Array.isArray(names) ? names : []).filter((name) => typeof name === 'string').map(plainName));
  const counted = files.filter(({ name }) => name === undefined || !excluded.has(plainName(name)));
  if (counted.length === 0) return 'the package contains no file to compute the code from';
  const lacking = counted.filter(({ sha1 }) => sha1 === undefined);
  if (lacking.length > 0) return `${lacking.length} of ${counted.length} files have no SHA-1 hash, the first is ${lacking[0]!.label}`;
  const hashValue = createHash('sha1').update(counted.map(({ sha1 }) => sha1).sort().join(''), 'ascii').digest('hex');
  return method['hashValue'] === hashValue ? method : { ...method, hashValue };
}

export async function rehash(source: ChunkSource, assets: Pick<Assets, 'kernel'>): Promise<Rehashed> {
  const instance = assets.kernel().start();
  return refusing('', async () => {
    const { reading, problems } = await read(source, instance), operations: Operation[] = [], skipped: string[] = [];
    let recomputed = 0, changed = 0;

    // What the items of verifiedUsing refer to. Each node crosses once, because many files can name a long one.
    const named: JsonObject[] = [], places = new Map<string | undefined, number>();
    const lookup: NodeLookup = { at: (place) => named[place], first: (id) => places.get(id) };
    async function* elementsOf(type: string) {
      for await (const { nodes, elements } of paced(reading.elements(type, READ))) {
        const references = elements.flatMap(({ verifiedUsing = [] }) => verifiedUsing).map(referenceOf);
        for (const node of reading.named(new Set(references.filter((id) => id !== undefined && !places.has(id)) as string[]))) places.set(elementId(node), named.push(node) - 1);
        yield elements.map((element, i) => ({ node: nodes[i]!, element }));
      }
    }

    const packages: { node: number; element: JsonObject; methods: Json[]; codes: number[] }[] = [];
    for await (const elements of elementsOf('software_Package')) {
      for (const { node, element } of elements) {
        const { verifiedUsing = [] } = element, methods = Array.isArray(verifiedUsing) ? verifiedUsing : [verifiedUsing];
        const codes = [...methods.keys()].filter((at) => inlineOrReferencedNodes(lookup, [methods[at]!])[0]?.['type'] === 'PackageVerificationCode');
        if (codes.length > 0 && isKindOf(primaryType(element), 'software_Package')) packages.push({ node, element, methods, codes });
      }
    }
    const files = new Map<number, CountedFile>();
    if (packages.length > 0) {
      for await (const elements of elementsOf('software_File')) {
        for (const { node, element } of elements) {
          const { name } = element;
          files.set(node, { label: nodeLabel(element), name: typeof name === 'string' ? name : undefined, sha1: sha1Of(lookup, element) });
        }
      }
    }
    for await (const { node, element, methods, codes } of paced(packages)) {
      const contained = Array.from(reading.files(node), (file) => files.get(file)!), before = changed;
      for await (const at of paced(codes)) {
        const method = methods[at]!, code = computed(method, contained);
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
    return {
      problems, recomputed, changed, skipped,
      write: (put) => refusing('', async () => {
        for await (const piece of paced(reading.json(operations))) await put(piece);
      }),
    };
  });
}
