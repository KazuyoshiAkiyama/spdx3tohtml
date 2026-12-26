import { gunzipSync } from 'node:zlib';
import { dataStart } from '../../src/html/documents.ts';
import { jsonOf } from '../../src/kernel/node.ts';

// The JSON of a document that a page on the kernel contains in the script with this id, or null if it has none.
export function jsonInPage(html: string, id: string): string | null {
  const packed = new RegExp(`${dataStart(id, '[^>]*')}([^<]*)<`).exec(html)?.[1];
  return packed === undefined ? null : jsonOf(gunzipSync(Buffer.from(packed, 'base64')));
}
