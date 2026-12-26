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

// What the reader noticed: bytes that are not UTF-8, halves of characters, numbers that JavaScript changes, and a root that is itself the one element.
export interface Report {
  replaced: boolean;
  halves: number;
  inexactNumbers: number;
  isOneElement: boolean;
}

// Takes the bytes of a document in chunks. After end(), elements() gives those of a class, and image() the image of the library, in steps: some of its pieces are empty, and the document is gone with it. An instance reads one document at a time: a new start drops the one before.
export function encoding(instance: WebAssembly.Instance) {
  const { call, put, words, bytes, text, accepted } = callsOf(instance);
  call('start_reading');
  return {
    add(chunk: Uint8Array): void { put(chunk); accepted(call('read_bytes')); },
    end(): Report {
      accepted(call('end_reading'));
      const found = words();
      return { replaced: word(found, 0) === 1, halves: word(found, 1), inexactNumbers: word(found, 2), isOneElement: word(found, 3) === 1 };
    },
    *elements(type: string, size = 1 << 16): Generator<JsonObject[]> {
      put(new TextEncoder().encode(type));
      call('elements_of');
      for (;;) {
        call('elements_of_next', size);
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
