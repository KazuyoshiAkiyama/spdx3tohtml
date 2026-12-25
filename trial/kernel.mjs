// The glue of the kernel. It counts the calls and the bytes that cross, without the calls of result() and the bytes of sections.
import { REFERENCE_KEYS } from '../src/model/schema-facts.generated.ts';
import { decodeLone, encodeText, ID, kindOf, NONE, NULL, OBJECT, PAYLOAD, SECTIONS } from './format.mjs';
import { LINK_KEYS, tablesOf } from './tables.mjs';
import { finishNeighbors } from './twin.mjs';

const INDEX = ['owner', 'start', 'target', 'code', 'intoStart', 'into', 'intoCode', 'contentStart', 'contentItems', 'ownerStart', 'ownerItems', 'counts'];
const BYTE_ARRAYS = new Set(['code', 'intoCode']);
const DOCUMENT = SECTIONS.length + INDEX.length;
const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });
export const REFUSED = ['', 'The input is not JSON', 'A value in the input is nested more than 2000 levels deep', 'The root must be an object', '@graph must be an array', 'Each item of @graph must be an object'];

function caller(instance) {
  const { exports } = instance, crossed = { calls: 0, bytesIn: 0, bytesOut: 0 };
  const call = (name, ...args) => { crossed.calls++; return exports[name](...args); };
  const memory = () => exports.memory.buffer;
  const put = (bytes) => {
    const at = call('input', bytes.byteLength);
    crossed.bytesIn += bytes.byteLength;
    new Uint8Array(memory(), at, bytes.byteLength).set(bytes);
  };
  const answer = () => new Uint32Array(memory(), exports.result(), 2);
  const words = () => { const [at, length] = answer(); crossed.bytesOut += length * 4; return new Uint32Array(memory(), at, length).slice(); };
  const bytes = () => { const [at, length] = answer(); crossed.bytesOut += length; return new Uint8Array(memory(), at, length); };
  const section = (number, isBytes) => { call('section', number); const [at, length] = answer(); return isBytes ? new Uint8Array(memory(), at, length) : new Uint32Array(memory(), at, length / 4); };
  return { crossed, call, put, words, bytes, section, answer };
}

// The side keeps no view of the memory over a call, because a view dies when the memory grows.
export function open(instance, packed, lap = () => {}) {
  const { crossed, call, put, words, bytes, section, answer } = caller(instance);
  put(packed);
  call('unpack');
  lap('unpack');
  const image = (name) => { const number = SECTIONS.findIndex(([known]) => known === name); return section(number, SECTIONS[number][1] === 1); };
  const { link, role, kinds } = tablesOf({ keyStart: image('keyStart').slice(), keyBytes: image('keyBytes').slice(), kinds: image('kinds').slice() });
  const tables = new Uint8Array(link.length + role.length + kinds.byteLength);
  tables.set(link);
  tables.set(role, link.length);
  tables.set(new Uint8Array(kinds.buffer), link.length + role.length);
  put(tables);
  call('build_index');
  call('section', DOCUMENT);
  lap('index');
  const document = answer()[0], counts = Array.from(section(DOCUMENT - 1, false)), root = utf8.decode(image('root').slice());

  const textOf = (word) => {
    if (kindOf(word) === NULL) return '';
    if (kindOf(word) === OBJECT) return LINK_KEYS[word & PAYLOAD];
    const string = (start, bytes, at) => { const [from, end] = image(start).subarray(at, at + 2); return image(bytes).slice(from, end - 1); };
    const at = word & PAYLOAD;
    return decodeLone(kindOf(word) === ID ? Uint8Array.from([...string('prefixStart', 'prefixBytes', image('prefixOf')[at]), ...string('tailStart', 'tailBytes', at)]) : string('textStart', 'textBytes', at));
  };
  let isLowered = false;
  const search = (needle, files) => {
    if (!isLowered) {
      const lowered = Array.from(image('wide').slice(), (word) => encodeText(textOf(word).toLowerCase()));
      const start = new Uint32Array(lowered.length + 1);
      lowered.forEach((text, i) => { start[i + 1] = start[i] + text.length + 1; });
      const block = new Uint8Array(start.byteLength + start.at(-1));
      block.set(new Uint8Array(start.buffer));
      lowered.forEach((text, i) => block.set(text, start.byteLength + start[i]));
      put(block);
      call('set_lowered');
      isLowered = true;
    }
    put(encodeText(needle));
    call('search', files);
    return words();
  };
  const ask = (name) => (element) => { call(name, element); return words(); };
  return {
    n: image('groupOf').length, counts, document: document === NONE ? null : document, root, textOf, crossed, instance,
    index: () => Object.fromEntries(INDEX.map((name, i) => [name, section(SECTIONS.length + i, BYTE_ARRAYS.has(name)).slice()])),
    search: (needle) => search(needle, false), searchFiles: (needle) => search(needle, true),
    packageCounts: ask('package_counts'), dependencies: ask('dependencies'), scope: ask('scope'),
    licenseUsers: (element) => call('license_users', element),
    neighbors(center) {
      const [hiddenIn, hiddenOut, count, ...rest] = ask('neighbors')(center), nodes = [], edges = [], labels = new Map();
      const labelOf = (word) => { if (!labels.has(word)) labels.set(word, textOf(word)); return labels.get(word); };
      for (let i = 0; i < count; i++) nodes.push({ index: rest[i * 2], side: ['', 'in', 'out', 'center'][rest[i * 2 + 1]] });
      for (let i = count * 2; i < rest.length; i += 4) edges.push({ index: rest[i] === NONE ? undefined : rest[i], source: rest[i + 1], target: rest[i + 2], label: labelOf(rest[i + 3]) });
      return finishNeighbors(center, nodes, edges, { in: hiddenIn, out: hiddenOut });
    },
    *exportPieces(size = 4 << 20) {
      const n = image('groupOf').length;
      for (let from = 0; from < n;) { from = call('export', from, size); yield bytes(); }
    },
  };
}

// Takes the bytes of a document in chunks. end() gives the sections of its image; root is the JSON of the root as JSON.stringify writes it.
export function encoding(instance) {
  const { call, put, section } = caller(instance);
  const checked = (reason) => { if (reason > 0) throw new Error(REFUSED[reason]); };
  put(encodeText([...REFERENCE_KEYS, 'spdxId', '@id'].join('\n')));
  call('encode_start');
  return {
    add(chunk) { put(chunk); checked(call('encode_chunk')); },
    end() {
      checked(call('encode_end'));
      const sections = Object.fromEntries(SECTIONS.map(([name, size], i) => [name, section(i, size === 1)]));
      return { ...sections, root: encodeText(JSON.stringify(JSON.parse(utf8.decode(sections.root)))) };
    },
  };
}
