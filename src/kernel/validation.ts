// What the validation reads, which is kernel/src/document.rs.
import type { JsonObject } from '../model/json.ts';
import type { ValidationSource } from '../model/validate.ts';
import type { Kernel } from './kernel.ts';
import { elementsJson } from './view.ts';

// The nodes of the members of @graph, in their order.
export function graphNodes({ calls }: Kernel): Uint32Array {
  calls.call('nodes');
  return calls.words();
}

// Reads the version that is shown at each step, so a run for another version must stop.
export function validationSource(kernel: Kernel): ValidationSource {
  const { call, text } = kernel.calls;
  call('root');
  return {
    root: JSON.parse(text()) as JsonObject,
    * members(size) {
      const nodes = graphNodes(kernel);
      for (let from = 0; from === 0 || from < nodes.length; from += size) yield JSON.parse(elementsJson(kernel, nodes.subarray(from, from + size))) as JsonObject[];
    },
  };
}
