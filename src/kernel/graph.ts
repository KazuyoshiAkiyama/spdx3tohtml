// The questions about the graph, which kernel/src/scope.rs answers.
import type { Kernel } from './kernel.ts';

// The nodes that belong to an element which limits the tabs and the graph, ascending. Itself is one of them.
export function scopeMembers({ calls }: Kernel, scope: number): Uint32Array {
  calls.call('scope', scope);
  return calls.words();
}
