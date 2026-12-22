import { el } from './dom.ts';

const BATCH_CHARACTERS = 16_000_000;
const REVOKE_DELAY = 1000;

// Chromium holds the bytes of a Blob outside the JS heap, so the pieces go into it in batches.
export function blobInBatches(pieces: Iterable<string>, type: string): Blob {
  let blob = new Blob([], { type });
  let batch: string[] = [];
  let size = 0;
  for (const piece of pieces) {
    batch.push(piece);
    size += piece.length;
    if (size < BATCH_CHARACTERS) continue;
    blob = new Blob([blob, ...batch], { type });
    batch = [];
    size = 0;
  }
  return new Blob([blob, ...batch], { type });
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
