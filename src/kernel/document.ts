// The document as it comes in and goes out, which is kernel/src/document.rs.
import type { Json, JsonObject } from '../model/json.ts';
import type { ValidationSource } from '../model/validate.ts';
import { argument, callsOf, kernelOf, operationsArgument, Refused, word, type Bytes, type Column, type Kernel, type Operation } from './kernel.ts';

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

const TOO_LONG = 'The input is refused: the properties of one element have more than 512 MB. No SBOM needs this much, so report it to the maker of the program that wrote the input';

// JSON.stringify can write a number with more characters than the input has.
export function elementJson(value: Json): string {
  try {
    return JSON.stringify(value);
  } catch {
    throw new Refused(TOO_LONG);
  }
}

// Reads one document at a time: a new start drops the one before. elements() gives only these properties, and named() the same of the first element with each id. The last item of end() is the report. Some pieces of image() are empty. The document is gone after image() and json().
export function encoding(instance: WebAssembly.Instance) {
  const calls = callsOf(instance), { call, put, words, bytes, text, accepted } = calls;
  const given = (name: string): { nodes: Uint32Array; elements: JsonObject[] } => {
    if (call(name) !== 0) throw new Refused(TOO_LONG);
    return { nodes: words(), elements: JSON.parse(text()) as JsonObject[] };
  };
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
    *elements(type: string, properties: readonly string[]): Generator<{ nodes: Uint32Array; elements: JsonObject[] }> {
      put(new TextEncoder().encode([type, ...properties].join('\n')));
      call('elements_of');
      for (;;) {
        const found = given('elements_of_next');
        if (found.elements.length === 0) return;
        yield found;
      }
    },
    named(ids: Iterable<string>): JsonObject[] {
      put(argument([...ids]));
      return given('elements_named').elements;
    },
    // The software_File elements that a package contains, itself or through directories.
    files(node: number): Uint32Array { call('files_of', node); return words(); },
    *image(): Generator<Bytes> {
      call('image');
      while (call('image_next') === 1) yield bytes().slice();
    },
    *json(operations: readonly Operation[]): Generator<Bytes> {
      put(operationsArgument(operations));
      accepted(call('export_read'));
      yield* pieces(calls, 1 << 20);
    },
  };
}

// Reads the version that is shown at each step, so a run for another version must stop.
export function validationSource({ calls: { call, text } }: Kernel): ValidationSource {
  call('root');
  return {
    root: JSON.parse(text()) as JsonObject,
    * members(size) {
      let from = 0;
      do {
        from = call('members', from, size);
        yield JSON.parse(text()) as JsonObject[];
      } while (from !== 0);
    },
  };
}

// The node of a member of @graph.
export const nodeAt = ({ calls }: Kernel, place: number): number => calls.call('node_at', place);

export function* exportPieces({ calls }: Kernel, size = 4 << 20): Generator<Bytes> {
  calls.call('export');
  yield* pieces(calls, size);
}

// Each piece is a copy, because the next call can change the memory.
function* pieces({ call, bytes }: Kernel['calls'], size: number): Generator<Bytes> {
  for (;;) {
    call('export_next', size);
    const piece = bytes().slice();
    if (piece.length === 0) return;
    yield piece;
  }
}
