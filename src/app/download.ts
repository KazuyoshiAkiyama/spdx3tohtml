import { el } from './dom.ts';

const BATCH_CHARACTERS = 16_000_000;
const REVOKE_DELAY = 1000;

// Chromium holds the bytes of a Blob outside the JS heap, so the pieces go into it in batches.
export function blobWriter(type: string) {
  let blob = new Blob([], { type });
  let batch: (string | Uint8Array<ArrayBuffer>)[] = [];
  let size = 0;
  return {
    put(piece: string | Uint8Array<ArrayBuffer>): void {
      batch.push(piece);
      size += piece.length;
      if (size < BATCH_CHARACTERS) return;
      blob = new Blob([blob, ...batch], { type });
      batch = [];
      size = 0;
    },
    end: (): Blob => new Blob([blob, ...batch], { type }),
  };
}

export function blobInBatches(pieces: Iterable<string>, type: string): Blob {
  const blob = blobWriter(type);
  for (const piece of pieces) blob.put(piece);
  return blob.end();
}

export function download(owner: Document, filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = el(owner, 'a');
  anchor.href = url;
  anchor.download = filename;
  owner.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY);
}
