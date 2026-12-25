// The glue of the kernel. It counts the calls and the bytes that cross, without the calls of result().
import { REFERENCE_KEYS } from '../src/model/schema-facts.generated.ts';
import { decodeLone, encodeText, kindOf, NONE, OBJECT, PAYLOAD, SECTIONS } from './format.mjs';
import { LINK_KEYS, tablesOf } from './tables.mjs';
import { finishNeighbors } from './twin.mjs';

const LISTS = ['dependencies', 'contents', 'owners', 'linksOut', 'linksInto'];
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
  const answer = () => new Uint32Array(memory(), exports.result(), 4);
  const words = () => { const [at, length] = answer(); crossed.bytesOut += length * 4; return new Uint32Array(memory(), at, length).slice(); };
  const bytes = () => { const [, , at, length] = answer(); crossed.bytesOut += length; return new Uint8Array(memory(), at, length); };
  return { crossed, call, put, words, bytes, answer };
}

async function readPage(reader, call, answer, crossed, memory) {
  let chunk = new Uint8Array(0);
  for (;;) {
    call('read_page');
    const [at, length] = answer(), room = new Uint8Array(memory.buffer, at, length);
    if (length === 0) return;
    for (let filled = 0; filled < length;) {
      if (chunk.length === 0) {
        const { done, value } = await reader.read();
        if (done) throw new Error('The data of the page ends too early');
        chunk = value;
      }
      const part = chunk.subarray(0, length - filled);
      room.set(part, filled);
      filled += part.length;
      chunk = chunk.subarray(part.length);
    }
    crossed.bytesIn += length;
  }
}

// The side keeps no view of the memory over a call, because a view dies when the memory grows.
export async function open(instance, stream, lap = () => {}) {
  const { crossed, call, put, words, bytes, answer } = caller(instance);
  await readPage(stream.getReader(), call, answer, crossed, instance.exports.memory);
  lap('read');
  const names = (number) => { call('names', number); return { start: words(), bytes: bytes().slice() }; };
  const keys = names(0), { link, role, kinds } = tablesOf({ keyStart: keys.start, keyBytes: keys.bytes, kinds: names(1).bytes });
  const tables = new Uint8Array(link.length + role.length + kinds.byteLength);
  tables.set(link);
  tables.set(role, link.length);
  tables.set(new Uint8Array(kinds.buffer), link.length + role.length);
  put(tables);
  call('build_index');
  lap('index');
  const [n, idCount, document, ...counts] = words(), root = utf8.decode(names(2).bytes);

  const putWords = (list) => put(new Uint8Array(Uint32Array.from(list).buffer));
  const textsOf = (cells) => {
    putWords(cells);
    call('texts');
    const start = words(), texts = bytes();
    return Array.from(cells, (_, i) => decodeLone(texts.subarray(start[i], start[i + 1])));
  };
  const lists = (which, keys) => {
    putWords(keys);
    call('lists', LISTS.indexOf(which));
    const found = words(), items = found.subarray(keys.length + 1);
    return Array.from(keys, (_, i) => items.subarray(found[i], found[i + 1]));
  };
  let isLowered = false;
  const search = (needle, files) => {
    if (!isLowered) {
      call('foreign');
      put(encodeText(decodeLone(bytes()).toLowerCase()));
      call('set_lowered');
      isLowered = true;
    }
    put(encodeText(needle));
    call('search', files);
    return words();
  };
  const ask = (name) => (element) => { call(name, element); return words(); };
  return {
    n, counts, document: document === NONE ? null : document, root, textsOf, crossed, instance,
    // The links as the arrays of the other sides, for check.mjs.
    index() {
      const elements = Uint32Array.from({ length: n }, (_, p) => p), ids = Uint32Array.from({ length: idCount }, (_, id) => id);
      const flat = (which, keys, step) => {
        const found = lists(which, keys), start = new Uint32Array(keys.length + 1);
        found.forEach((list, i) => { start[i + 1] = start[i] + list.length / step; });
        return { start, items: Uint32Array.from(found.flatMap((list) => Array.from(list))) };
      };
      const pairs = ({ start, items }) => [start, items.filter((_, i) => i % 2 === 0), Uint8Array.from(items.filter((_, i) => i % 2 === 1))];
      const [start, target, code] = pairs(flat('linksOut', elements, 2)), [intoStart, into, intoCode] = pairs(flat('linksInto', ids, 2));
      const contents = flat('contents', elements, 1), owners = flat('owners', elements, 1);
      const owner = Uint32Array.from(ids, (id) => (call('owner', id) >>> 0));
      return { owner, start, target, code, intoStart, into, intoCode, contentStart: contents.start, contentItems: contents.items, ownerStart: owners.start, ownerItems: owners.items };
    },
    search: (needle) => search(needle, false), searchFiles: (needle) => search(needle, true),
    packageCounts: ask('package_counts'), dependencies: (elements) => lists('dependencies', elements), scope: ask('scope'),
    licenseUsers: (element) => call('license_users', element),
    neighbors(center) {
      const [hiddenIn, hiddenOut, count, ...rest] = ask('neighbors')(center), nodes = [], edges = [];
      const cells = [...new Set(rest.filter((_, i) => i >= count * 2 && (i - count * 2) % 4 === 3))].filter((word) => kindOf(word) !== OBJECT), texts = textsOf(cells);
      const labelOf = (word) => (kindOf(word) === OBJECT ? LINK_KEYS[word & PAYLOAD] : texts[cells.indexOf(word)]);
      for (let i = 0; i < count; i++) nodes.push({ index: rest[i * 2], side: ['', 'in', 'out', 'center'][rest[i * 2 + 1]] });
      for (let i = count * 2; i < rest.length; i += 4) edges.push({ index: rest[i] === NONE ? undefined : rest[i], source: rest[i + 1], target: rest[i + 2], label: labelOf(rest[i + 3]) });
      return finishNeighbors(center, nodes, edges, { in: hiddenIn, out: hiddenOut });
    },
    *exportPieces(size = 4 << 20) {
      for (let from = 0; from < n;) { from = call('export', from, size); yield bytes(); }
    },
  };
}

// Takes the bytes of a document in chunks. end() gives the sections of its image; root is the JSON of the root as JSON.stringify writes it.
export function encoding(instance) {
  const { call, put, bytes } = caller(instance);
  const checked = (reason) => { if (reason > 0) throw new Error(REFUSED[reason]); };
  put(encodeText([...REFERENCE_KEYS, 'spdxId', '@id'].join('\n')));
  call('encode_start');
  return {
    add(chunk) { put(chunk); checked(call('encode_chunk')); },
    end() {
      checked(call('encode_end'));
      const sections = Object.fromEntries(SECTIONS.map(([name, size], i) => { call('section', i); const { buffer, byteOffset, byteLength } = bytes(); return [name, size === 1 ? new Uint8Array(buffer, byteOffset, byteLength) : new Uint32Array(buffer, byteOffset, byteLength / 4)]; }));
      return { ...sections, root: encodeText(JSON.stringify(JSON.parse(utf8.decode(sections.root)))) };
    },
  };
}
