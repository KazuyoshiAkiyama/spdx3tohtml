export class StreamError extends Error {}

export type InputProblems = { replaced: boolean; inexactNumbers: number; halves: number };

export type ChunkSource = AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>;

export type Put = (text: string) => void | Promise<void>;

export function inputWarnings({ replaced, inexactNumbers, halves }: InputProblems, holder: string, prefix: string): string[] {
  return [
    ...(replaced ? [`${prefix}the input contained invalid UTF-8, and those bytes were replaced with U+FFFD`] : []),
    ...(halves > 0 ? [`${prefix}the input contained ${halves} ${halves === 1 ? 'character' : 'characters'} of which only one half was written (a lone surrogate such as \\ud800), replaced with U+FFFD`] : []),
    ...(inexactNumbers > 0 ? [`${prefix}${inexactNumbers} ${inexactNumbers === 1 ? 'number' : 'numbers'} in the input cannot be stored exactly, and ${holder} contains a different value`] : []),
  ];
}
