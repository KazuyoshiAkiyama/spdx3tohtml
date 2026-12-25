// The image: one block of little-endian sections, each aligned to 8 bytes.
// Word 0 is the number of sections, then an offset and a length in bytes for each.
// Elements with equal structure, type and relationship type form a group. A group has one pattern and a column for each place that varies.
export const TEXT = 0, ID = 1, LITERAL = 2, OBJECT = 3, ARRAY = 4, NULL = 5, COLUMN = 6, OWN = 7;
export const PAYLOAD = 0x1fffffff;
export const kindOf = (word) => word >>> 29;
export const cell = (kind, payload) => ((kind << 29) | payload) >>> 0;
export const NONE = 0xffffffff;

const WORDS = 4, BYTES = 1;
export const SECTIONS = [
  ['groupOf', WORDS], // element -> group
  ['groups', WORDS], // 2 words a group: first word in pattern, kind; one row more at the end
  ['pattern', WORDS], // cells; COLUMN holds the number of a column, OWN stands for the id with the number of the element
  ['columnAt', WORDS], // columns of one property are next to each other, over all groups
  ['values', WORDS],
  ['shapeStart', WORDS], ['shapeKeys', WORDS],
  ['keyStart', WORDS], ['keyBytes', BYTES],
  ['textStart', WORDS], ['textBytes', BYTES], // a byte 0 ends each string of an arena
  ['prefixOf', WORDS], ['tailStart', WORDS], ['tailBytes', BYTES], // id = prefix up to the last / or #, and tail
  ['prefixStart', WORDS], ['prefixBytes', BYTES],
  ['wide', WORDS], // cells of the strings that are not ASCII
  ['special', WORDS], // cells of the strings that JSON escapes, and of those with a lone surrogate
  ['root', BYTES], // JSON of the root with an empty @graph
  ['kinds', BYTES], // JSON: [type, relationshipType] of each kind
];

export function writeImage(sections) {
  let at = 8 * Math.ceil((1 + SECTIONS.length * 2) / 2);
  const header = [SECTIONS.length];
  for (const [name] of SECTIONS) {
    header.push(at, sections[name].byteLength);
    at = Math.ceil((at + sections[name].byteLength) / 8) * 8;
  }
  const image = new Uint8Array(at);
  image.set(new Uint8Array(Uint32Array.from(header).buffer));
  SECTIONS.forEach(([name], i) => image.set(new Uint8Array(sections[name].buffer, sections[name].byteOffset, sections[name].byteLength), header[1 + i * 2]));
  return image;
}

export function readImage(buffer, base = 0) {
  const header = new Uint32Array(buffer, base, 1 + SECTIONS.length * 2);
  if (header[0] !== SECTIONS.length) throw new Error('not an image');
  return Object.fromEntries(SECTIONS.map(([name, size], i) => {
    const at = base + header[1 + i * 2], length = header[2 + i * 2];
    return [name, size === WORDS ? new Uint32Array(buffer, at, length / 4) : new Uint8Array(buffer, at, length)];
  }));
}

// WTF-8: a lone surrogate takes 3 bytes.
export function encodeText(text) {
  if (text.isWellFormed()) return new TextEncoder().encode(text);
  const out = [];
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code >= 0xd800 && code < 0xe000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else out.push(...new TextEncoder().encode(char));
  }
  return Uint8Array.from(out);
}

export function decodeLone(bytes) {
  let text = '', from = 0;
  const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });
  for (let i = 0; i + 2 < bytes.length; i++) {
    if (bytes[i] !== 0xed || bytes[i + 1] < 0xa0) continue;
    text += utf8.decode(bytes.subarray(from, i)) + String.fromCharCode(0xd000 | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63));
    from = i + 3;
    i += 2;
  }
  return text + utf8.decode(bytes.subarray(from));
}
