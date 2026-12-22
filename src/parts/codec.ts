import { PartsError } from './chunks.ts';

export const PACKED_ENCODING = 'gzip+base64';

export async function packText(text: string): Promise<string> {
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

const INVALID = 'The embedded data is not valid gzip+base64';

export async function unpackText(encoding: string, data: string): Promise<string> {
  if (encoding !== PACKED_ENCODING) throw new PartsError(`The embedded data has an unknown encoding: ${encoding}`);
  if (typeof DecompressionStream === 'undefined') throw new PartsError('This browser cannot decompress the embedded data. Open the page in a newer browser');
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    const binary = atob(data);
    bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  } catch {
    throw new PartsError(INVALID);
  }
  try {
    return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  } catch {
    throw new PartsError(INVALID);
  }
}
