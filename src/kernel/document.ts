// The document as it comes in and goes out, which is kernel/src/document.rs.
import type { JsonObject } from '../model/json.ts';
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

// `inexactNumbers` are those that JavaScript changes.
export interface Report {
  replaced: boolean;
  halves: number;
  inexactNumbers: number;
}

// Reads one document at a time: a new start drops the one before. elements() gives only these properties. The last item of end() is the report. Some pieces of image() are empty, and the document is gone after it.
export function encoding(instance: WebAssembly.Instance) {
  const { call, put, words, bytes, text, accepted } = callsOf(instance);
  call('start_reading');
  return {
    add(chunk: Uint8Array): void { put(chunk); accepted(call('read_bytes')); },
    *end(): Generator<Report | undefined> {
      let left;
      while ((left = call('end_reading')) === 2) yield undefined;
      accepted(left);
      const found = words();
      yield { replaced: word(found, 0) === 1, halves: word(found, 1), inexactNumbers: word(found, 2) };
    },
    *elements(type: string, properties: readonly string[]): Generator<JsonObject[]> {
      put(new TextEncoder().encode([type, ...properties].join('\n')));
      call('elements_of');
      for (;;) {
        accepted(call('elements_of_next'));
        const found = JSON.parse(text()) as JsonObject[];
        if (found.length === 0) return;
        yield found;
      }
    },
    *image(): Generator<Bytes> {
      call('image');
      while (call('image_next') === 1) yield bytes().slice();
    },
  };
}

export function* exportPieces({ calls }: Kernel, size = 4 << 20): Generator<Bytes> {
  calls.call('export');
  yield* pieces(calls, size);
}

// Each piece is a copy, because the next call can change the memory.
export function* pieces({ call, bytes }: Kernel['calls'], size: number): Generator<Bytes> {
  for (;;) {
    call('export_next', size);
    const piece = bytes().slice();
    if (piece.length === 0) return;
    yield piece;
  }
}
