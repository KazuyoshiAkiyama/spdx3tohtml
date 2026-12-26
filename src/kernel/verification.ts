// The packages with a package verification code, which is kernel/src/verification.rs.
import type { Json, JsonObject } from '../model/json.ts';
import { pieces } from './document.ts';
import { callsOf, type Bytes } from './kernel.ts';

export type CountedFile = [id: string, name: string | null, sha1: string | null];

// Of the document that encoding() read in the same instance. json() writes it with what set() gave, and the document is gone after it.
export function verificationCodes(instance: WebAssembly.Instance) {
  const calls = callsOf(instance), { call, put, words, text, accepted } = calls, encoder = new TextEncoder();
  return {
    // `codes` are the places in verifiedUsing of the codes, and of the references to one.
    *packages(): Generator<{ node: number; element: JsonObject; codes: Uint32Array }> {
      put(encoder.encode('software_Package\ntype\nspdxId\n@id\nname\nverifiedUsing'));
      call('elements_of');
      for (;;) {
        accepted(call('next_code'));
        const json = text();
        if (json === '') return;
        const [node, ...codes] = words();
        yield { node: node!, element: JSON.parse(json), codes: Uint32Array.from(codes) };
      }
    },
    *files(node: number): Generator<CountedFile[]> {
      call('files_of', node);
      for (;;) {
        call('next_files');
        const found = JSON.parse(text()) as CountedFile[];
        if (found.length === 0) return;
        yield found;
      }
    },
    set(node: number, verifiedUsing: Json): void {
      put(encoder.encode(JSON.stringify(verifiedUsing)));
      call('set_verified_using', node);
    },
    *json(): Generator<Bytes> {
      accepted(call('export_read'));
      yield* pieces(calls, 1 << 20);
    },
  };
}
