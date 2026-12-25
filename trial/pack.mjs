// The form of the image in the page, before gzip: numbers as varints of small differences, hashes as raw bytes,
// ids as prefix and number. The two large streams, values and texts, come last, so that a reader can take them in pieces. unpack gives the same image back.
import { cell, ID, LITERAL, PAYLOAD, SECTIONS } from './format.mjs';

const zigzag = (value) => (value < 0 ? -2 * value - 1 : 2 * value);
const HEX_BYTES = [16, 20, 32, 48, 64];

class Out {
  constructor() { this.data = new Uint8Array(1 << 16); this.length = 0; }
  room(more) { if (this.length + more > this.data.length) { const grown = new Uint8Array((this.length + more) * 2); grown.set(this.data.subarray(0, this.length)); this.data = grown; } }
  varint(value) { this.room(8); while (value > 127) { this.data[this.length++] = (value % 128) | 128; value = Math.floor(value / 128); } this.data[this.length++] = value; }
  bytes(some) { this.room(some.length); this.data.set(some, this.length); this.length += some.length; }
  done() { return this.data.subarray(0, this.length); }
}

const isHex = (bytes) => bytes.every((b) => (b >= 48 && b <= 57) || (b >= 97 && b <= 102));
const isNumber = (bytes) => bytes.length > 0 && bytes.length < 10 && (bytes[0] !== 48 || bytes.length === 1) && bytes.every((b) => b >= 48 && b <= 57);

// A cell is new (0), near the cell before it (odd), or counted back from the newest one (even).
function cellCoder(n) {
  const seen = [0, n];
  return (word, last) => {
    const space = word >>> 29 === ID ? 1 : 0, code = word & PAYLOAD;
    if (code === seen[space]) { seen[space]++; return 0; }
    const near = zigzag(code - last) * 2 + 1, back = (seen[space] - code) * 2;
    return back > 0 && back < near ? back : near;
  };
}

export function pack(image) {
  const n = image.groupOf.length, streams = Array.from({ length: 9 }, () => new Out());
  const [heads, elements, patterns, classes, lengths, numbers, hashes, values, texts] = streams;
  for (const [name] of SECTIONS) heads.varint(image[name].length);
  for (const name of ['shapeStart', 'shapeKeys', 'groups', 'keyStart', 'wide', 'special']) {
    let last = 0;
    for (const word of image[name]) { heads.varint(zigzag(word - last)); last = name === 'groups' ? 0 : word; }
  }
  for (const name of ['keyBytes', 'root', 'kinds']) heads.bytes(image[name]);
  for (const group of image.groupOf) elements.varint(group);

  const code = cellCoder(n), last = [0, 0];
  for (const word of image.pattern) {
    const kind = word >>> 29, payload = word & PAYLOAD, space = kind === ID ? 1 : 0;
    if (kind > LITERAL) { patterns.varint(payload * 8 + kind); continue; }
    patterns.varint(code(word, last[space]) * 8 + kind);
    last[space] = payload;
  }
  for (let column = 0; column + 1 < image.columnAt.length; column++) {
    const from = image.columnAt[column], end = image.columnAt[column + 1];
    values.varint((end - from) * 4 + (image.values[from] >>> 29));
    let before = 0;
    for (let i = from; i < end; i++) { values.varint(code(image.values[i], before)); before = image.values[i] & PAYLOAD; }
  }

  for (let i = 0; i + 1 < image.textStart.length; i++) {
    const text = image.textBytes.subarray(image.textStart[i], image.textStart[i + 1] - 1);
    const hex = HEX_BYTES.includes(text.length / 2) && isHex(text) ? HEX_BYTES.indexOf(text.length / 2) + 1 : 0;
    classes.bytes([hex]);
    if (hex > 0) for (let at = 0; at < text.length; at += 2) hashes.bytes([parseInt(String.fromCharCode(text[at], text[at + 1]), 16)]);
    else { lengths.varint(text.length); texts.bytes(text); }
  }
  const lastNumber = new Map();
  let newest = 0, prefixBefore = 0;
  for (let id = 0; id < image.prefixOf.length; id++) {
    const prefix = image.prefixOf[id], tail = image.tailBytes.subarray(image.tailStart[id], image.tailStart[id + 1] - 1);
    const numeric = isNumber(tail) ? 1 : 0;
    numbers.varint((prefix === prefixBefore ? 0 : prefix > newest ? 1 : newest - prefix + 2) * 2 + numeric);
    newest = Math.max(newest, prefix);
    prefixBefore = prefix;
    if (numeric === 0) { lengths.varint(tail.length); texts.bytes(tail); continue; }
    const value = Number(String.fromCharCode(...tail));
    numbers.varint(zigzag(value - (lastNumber.get(prefix) ?? 0)));
    lastNumber.set(prefix, value);
  }
  for (let i = 0; i + 1 < image.prefixStart.length; i++) {
    lengths.varint(image.prefixStart[i + 1] - image.prefixStart[i] - 1);
    texts.bytes(image.prefixBytes.subarray(image.prefixStart[i], image.prefixStart[i + 1] - 1));
  }
  const sizes = Uint32Array.from([streams.length, 0, ...streams.map((stream) => stream.length)]);
  const out = new Out();
  out.bytes(new Uint8Array(sizes.buffer));
  for (const stream of streams) out.bytes(stream.done());
  return out.done().slice();
}

const HEX_PAIR = new Uint16Array(256).map((_, byte) => { const hex = byte.toString(16).padStart(2, '0'); return hex.charCodeAt(0) | (hex.charCodeAt(1) << 8); });

export function unpack(packed) {
  const sizes = new Uint32Array(packed.slice(0, 8 + 9 * 4).buffer);
  const ends = [];
  let end = sizes.byteLength;
  for (let i = 0; i < 9; i++) ends.push([end, (end += sizes[2 + i])]);
  const at = ends.map(([from]) => from);
  const varint = (stream) => {
    let p = at[stream], byte = packed[p++], value = byte & 127;
    for (let scale = 128; byte > 127; scale *= 128) { byte = packed[p++]; value += (byte & 127) * scale; }
    at[stream] = p;
    return value;
  };
  const signed = (value) => (value % 2 === 1 ? -(value + 1) / 2 : value / 2);
  const [HEADS, ELEMENTS, PATTERNS, CLASSES, LENGTHS, NUMBERS, HASHES, VALUES, TEXTS] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const image = Object.fromEntries(SECTIONS.map(([name, size]) => { const length = varint(HEADS); return [name, size === 4 ? new Uint32Array(length) : new Uint8Array(length)]; }));
  for (const name of ['shapeStart', 'shapeKeys', 'groups', 'keyStart', 'wide', 'special']) {
    let last = 0;
    for (let i = 0; i < image[name].length; i++) { image[name][i] = last + signed(varint(HEADS)); last = name === 'groups' ? 0 : image[name][i]; }
  }
  for (const name of ['keyBytes', 'root', 'kinds']) { image[name].set(packed.subarray(at[HEADS], at[HEADS] + image[name].length)); at[HEADS] += image[name].length; }
  const { groupOf, pattern, columnAt, values, textStart, textBytes, prefixOf, tailStart, tailBytes, prefixStart, prefixBytes } = image;
  const n = groupOf.length;
  for (let p = 0, from = at[ELEMENTS]; p < n; p++) {
    if (packed[from] < 128) { groupOf[p] = packed[from++]; continue; }
    at[ELEMENTS] = from; groupOf[p] = varint(ELEMENTS); from = at[ELEMENTS];
  }
  const seen = [0, n], last = [0, 0];
  const uncoded = (value, space, before) => (value === 0 ? seen[space]++ : value % 2 === 1 ? before + signed((value - 1) / 2) : seen[space] - value / 2);
  for (let i = 0; i < pattern.length; i++) {
    const value = varint(PATTERNS), kind = value % 8, rest = Math.floor(value / 8), space = kind === ID ? 1 : 0;
    pattern[i] = cell(kind, kind > LITERAL ? rest : (last[space] = uncoded(rest, space, last[space])));
  }
  for (let column = 0, filled = 0; column + 1 < columnAt.length; column++) {
    const head = varint(VALUES), kind = head % 4, space = kind === ID ? 1 : 0;
    const stop = filled + Math.floor(head / 4), top = cell(kind, 0);
    let next = seen[space], before = 0, p = at[VALUES];
    for (; filled < stop; filled++) {
      let byte = packed[p++], value = byte & 127;
      for (let scale = 128; byte > 127; scale *= 128) { byte = packed[p++]; value += (byte & 127) * scale; }
      if (value === 0) before = next++;
      else if (value % 2 === 1) { const near = (value - 1) / 2; before += near % 2 === 1 ? -(near + 1) / 2 : near / 2; }
      else before = next - value / 2;
      values[filled] = top | before;
    }
    at[VALUES] = p;
    seen[space] = next;
    columnAt[column + 1] = filled;
  }
  const copy = (length, into, to) => {
    const from = at[TEXTS];
    if (length > 48) into.set(packed.subarray(from, from + length), to);
    else for (let i = 0; i < length; i++) into[to + i] = packed[from + i];
    at[TEXTS] = from + length;
  };
  let to = 0;
  for (let i = 0; i + 1 < textStart.length; i++) {
    const hex = packed[at[CLASSES]++];
    if (hex === 0) { const length = varint(LENGTHS); copy(length, textBytes, to); to += length; }
    else {
      let from = at[HASHES];
      for (const stop = (at[HASHES] += HEX_BYTES[hex - 1]); from < stop; from++) { const pair = HEX_PAIR[packed[from]]; textBytes[to++] = pair & 255; textBytes[to++] = pair >> 8; }
    }
    textStart[i + 1] = ++to;
  }
  const lastNumber = new Float64Array(prefixStart.length);
  let newest = 0, prefix = 0;
  to = 0;
  for (let id = 0; id < prefixOf.length; id++) {
    const head = varint(NUMBERS), how = Math.floor(head / 2);
    if (how === 1) prefix = ++newest;
    else if (how > 1) prefix = newest - (how - 2);
    prefixOf[id] = prefix;
    if (head % 2 === 0) { const length = varint(LENGTHS); copy(length, tailBytes, to); to += length; }
    else {
      let value = (lastNumber[prefix] += signed(varint(NUMBERS)));
      let digits = 1;
      for (let limit = 10; value >= limit; limit *= 10) digits++;
      for (let i = digits - 1; i >= 0; i--) { const tenth = (value / 10) | 0; tailBytes[to + i] = 48 + value - tenth * 10; value = tenth; }
      to += digits;
    }
    tailStart[id + 1] = ++to;
  }
  to = 0;
  for (let i = 0; i + 1 < prefixStart.length; i++) { const length = varint(LENGTHS); copy(length, prefixBytes, to); prefixStart[i + 1] = to += length + 1; }
  return image;
}
