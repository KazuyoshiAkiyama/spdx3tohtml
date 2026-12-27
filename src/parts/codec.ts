export const ENCODING = 'gzip+base64';

export type Pack = (text: string) => Promise<string>;

const piped = async (bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

const gzipped = (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> => piped(bytes, new CompressionStream('gzip'));

export const inflated = (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> => piped(bytes, new DecompressionStream('gzip'));

export const gzipBase64Pack: Pack = async (text) => {
  return bytesBase64(await gzipped(new TextEncoder().encode(text)));
};

export function bytesBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

export function base64Bytes(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

export async function unpack(data: string): Promise<string> {
  return new TextDecoder().decode(await inflated(base64Bytes(data)));
}
