import { DocumentError } from '../model/document.ts';

export const PACKED_ENCODING = 'gzip+base64';

export type Packed = string & { readonly encoding: typeof PACKED_ENCODING };

export async function packText(text: string): Promise<Packed> {
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary) as Packed;
}

export async function unpackText(encoding: string, data: string): Promise<string> {
  if (encoding !== PACKED_ENCODING) throw new DocumentError(`The embedded data has an unknown encoding: ${encoding}`);
  if (typeof DecompressionStream === 'undefined') throw new DocumentError('This browser cannot decompress the embedded data. Open the page in a newer browser');
  try {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
    // Response.text() on the decompressed bytes is slower in Chromium 160 than this reader loop.
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    for (let part = await reader.read(); !part.done; part = await reader.read()) text += part.value;
    return text;
  } catch {
    throw new DocumentError('The embedded data is not valid gzip+base64');
  }
}
