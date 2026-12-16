import { DocumentError } from '../model/document.ts';

export const PACKED_ENCODING = 'gzip+base64';

export type Packed = string & { readonly encoding: typeof PACKED_ENCODING };

export async function packText(text: string): Promise<Packed> {
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary) as Packed;
}

const INVALID = 'The embedded data is not valid gzip+base64';

export async function unpackText(encoding: string, data: string): Promise<string> {
  if (encoding !== PACKED_ENCODING) throw new DocumentError(`The embedded data has an unknown encoding: ${encoding}`);
  if (typeof DecompressionStream === 'undefined') throw new DocumentError('This browser cannot decompress the embedded data. Open the page in a newer browser');
  const reader = openReader(data);
  let text = '';
  for (let part = await read(reader); !part.done; part = await read(reader)) {
    try {
      text += part.value;
    } catch {
      // Past the string limit Chromium throws a RangeError and Firefox an InternalError. The text is dropped before the count.
      const stoppedAt = text.length;
      text = '';
      throw await tooLarge(reader, stoppedAt, stoppedAt + part.value.length);
    }
  }
  return text;
}

export async function tooLarge(reader: ReadableStreamDefaultReader<string>, stoppedAt: number, length: number): Promise<DocumentError> {
  let total = length;
  for (let part = await read(reader); !part.done; part = await read(reader)) total += part.value.length;
  return new DocumentError(`The document is too large to open. It has ${total} characters, and this browser stopped after ${stoppedAt} characters`);
}

function openReader(data: string): ReadableStreamDefaultReader<string> {
  try {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
    // Response.text() on the decompressed bytes is slower in Chromium 160 than this reader loop.
    return new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader();
  } catch {
    throw new DocumentError(INVALID);
  }
}

async function read(reader: ReadableStreamDefaultReader<string>): Promise<ReadableStreamReadResult<string>> {
  try {
    return await reader.read();
  } catch {
    throw new DocumentError(INVALID);
  }
}
