// Writes the image from parsed elements, in plain JS. The kernel writes the same image from JSON text, except when JavaScript reorders or merges the keys of an object.
import { ARRAY, cell, COLUMN, encodeText, ID, LITERAL, NULL, OBJECT, OWN, PAYLOAD, TEXT, writeImage } from './format.mjs';
import { REFERENCE_KEYS } from '../src/model/schema-facts.generated.ts';

const ID_KEYS = new Set([...REFERENCE_KEYS, 'spdxId', '@id']);

class Words {
  constructor() { this.data = new Uint32Array(1024); this.length = 0; }
  push(word) {
    if (this.length === this.data.length) { const grown = new Uint32Array(this.length * 2); grown.set(this.data); this.data = grown; }
    this.data[this.length++] = word;
  }
  done() { return this.data.slice(0, this.length); }
}

class Interned {
  constructor() { this.codes = new Map(); this.list = []; }
  code(value) {
    let code = this.codes.get(value);
    if (code === undefined) { code = this.list.push(value) - 1; this.codes.set(value, code); }
    return code;
  }
}

function arena(strings) {
  let bytes = Buffer.allocUnsafe(1 << 16), at = 0;
  const start = new Uint32Array(strings.length + 1);
  strings.forEach((text, i) => {
    if (at + text.length * 3 + 1 > bytes.length) { const grown = Buffer.allocUnsafe((at + text.length * 3 + 1) * 2); bytes.copy(grown, 0, 0, at); bytes = grown; }
    if (text.isWellFormed()) at += bytes.utf8Write(text, at);
    else { const raw = encodeText(text); bytes.set(raw, at); at += raw.length; }
    bytes[at++] = 0;
    start[i + 1] = at;
  });
  return { start, bytes: bytes.subarray(0, at) };
}

export function encoder() {
  const texts = new Interned(), ids = new Interned(), keys = new Interned(), shapes = new Interned(), kinds = new Interned(), groups = new Interned();
  const groupList = [], groupOf = new Words(), ownOf = [];
  let pattern = [], leaves = [], leafKeys = [];

  function walk(value, isId, key) {
    if (typeof value === 'string') { pattern.push(isId ? ID : TEXT); leaves.push(cell(isId ? ID : TEXT, (isId ? ids : texts).code(value))); leafKeys.push(key); return; }
    if (value === null || (typeof value === 'number' && !Number.isFinite(value))) { pattern.push(cell(NULL, 0)); return; }
    if (typeof value !== 'object') { pattern.push(LITERAL); leaves.push(cell(LITERAL, texts.code(String(value)))); leafKeys.push(key); return; }
    if (Array.isArray(value)) { pattern.push(cell(ARRAY, value.length)); for (const item of value) walk(item, isId, key); return; }
    const at = pattern.push(0) - 1, codes = [];
    for (const name of Object.keys(value)) {
      const code = keys.code(name);
      codes.push(code);
      walk(value[name], ID_KEYS.has(name), code);
    }
    pattern[at] = cell(OBJECT, shapes.code(codes.join()));
  }

  return {
    add(element) {
      pattern = []; leaves = []; leafKeys = [];
      walk(element, false, 0);
      const relationshipType = typeof element.relationshipType === 'string' ? element.relationshipType : null;
      const kind = kinds.code(JSON.stringify([element.type ?? null, relationshipType]));
      const group = groups.code(`${kind};${pattern.join()}`);
      if (group === groupList.length) groupList.push({ kind, pattern, keys: leafKeys, leaves: new Words(), width: leaves.length, elements: new Words() });
      for (const leaf of leaves) groupList[group].leaves.push(leaf);
      groupList[group].elements.push(groupOf.length);
      groupOf.push(group);
      const id = typeof element.spdxId === 'string' ? element.spdxId : typeof element['@id'] === 'string' ? element['@id'] : undefined;
      ownOf.push(id === undefined ? -1 : ids.codes.get(id));
    },
    finish(root) {
      const n = ownOf.length;
      const order = new Array(n).fill(-1), renumbered = new Int32Array(ids.list.length).fill(-1);
      ownOf.forEach((id, element) => { if (id >= 0 && renumbered[id] < 0) { renumbered[id] = element; order[element] = id; } });
      renumbered.forEach((code, id) => { if (code < 0) renumbered[id] = order.push(id) - 1; });

      const table = new Words(), patterns = new Words(), columns = [];
      groupList.forEach(({ kind, pattern, leaves, width, elements, keys }, group) => {
        table.push(patterns.length); table.push(kind);
        const rows = elements.length;
        for (let i = 0; i < leaves.length; i++) if (leaves.data[i] >>> 29 === ID) leaves.data[i] = cell(ID, renumbered[leaves.data[i] & PAYLOAD]);
        let leaf = 0;
        for (const word of pattern) {
          if (word > LITERAL) { patterns.push(word); continue; }
          const first = leaves.data[leaf];
          let same = true, own = word === ID;
          for (let row = 0; row < rows && (same || own); row++) {
            const value = leaves.data[row * width + leaf];
            same &&= value === first;
            own &&= (value & PAYLOAD) === elements.data[row];
          }
          if (same) patterns.push(first);
          else if (own) patterns.push(cell(OWN, 0));
          else columns.push({ key: keys[leaf], group, leaf, at: patterns.length, rows }), patterns.push(0);
          leaf++;
        }
      });
      table.push(patterns.length); table.push(0);
      columns.sort((a, b) => a.key - b.key || a.group - b.group || a.leaf - b.leaf);
      const columnAt = new Uint32Array(columns.length + 1), values = new Uint32Array(columns.reduce((sum, { rows }) => sum + rows, 0));
      let filled = 0;
      columns.forEach(({ group, leaf, at, rows }, column) => {
        patterns.data[at] = cell(COLUMN, column);
        const { leaves, width } = groupList[group];
        for (let row = 0; row < rows; row++) values[filled++] = leaves.data[row * width + leaf];
        columnAt[column + 1] = filled;
      });
      // Texts, and the ids that no element has, are numbered in the order of the patterns and then of the values.
      const textOrder = [], textCode = new Int32Array(texts.list.length).fill(-1), idOrder = order.slice(0, n), idCode = new Int32Array(order.length).fill(-1);
      const settle = (words) => {
        for (let i = 0; i < words.length; i++) {
          const word = words[i], kind = word >>> 29, code = word & PAYLOAD;
          if (kind === TEXT || kind === LITERAL) {
            if (textCode[code] < 0) textCode[code] = textOrder.push(texts.list[code]) - 1;
            words[i] = cell(kind, textCode[code]);
          } else if (kind === ID && code >= n) {
            if (idCode[code] < 0) idCode[code] = idOrder.push(order[code]) - 1;
            words[i] = cell(ID, idCode[code]);
          }
        }
      };
      const patternWords = patterns.done();
      settle(patternWords);
      settle(values);

      const prefixes = new Interned(), tails = [], prefixOf = new Uint32Array(idOrder.length);
      prefixes.code('');
      idOrder.forEach((id, code) => {
        const text = id < 0 ? '' : ids.list[id];
        const cut = Math.max(text.lastIndexOf('/'), text.lastIndexOf('#')) + 1;
        prefixOf[code] = prefixes.code(text.slice(0, cut));
        tails.push(text.slice(cut));
      });
      const shapeStart = [0], shapeKeys = [];
      for (const shape of shapes.list) { if (shape !== '') shapeKeys.push(...shape.split(',').map(Number)); shapeStart.push(shapeKeys.length); }
      const named = [...textOrder.map((text, i) => [text, cell(TEXT, i)]), ...idOrder.flatMap((id, code) => (id < 0 ? [] : [[ids.list[id], cell(ID, code)]]))];
      const chosen = (test) => Uint32Array.from(named.filter(([text]) => test(text)), ([, code]) => code);
      const text = arena(textOrder), tail = arena(tails), prefix = arena(prefixes.list), key = arena(keys.list);
      const rootText = JSON.stringify(root, function (name, value) { return this === root && name === '@graph' ? [] : value; });
      return writeImage({
        groupOf: groupOf.done(), groups: table.done(), pattern: patternWords, columnAt, values,
        shapeStart: Uint32Array.from(shapeStart), shapeKeys: Uint32Array.from(shapeKeys),
        keyStart: key.start, keyBytes: key.bytes, textStart: text.start, textBytes: text.bytes,
        prefixOf, tailStart: tail.start, tailBytes: tail.bytes, prefixStart: prefix.start, prefixBytes: prefix.bytes,
        wide: chosen((t) => /[^\0-\x7f]/.test(t)), special: chosen((t) => /["\\\0-\x1f]/.test(t) || !t.isWellFormed()),
        root: encodeText(rootText), kinds: encodeText(`[${kinds.list.join()}]`),
      });
    },
  };
}
