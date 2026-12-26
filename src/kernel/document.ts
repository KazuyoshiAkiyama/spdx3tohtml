// The document as it comes in and goes out, which is kernel/src/document.rs.
import { callsOf, kernelOf, word, type Bytes, type Column, type Kernel } from './kernel.ts';

// Takes an image of the library of `length` bytes in chunks. A new start drops an opening that did not end. steps() opens it: the caller ends the task between two steps, or runs them through.
export function opening(instance: WebAssembly.Instance, length: number, onTrap?: (error: unknown) => void) {
  const calls = callsOf(instance, onTrap), { call, view, text } = calls, image = call('image_room', length) >>> 0;
  let at = 0;
  return {
    add(chunk: Uint8Array): void {
      view(image + at, chunk.length).set(chunk);
      at += chunk.length;
    },
    *steps(): Generator<void, Kernel> {
      let left;
      while ((left = call('open_image')) === 2) yield;
      if (left !== 0) throw new Error('The data of the page cannot be read');
      yield;
      while (call('open_tabs') === 1) yield;
      return kernelOf(calls, (JSON.parse(text()) as [name: string, property: string][][]).map((of) => of.map(([name, property]): Column => ({ name, property }))));
    },
  };
}

// What the reader noticed: bytes that are not UTF-8, halves of characters, and numbers that JavaScript changes.
export interface Report {
  replaced: boolean;
  halves: number;
  inexactNumbers: number;
}

// Takes the bytes of a document in chunks. end() gives the image of the library. An instance reads one document at a time: a new start drops the one before.
export function encoding(instance: WebAssembly.Instance) {
  const { call, put, words, bytes, accepted } = callsOf(instance);
  call('start_reading');
  return {
    add(chunk: Uint8Array): void { put(chunk); accepted(call('read_bytes')); },
    end(): { image: Bytes; report: Report } {
      accepted(call('image'));
      const found = words();
      return { image: bytes().slice(), report: { replaced: word(found, 0) === 1, halves: word(found, 1), inexactNumbers: word(found, 2) } };
    },
  };
}

// Each piece is a copy, because the next call can change the memory.
export function* exportPieces({ calls: { call, bytes } }: Kernel, size = 4 << 20): Generator<Bytes> {
  call('export');
  for (;;) {
    call('export_next', size);
    const piece = bytes().slice();
    if (piece.length === 0) return;
    yield piece;
  }
}
