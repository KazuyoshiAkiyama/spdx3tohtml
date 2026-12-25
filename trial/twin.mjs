// The image in plain JS: typed arrays and native string functions, no Wasm.
import { individualLabel } from '../src/model/presentation.ts';
import { ARRAY, cell, COLUMN, decodeLone, encodeText, ID, LITERAL, NONE, NULL, OBJECT, OWN, PAYLOAD, TEXT } from './format.mjs';
import { COLLECTION, DOCUMENT, keyNames, NO_LINK, RELATIONSHIP, ROLES, SNIPPET, tablesOf, VALUE_CLASS } from './tables.mjs';

const FROM = 0, TO = 1;
const PACKAGES = 0, FILES = 2, DOCUMENT_TAB = 5;
const CONTAINS = 0, DEPENDS = 1, DECLARED = 2, CONCLUDED = 3;
const NEIGHBOR_SIDE_LIMIT = 50;
const ESCAPES = [];
const LINE = encodeText(`\n${' '.repeat(5000)}`), COMMA = encodeText(',\n    '), NULL_BYTES = encodeText('null');
const [TYPE, NAME, SPDX_ID, AT_ID, RELATIONSHIP_TYPE, EXPRESSION, SNIPPET_FROM, HASHES, ELEMENT, ROOT_ELEMENT, FILE_KIND, ALGORITHM, HASH_VALUE] = ROLES.map((_, i) => i + 1);

const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });
const latin1 = new TextDecoder('latin1');

function sumStarts(start) {
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
}

export const lowerCase = (bytes) => latin1.decode(bytes).toLowerCase();

// Marks each string that holds the needle.
export function scan(text, start, needle, hits) {
  const last = start.length - 2;
  let string = 0;
  for (let found = text.indexOf(needle); found >= 0; found = text.indexOf(needle, start[string])) {
    let step = 1;
    while (string + step <= last && start[string + step] <= found) { string += step; step *= 2; }
    for (; step >= 1; step /= 2) if (string + step <= last && start[string + step] <= found) string += step;
    hits[string] = 1;
    if (++string > last) return;
  }
}

// The loops over all elements are top-level functions: V8 keeps a variable that a closure shares on the heap, which is slower.
function rowsOfGroups(groupOf, groupCount) {
  const n = groupOf.length, groupStart = new Uint32Array(groupCount + 1), rowOf = new Uint32Array(n), members = new Uint32Array(n);
  for (let p = 0; p < n; p++) rowOf[p] = groupStart[groupOf[p] + 1]++;
  sumStarts(groupStart);
  for (let p = 0; p < n; p++) members[groupStart[groupOf[p]] + rowOf[p]] = p;
  return { groupStart, rowOf, members };
}

// owner: id -> first element with it. repeated: id -> all its elements, for an id of several elements.
function ownersOfIds({ groupOf, pattern, columnAt, values, prefixOf }, programs, rowOf) {
  const owner = new Uint32Array(prefixOf.length).fill(NONE), repeated = new Map();
  for (let p = 0; p < groupOf.length; p++) {
    const slot = programs[groupOf[p]].own;
    if (slot < 0) continue;
    const word = pattern[slot], kind = word >>> 29;
    const id = kind === OWN ? p : (kind === COLUMN ? values[columnAt[word & PAYLOAD] + rowOf[p]] : word) & PAYLOAD;
    if (owner[id] === NONE) owner[id] = p;
    else if (repeated.has(id)) repeated.get(id).push(p);
    else repeated.set(id, [owner[id], p]);
  }
  return { owner, repeated };
}

function linksOf({ groupOf, pattern, columnAt, values, prefixOf }, programs, rowOf, room) {
  const n = groupOf.length, start = new Uint32Array(n + 1), target = new Uint32Array(room), code = new Uint8Array(room);
  // For an element that can name an id twice under one key: id -> its last edge, plus 1, and from there back.
  const latest = programs.some(({ repeats }) => repeats) ? new Uint32Array(prefixOf.length) : null;
  let edges = 0, earlier = [];
  for (let p = 0; p < n; p++) {
    const { slots, codes, repeats, ends } = programs[groupOf[p]], row = rowOf[p], first = edges + ends;
    if (repeats) earlier = [];
    for (let i = 0; i < slots.length; i++) {
      const word = pattern[slots[i]], kind = word >>> 29;
      const id = kind === COLUMN ? values[columnAt[word & PAYLOAD] + row] & PAYLOAD : kind === OWN ? p : word & PAYLOAD;
      if (repeats && i >= ends) {
        let edge = latest[id];
        while (edge > first && code[edge - 1] !== codes[i]) edge = earlier[edge - 1 - first];
        if (edge > first) continue;
        earlier.push(latest[id]);
        latest[id] = edges + 1;
      }
      target[edges] = id;
      code[edges++] = codes[i];
    }
    start[p + 1] = edges;
  }
  return edges < room ? { start, target: target.slice(0, edges), code: code.slice(0, edges) } : { start, target, code };
}

// The edges into an id: relationship ends, then property references, each in document order.
function linksInto(programs, groupOf, start, target, code, idCount) {
  const n = groupOf.length, intoStart = new Uint32Array(idCount + 1), into = new Uint32Array(target.length), intoCode = new Uint8Array(target.length);
  for (let edge = 0; edge < target.length; edge++) intoStart[target[edge] + 1]++;
  sumStarts(intoStart);
  const next = intoStart.slice();
  for (const ends of [true, false]) {
    for (let p = 0; p < n; p++) {
      const middle = start[p] + programs[groupOf[p]].ends, end = ends ? middle : start[p + 1];
      for (let edge = ends ? start[p] : middle; edge < end; edge++) { const to = next[target[edge]]++; into[to] = p; intoCode[to] = code[edge]; }
    }
  }
  return { intoStart, into, intoCode };
}

export function open(image) {
  const { groupOf, groups, pattern, columnAt, values, shapeStart, shapeKeys, prefixOf } = image;
  const n = groupOf.length, groupCount = groups.length / 2 - 1, idCount = prefixOf.length;
  const tables = tablesOf(image);

  const { groupStart, rowOf, members } = rowsOfGroups(groupOf, groupCount);

  const skip = (slot) => {
    let left = 1;
    while (left > 0) {
      const word = pattern[slot++], kind = word >>> 29, payload = word & PAYLOAD;
      left += (kind === OBJECT ? shapeStart[payload + 1] - shapeStart[payload] : kind === ARRAY ? payload : 0) - 1;
    }
    return slot;
  };
  const at = (slot, element) => {
    const word = pattern[slot], kind = word >>> 29;
    return kind === COLUMN ? values[columnAt[word & PAYLOAD] + rowOf[element]] : kind === OWN ? cell(ID, element) : word;
  };
  const kindAt = (slot) => {
    const word = pattern[slot], kind = word >>> 29;
    return kind === COLUMN ? values[columnAt[word & PAYLOAD]] >>> 29 : kind === OWN ? ID : kind;
  };
  // The places of the values of an object, by the role of their names.
  const fieldsOf = (slot) => {
    const found = new Array(ROLES.length + 1).fill(-1);
    const shape = pattern[slot++] & PAYLOAD;
    for (let key = shapeStart[shape]; key < shapeStart[shape + 1]; key++, slot = skip(slot)) {
      const role = tables.role[shapeKeys[key]];
      if (role > 0) found[role] = slot;
    }
    return found;
  };
  const isId = (slot) => slot >= 0 && kindAt(slot) === ID;
  const idSlot = (fields) => (isId(fields[SPDX_ID]) ? fields[SPDX_ID] : isId(fields[AT_ID]) ? fields[AT_ID] : -1);
  const itemsAt = (slot) => {
    if (slot < 0) return [];
    if (pattern[slot] >>> 29 !== ARRAY) return [slot];
    const items = [];
    for (let left = pattern[slot++] & PAYLOAD; left > 0; left--, slot = skip(slot)) items.push(slot);
    return items;
  };
  // The places of the ids that refIds of the source reads.
  const refSlots = (slot) => {
    const found = [];
    for (const item of itemsAt(slot)) {
      const id = kindAt(item) === ID ? item : pattern[item] >>> 29 === OBJECT ? idSlot(fieldsOf(item)) : -1;
      if (id >= 0) found.push(id);
    }
    return found;
  };

  function programOf(group) {
    const kind = groups[group * 2 + 1], top = groups[group * 2], flags = tables.kinds[kind * 4 + 2];
    const fields = fieldsOf(top), slots = [], codes = [];
    const add = (slot, code) => { slots.push(slot); codes.push(code); };
    const references = (slot, code) => {
      if (kindAt(slot) === ID) { add(slot, code); return slot + 1; }
      const word = pattern[slot];
      if (word >>> 29 === ARRAY) { slot++; for (let left = word & PAYLOAD; left > 0; left--) slot = references(slot, code); return slot; }
      if (word >>> 29 !== OBJECT) return slot + 1;
      const id = idSlot(fieldsOf(slot));
      if (id >= 0) add(id, code);
      return linked(slot);
    };
    const linked = (slot) => {
      const shape = pattern[slot++] & PAYLOAD;
      for (let key = shapeStart[shape]; key < shapeStart[shape + 1]; key++) {
        const code = tables.link[shapeKeys[key]];
        slot = code === NO_LINK || code <= TO ? skip(slot) : references(slot, code);
      }
      return slot;
    };
    let from = 0;
    if (flags & RELATIONSHIP) {
      for (const slot of refSlots(slotOfLink(top, FROM))) add(slot, FROM);
      from = slots.length;
      for (const slot of refSlots(slotOfLink(top, TO))) add(slot, TO);
    }
    const ends = slots.length;
    linked(top);
    return {
      fields, from, ends, flags, kind, own: idSlot(fields), slots: Uint32Array.from(slots), codes: Uint8Array.from(codes),
      repeats: new Set(codes.slice(ends)).size < codes.length - ends, tab: tables.kinds[kind * 4], fact: tables.kinds[kind * 4 + 1],
    };
  }
  function slotOfLink(top, link) {
    const shape = pattern[top] & PAYLOAD;
    let slot = top + 1;
    for (let key = shapeStart[shape]; key < shapeStart[shape + 1]; key++, slot = skip(slot)) if (tables.link[shapeKeys[key]] === link) return slot;
    return -1;
  }

  const programs = Array.from({ length: groupCount }, (_, group) => programOf(group));
  const rowsOf = (group) => members.subarray(groupStart[group], groupStart[group + 1]);
  const programAt = (element) => programs[groupOf[element]];
  const ownId = (element) => { const slot = programAt(element).own; return slot < 0 ? NONE : at(slot, element) & PAYLOAD; };

  let document = n;
  const counts = new Array(7).fill(0);
  programs.forEach(({ tab, flags, from, ends }, group) => {
    const rows = groupStart[group + 1] - groupStart[group];
    counts[tab] += rows * (flags & RELATIONSHIP ? Math.max(1, from) * Math.max(1, ends - from) : 1);
    if (flags & DOCUMENT) document = Math.min(document, members[groupStart[group]]);
  });
  if (document < n) { counts[DOCUMENT_TAB]++; counts[programAt(document).tab]--; }
  const tabOf = (element) => (element === document ? DOCUMENT_TAB : programs[groupOf[element]].tab);
  function elementsWhere(test) {
    const chosen = programs.flatMap((program, group) => (test(program) ? [rowsOf(group)] : []));
    const all = new Uint32Array(chosen.reduce((sum, rows) => sum + rows.length, 0));
    let total = 0;
    for (const rows of chosen) { all.set(rows, total); total += rows.length; }
    return all.sort();
  }

  const { owner, repeated } = ownersOfIds(image, programs, rowOf);
  const room = programs.reduce((sum, { slots }, group) => sum + slots.length * (groupStart[group + 1] - groupStart[group]), 0);
  const { start, target, code } = linksOf(image, programs, rowOf, room);
  const { intoStart, into, intoCode } = linksInto(programs, groupOf, start, target, code, idCount);

  // Contents and owners, with the rules of table-index.ts.

  const packages = elementsWhere(({ tab }) => tab === PACKAGES);
  const contentStart = new Uint32Array(n + 1);
  let contentItems, ownerStart, ownerItems;
  {
    const holding = programs.flatMap(({ fact, flags }, group) => (fact === CONTAINS && flags & RELATIONSHIP ? [group] : []));
    const eachContains = (visit) => {
      for (const group of holding) {
        const { from, ends } = programs[group];
        for (const p of rowsOf(group)) {
          for (let f = start[p]; f < start[p] + from; f++) {
            const holder = owner[target[f]];
            if (holder === NONE) continue;
            for (let t = start[p] + from; t < start[p] + ends; t++) if (owner[target[t]] !== NONE) visit(holder, owner[target[t]]);
          }
        }
      }
    };
    const heldStart = new Uint32Array(n + 1);
    eachContains((holder) => { heldStart[holder + 1]++; });
    sumStarts(heldStart);
    const next = heldStart.slice(), held = new Uint32Array(heldStart[n]);
    eachContains((holder, member) => { held[next[holder]++] = member; });

    const lastWalk = new Uint32Array(n);
    let walk = 0;
    const meets = (element) => (lastWalk[element] === walk ? false : ((lastWalk[element] = walk), true));
    const found = [];
    const containedOutsideNestedPackages = (holder) => {
      walk++;
      meets(holder);
      found.length = 0;
      for (let i = heldStart[holder]; i < heldStart[holder + 1]; i++) if (meets(held[i])) found.push(held[i]);
      for (let step = 0; step < found.length; step++) {
        const element = found[step], end = heldStart[element + 1];
        if (heldStart[element] === end || tabOf(element) === PACKAGES) continue;
        for (let i = heldStart[element]; i < end; i++) if (meets(held[i])) found.push(held[i]);
      }
    };
    const placeContents = (lists) => {
      contentItems = new Uint32Array(lists.reduce((sum, list) => sum + list.length, 0));
      contentStart.fill(0);
      let total = 0;
      lists.forEach((list, i) => { contentItems.set(list, total); total += list.length; contentStart[packages[i] + 1] = list.length; });
      sumStarts(contentStart);
    };
    const placeOwners = (extra) => {
      ownerStart = new Uint32Array(n + 1);
      for (const member of contentItems) if (tabOf(member) === FILES) ownerStart[member + 1]++;
      for (const [member] of extra) ownerStart[member + 1]++;
      sumStarts(ownerStart);
      const next = ownerStart.slice();
      ownerItems = new Uint32Array(ownerStart[n]);
      for (const p of packages) for (let i = contentStart[p]; i < contentStart[p + 1]; i++) if (tabOf(contentItems[i]) === FILES) ownerItems[next[contentItems[i]]++] = p;
      for (const [member, holder] of extra) ownerItems[next[member]++] = holder;
    };

    let lists = Array.from(packages, (p) => { containedOutsideNestedPackages(p); return Uint32Array.from(found).sort(); });
    placeContents(lists);
    const inPackage = new Uint8Array(n);
    for (const member of contentItems) inPackage[member] = 1;
    const collected = [];
    for (const p of elementsWhere(({ flags, tab }) => (flags & COLLECTION) !== 0 && tab !== PACKAGES)) {
      containedOutsideNestedPackages(p);
      const { fields } = programAt(p);
      for (const slot of [...refSlots(fields[ELEMENT]), ...refSlots(fields[ROOT_ELEMENT])]) {
        const member = owner[at(slot, p) & PAYLOAD];
        if (member !== NONE && meets(member)) found.push(member);
      }
      for (const member of found) if (tabOf(member) === FILES && inPackage[member] === 0) collected.push([member, p]);
    }
    placeOwners(collected);
    const holderOf = new Map(), ofSnippets = [];
    for (const p of elementsWhere(({ tab, fields }) => tab === FILES && fields[SNIPPET_FROM] >= 0)) {
      const file = refSlots(programAt(p).fields[SNIPPET_FROM]).map((slot) => owner[at(slot, p) & PAYLOAD]).find((element) => element !== NONE);
      if (file === undefined || ownerStart[p] < ownerStart[p + 1]) continue;
      const holder = holderOf.get(file) ?? file;
      holderOf.set(p, holder);
      for (let i = ownerStart[holder]; i < ownerStart[holder + 1]; i++) ofSnippets.push([p, ownerItems[i]]);
    }
    if (ofSnippets.length > 0) {
      const added = Map.groupBy(ofSnippets, ([, holder]) => holder);
      lists = lists.map((list, i) => (added.has(packages[i]) ? Uint32Array.from([...list, ...added.get(packages[i]).map(([snippet]) => snippet)]).sort() : list));
      placeContents(lists);
      placeOwners([...collected, ...ofSnippets.filter(([, holder]) => tabOf(holder) !== PACKAGES)]);
    }
  }

  const special = new Set(image.special);
  const textOf = (word) => {
    if (word >>> 29 === NULL) return '';
    const code = word & PAYLOAD, decode = special.has(word) ? decodeLone : (bytes) => utf8.decode(bytes);
    if (word >>> 29 !== ID) return decode(image.textBytes.subarray(image.textStart[code], image.textStart[code + 1] - 1));
    const prefix = prefixOf[code], head = image.prefixBytes.subarray(image.prefixStart[prefix], image.prefixStart[prefix + 1] - 1), tail = image.tailBytes.subarray(image.tailStart[code], image.tailStart[code + 1] - 1);
    const whole = new Uint8Array(head.length + tail.length);
    whole.set(head);
    whole.set(tail, head.length);
    return decode(whole);
  };
  const lengthOf = (word) => image.textStart[(word & PAYLOAD) + 1] - image.textStart[word & PAYLOAD] - 1;
  const hasText = (slot, element) => slot >= 0 && kindAt(slot) === TEXT && lengthOf(at(slot, element)) > 0;
  // The string of displayName of the source.
  const labelOf = (element) => {
    const { fields, own, kind } = programAt(element);
    if (hasText(fields[EXPRESSION], element)) return at(fields[EXPRESSION], element);
    if (hasText(fields[NAME], element)) return at(fields[NAME], element);
    if (own >= 0) return at(own, element);
    const type = itemsAt(fields[TYPE])[tables.kinds[kind * 4 + 3]];
    return type !== undefined && kindAt(type) === TEXT ? at(type, element) : cell(NULL, 0);
  };
  const labelText = (id) => (owner[id] === NONE ? individualLabel(textOf(cell(ID, id))) ?? textOf(cell(ID, id)) : textOf(labelOf(owner[id])));

  // Strings that are not ASCII are blanked in the one-byte strings and searched in wide. An id is wide when its prefix is, so prefixes lose only the bytes above 127.
  const blanked = (bytes, start, space) => {
    const copy = bytes.slice();
    for (const word of image.wide) if (word >>> 29 === space) copy.fill(0, start[word & PAYLOAD], start[(word & PAYLOAD) + 1]);
    return copy;
  };
  const once = (make) => { let made; return () => (made ??= make()); };
  const lower = {
    texts: once(() => lowerCase(blanked(image.textBytes, image.textStart, TEXT))),
    tails: once(() => lowerCase(blanked(image.tailBytes, image.tailStart, ID))),
    prefixes: once(() => lowerCase(image.prefixBytes.map((byte) => (byte > 127 ? 0 : byte)))),
    wide: once(() => Array.from(image.wide, (word) => textOf(word).toLowerCase())),
  };
  // `scanned` holds the hits in the texts and the tails, when workers have looked for them.
  function stringHits(needle, scanned) {
    const texts = scanned?.texts ?? new Uint8Array(image.textStart.length - 1), ids = scanned?.tails ?? new Uint8Array(idCount);
    const cut = Math.max(needle.lastIndexOf('/'), needle.lastIndexOf('#')) + 1;
    if (scanned === undefined) {
      scan(lower.texts(), image.textStart, needle, texts);
      if (cut === 0) scan(lower.tails(), image.tailStart, needle, ids);
    }
    const HOLDS = 1, ENDS_WITH_HEAD = 2;
    const prefixes = new Uint8Array(image.prefixStart.length - 1);
    scan(lower.prefixes(), image.prefixStart, needle, prefixes);
    if (cut > 0 && cut < needle.length) {
      const head = needle.slice(0, cut);
      for (let i = 0; i < prefixes.length; i++) {
        const from = image.prefixStart[i + 1] - 1 - cut;
        if (prefixes[i] === 0 && from >= image.prefixStart[i] && lower.prefixes().startsWith(head, from)) prefixes[i] = ENDS_WITH_HEAD;
      }
    }
    if (prefixes.some((how) => how > 0)) {
      const rest = needle.slice(cut);
      for (let id = 0; id < idCount; id++) {
        const how = prefixes[prefixOf[id]];
        if (how === HOLDS || (how === ENDS_WITH_HEAD && lower.tails().startsWith(rest, image.tailStart[id]))) ids[id] = 1;
      }
    }
    lower.wide().forEach((text, i) => { if (text.includes(needle)) (image.wide[i] >>> 29 === ID ? ids : texts)[image.wide[i] & PAYLOAD] = 1; });
    return { texts, ids };
  }
  function elementHits({ texts, ids }) {
    const hits = new Uint8Array(n);
    for (let group = 0; group < groupCount; group++) {
      const first = groupStart[group], rows = groupStart[group + 1] - first, columns = [];
      let all = false;
      for (let slot = groups[group * 2]; slot < groups[group * 2 + 2] && !all; slot++) {
        const word = pattern[slot], kind = word >>> 29;
        if (kind === COLUMN || kind === OWN) columns.push(word);
        else if (kind <= LITERAL) all = (kind === ID ? ids : texts)[word & PAYLOAD] === 1;
      }
      if (all) { for (let i = 0; i < rows; i++) hits[members[first + i]] = 1; continue; }
      for (const word of columns) {
        if (word >>> 29 === OWN) { for (let i = 0; i < rows; i++) hits[members[first + i]] |= ids[members[first + i]]; continue; }
        const from = columnAt[word & PAYLOAD], found = values[from] >>> 29 === ID ? ids : texts;
        for (let i = 0; i < rows; i++) hits[members[first + i]] |= found[values[from + i] & PAYLOAD];
      }
    }
    return hits;
  }
  function marked(hits) {
    let count = 0;
    const found = new Uint32Array(n);
    for (let p = 0; p < n; p++) if (hits[p] === 1) found[count++] = p;
    return found.slice(0, count);
  }

  const valueNode = (id) => {
    const element = owner[id & PAYLOAD];
    return element !== NONE && (programAt(element).flags & VALUE_CLASS || textOf(id).startsWith('_:')) ? element : NONE;
  };
  // The hashes that the cell shows, as [cell of the algorithm or null, cell of the value].
  function hashesOf(element) {
    const found = [];
    for (const item of itemsAt(programAt(element).fields[HASHES])) {
      let holder = element, fields, id = -1;
      if (pattern[item] >>> 29 === OBJECT) {
        const shape = pattern[item] & PAYLOAD;
        fields = fieldsOf(item);
        if (shapeStart[shape + 1] - shapeStart[shape] === 1 && isId(fields[AT_ID])) id = fields[AT_ID];
      } else if (kindAt(item) === ID) id = item;
      else continue;
      if (id >= 0) {
        holder = valueNode(at(id, element));
        if (holder === NONE) continue;
        fields = programAt(holder).fields;
      }
      if (hasText(fields[HASH_VALUE], holder)) found.push([hasText(fields[ALGORITHM], holder) ? at(fields[ALGORITHM], holder) : null, at(fields[HASH_VALUE], holder)]);
    }
    return found;
  }

  function relatedTargets(element, fact) {
    const id = ownId(element), found = new Set();
    if (id === NONE || owner[id] !== element) return found;
    for (let edge = intoStart[id]; edge < intoStart[id + 1] && intoCode[edge] <= TO; edge++) {
      const source = into[edge], program = programAt(source);
      if (intoCode[edge] !== FROM || program.fact !== fact) continue;
      for (let to = start[source] + program.from; to < start[source] + program.ends; to++) found.add(target[to]);
    }
    return found;
  }
  const dependencies = (element) => Uint32Array.from([...relatedTargets(element, DEPENDS)].filter((id) => owner[id] !== NONE), (id) => owner[id]);

  const DIRECTORY = encodeText('directory');
  const isDirectory = (slot, p) => {
    if (slot < 0 || kindAt(slot) !== TEXT || lengthOf(at(slot, p)) !== DIRECTORY.length) return false;
    const from = image.textStart[at(slot, p) & PAYLOAD];
    return DIRECTORY.every((byte, i) => image.textBytes[from + i] === byte);
  };

  // The rows of the Files tab: the values of a file and the texts of its cells.
  function searchFiles(needle) {
    const strings = stringHits(needle), hits = elementHits(strings);
    const hit = (word) => (word >>> 29 === ID ? strings.ids[word & PAYLOAD] : word >>> 29 === NULL ? 0 : strings.texts[word & PAYLOAD]) === 1;
    const labelHits = new Uint8Array(idCount); // 1: no, 2: yes
    const labelHit = (id) => {
      if (labelHits[id] === 0) {
        const fixed = owner[id] === NONE ? individualLabel(textOf(cell(ID, id))) : undefined;
        labelHits[id] = 1 + Number(fixed !== undefined ? fixed.toLowerCase().includes(needle) : hit(owner[id] === NONE ? cell(ID, id) : labelOf(owner[id])));
      }
      return labelHits[id] === 2;
    };
    programs.forEach(({ fact, from, ends }, group) => {
      if (fact !== DECLARED && fact !== CONCLUDED) return;
      for (const p of rowsOf(group)) {
        const middle = start[p] + from, end = start[p] + ends;
        let found = false;
        for (let edge = middle; edge < end && !found; edge++) found = labelHit(target[edge]);
        if (found) for (let edge = start[p]; edge < middle; edge++) if (owner[target[edge]] !== NONE) hits[owner[target[edge]]] = 1;
      }
    });
    const ownerHits = new Uint8Array(n);
    const ownerHit = (element) => {
      if (ownerHits[element] === 0) ownerHits[element] = 1 + Number(hit(labelOf(element)));
      return ownerHits[element] === 2;
    };
    // Only a needle with a comma can reach over two chips, and only one with a colon over the two parts of a hash.
    const joined = needle.includes(','), hashed = needle.includes(':');
    const inList = (texts) => texts.length > 1 && texts.join(', ').toLowerCase().includes(needle);
    programs.forEach(({ tab, fields, flags }, group) => {
      if (tab !== FILES) return;
      const snippets = refSlots(fields[SNIPPET_FROM]), checksHashes = hashed || itemsAt(fields[HASHES]).some((item) => kindAt(item) === ID || idSlot(pattern[item] >>> 29 === OBJECT ? fieldsOf(item) : []) >= 0);
      for (const p of rowsOf(group)) {
        if (hits[p] === 1) continue;
        let found = (flags & SNIPPET ? 'snippet' : isDirectory(fields[FILE_KIND], p) ? 'directory' : 'file').includes(needle);
        for (let i = ownerStart[p]; i < ownerStart[p + 1] && !found; i++) found = ownerHit(ownerItems[i]);
        for (let i = 0; i < snippets.length && !found; i++) found = labelHit(at(snippets[i], p) & PAYLOAD);
        if (!found && checksHashes) {
          found = hashesOf(p).some(([algorithm, value]) => hit(value) || (algorithm !== null && (hit(algorithm) || (hashed && `${textOf(algorithm)}: ${textOf(value)}`.toLowerCase().includes(needle)))));
        }
        if (!found && joined) {
          found = inList(Array.from(ownerItems.subarray(ownerStart[p], ownerStart[p + 1]), (holder) => textOf(labelOf(holder))))
            || [DECLARED, CONCLUDED].some((fact) => inList(Array.from(relatedTargets(p, fact), labelText)))
            || inList(Array.from(new Set(snippets.map((slot) => at(slot, p) & PAYLOAD)), labelText));
        }
        if (found) hits[p] = 1;
      }
    });
    for (let p = 0; p < n; p++) if (hits[p] === 1 && tabOf(p) !== FILES) hits[p] = 0;
    return marked(hits);
  }

  // 3 words a package: element, files, dependencies.
  function packageCounts() {
    const out = new Uint32Array(packages.length * 3);
    packages.forEach((p, i) => {
      let files = 0;
      for (let item = contentStart[p]; item < contentStart[p + 1]; item++) if (tabOf(contentItems[item]) === FILES) files++;
      out[i * 3] = p;
      out[i * 3 + 1] = files;
      out[i * 3 + 2] = dependencies(p).length;
    });
    return out;
  }

  // The relationships that name the id, in document order.
  function relationshipsOf(id) {
    const found = [];
    if (id === NONE) return found;
    for (let edge = intoStart[id]; edge < intoStart[id + 1] && intoCode[edge] <= TO; edge++) if (found.at(-1) !== into[edge]) found.push(into[edge]);
    return found;
  }

  function scope(element) {
    const inside = new Uint8Array(n), walked = new Uint8Array(n), queue = [element];
    inside[element] = 1;
    for (let i = contentStart[element]; i < contentStart[element + 1]; i++) inside[contentItems[i]] = 1;
    for (let next = 0; next < queue.length; next++) {
      const p = queue[next];
      if (walked[p] === 1) continue;
      walked[p] = inside[p] = 1;
      queue.push(...dependencies(p));
    }
    const id = ownId(element);
    for (const p of relationshipsOf(id)) {
      const { from, ends } = programAt(p), middle = start[p] + from, end = start[p] + ends;
      const add = (first, stop) => { for (let edge = first; edge < stop; edge++) if (owner[target[edge]] !== NONE) inside[owner[target[edge]]] = 1; };
      if (target.subarray(start[p], middle).includes(id)) add(middle, end);
      if (target.subarray(middle, end).includes(id)) add(start[p], middle);
    }
    return marked(inside);
  }

  function licenseUsers(element) {
    const license = ownId(element);
    if (license === NONE) return 0;
    const users = new Set(); // ids, and idCount + p for an element p without an id
    for (let edge = intoStart[license]; edge < intoStart[license + 1]; edge++) {
      const source = into[edge], id = ownId(source);
      if (intoCode[edge] > TO) users.add(id === NONE ? idCount + source : id);
      else if (intoCode[edge] === TO && owner[license] === element) for (let from = start[source]; from < start[source] + programAt(source).from; from++) users.add(target[from]);
    }
    users.delete(license);
    return users.size;
  }

  const keys = keyNames(image), linkNames = [];
  tables.link.forEach((link, key) => { linkNames[link] = keys[key]; });
  const holders = (id) => repeated.get(id) ?? (owner[id] === NONE ? [] : [owner[id]]);
  const eachHolder = (first, end, visit) => {
    for (let edge = first; edge < end; edge++) {
      const id = target[edge], same = repeated.size > 0 ? repeated.get(id) : undefined;
      if (same !== undefined) same.forEach(visit);
      else if (owner[id] !== NONE) visit(owner[id]);
    }
  };
  const relationshipLabel = (p) => { const slot = programAt(p).fields[RELATIONSHIP_TYPE]; return slot >= 0 && kindAt(slot) === TEXT ? textOf(at(slot, p)) : ''; };

  // The rules of neighbor-graph.ts.
  function neighbors(center) {
    const IN = 1, OUT = 2, CENTER = 3, sides = new Uint8Array(n), placed = [center], edgeList = [];
    sides[center] = CENTER;
    const place = (p, side) => {
      if (sides[p] === 0) placed.push(p);
      if (sides[p] < side) sides[p] = side;
    };
    const add = (source, end, label, index) => { if (source !== end) edgeList.push({ index, source, target: end, label }); };
    const id = ownId(center), { flags, ends } = programAt(center);
    const touching = new Set(relationshipsOf(id));
    if (flags & RELATIONSHIP) touching.add(center);
    for (const p of [...touching].sort((a, b) => a - b)) {
      const { from, ends } = programAt(p), middle = start[p] + from, end = start[p] + ends, label = relationshipLabel(p);
      if (p === center || target.subarray(middle, end).includes(id)) eachHolder(start[p], middle, (source) => { place(source, IN); add(source, center, label, p); });
      if (p === center || target.subarray(start[p], middle).includes(id)) eachHolder(middle, end, (to) => { place(to, OUT); add(center, to, label, p); });
    }
    for (let edge = start[center] + ends; edge < start[center + 1]; edge++) for (const p of holders(target[edge])) { place(p, OUT); add(center, p, linkNames[code[edge]]); }
    if (id !== NONE) {
      for (let edge = intoStart[id]; edge < intoStart[id + 1]; edge++) {
        const source = into[edge];
        if (intoCode[edge] <= TO || source === center || programAt(source).flags & RELATIONSHIP) continue;
        place(source, IN);
        add(source, center, linkNames[intoCode[edge]]);
      }
    }
    for (const info of edgeList.filter((edge) => edge.source === center && edge.label === 'creationInfo').map((edge) => edge.target)) {
      for (const key of ['createdBy', 'createdUsing']) {
        for (const slot of refSlots(slotOfLink(groups[groupOf[info] * 2], linkNames.indexOf(key)))) for (const agent of holders(at(slot, info) & PAYLOAD)) { place(agent, OUT); add(info, agent, key); }
      }
    }
    const kept = [], isKept = new Uint8Array(n), count = [0, 0, 0, 0];
    for (const p of placed.sort((a, b) => a - b)) {
      if (++count[sides[p]] > NEIGHBOR_SIDE_LIMIT) continue;
      kept.push(p);
      isKept[p] = 1;
    }
    const between = new Set();
    for (const p of kept) if (p !== center) for (const relationship of relationshipsOf(ownId(p))) if (!touching.has(relationship)) between.add(relationship);
    for (const p of between) {
      const { from, ends } = programAt(p), middle = start[p] + from, label = relationshipLabel(p), targets = [];
      eachHolder(middle, start[p] + ends, (to) => { if (isKept[to] === 1) targets.push(to); });
      eachHolder(start[p], middle, (source) => { if (isKept[source] === 1) for (const to of targets) add(source, to, label, p); });
    }
    const names = ['', 'in', 'out', 'center'];
    return finishNeighbors(center, kept.map((index) => ({ index, side: names[sides[index]] })), edgeList.filter((edge) => isKept[edge.source] === 1 && isKept[edge.target] === 1), { in: Math.max(0, count[IN] - NEIGHBOR_SIDE_LIMIT), out: Math.max(0, count[OUT] - NEIGHBOR_SIDE_LIMIT) });
  }

  // The pieces are views of one buffer, and the next piece overwrites the last one.
  function* exportPieces(size = 4 << 20) {
    const { textBytes, textStart, tailBytes, tailStart, prefixBytes, prefixStart } = image;
    const special = { [TEXT]: new Uint8Array(textStart.length), [ID]: new Uint8Array(idCount) };
    for (const word of image.special) if (word >>> 29 !== LITERAL) special[word >>> 29][word & PAYLOAD] = 1;
    const keyBytes = keys.map((key) => encodeText(`${JSON.stringify(key)}: `));
    const templates = new Array(groupCount);
    let buffer = new Uint8Array(size + (1 << 16)), used = 0, spare = new Uint8Array(1 << 12);

    // A loop beats set and subarray for short pieces.
    const copy = (bytes, from, end) => {
      const length = end - from;
      if (used + length > buffer.length) { const grown = new Uint8Array((used + length) * 2); grown.set(buffer.subarray(0, used)); buffer = grown; }
      if (length > 48) buffer.set(bytes.subarray(from, end), used);
      else for (let i = 0; i < length; i++) buffer[used + i] = bytes[from + i];
      used += length;
    };
    const escape = (bytes, from, end) => {
      let copied = from;
      for (let i = from; i < end; i++) {
        const byte = bytes[i], lone = byte === 0xed && bytes[i + 1] >= 0xa0;
        if (byte >= 32 && byte !== 34 && byte !== 92 && !lone) continue;
        copy(bytes, copied, i);
        copied = i + (lone ? 3 : 1);
        const own = lone ? encodeText(JSON.stringify(decodeLone(bytes.slice(i, copied))).slice(1, -1)) : (ESCAPES[byte] ??= encodeText(JSON.stringify(String.fromCharCode(byte)).slice(1, -1)));
        copy(own, 0, own.length);
      }
      copy(bytes, copied, end);
    };
    const put = (word) => {
      const payload = word & PAYLOAD;
      if (word >>> 29 === ID) {
        const prefix = prefixOf[payload], how = special[ID][payload] === 1 ? escape : copy;
        how(prefixBytes, prefixStart[prefix], prefixStart[prefix + 1] - 1);
        how(tailBytes, tailStart[payload], tailStart[payload + 1] - 1);
      } else (word >>> 29 === TEXT && special[TEXT][payload] === 1 ? escape : copy)(textBytes, textStart[payload], textStart[payload + 1] - 1);
    };
    const byte = (value) => { if (used === buffer.length) copy([value], 0, 1); else buffer[used++] = value; };
    const line = (depth) => copy(LINE, 0, depth + 1);

    // Writes the indented JSON of a group, and notes in `places` where the value of each column belongs.
    const write = (slot, depth, places) => {
      const word = pattern[slot], kind = word >>> 29, payload = word & PAYLOAD;
      if (kind === NULL) copy(NULL_BYTES, 0, 4);
      else if (kind === OBJECT || kind === ARRAY) {
        const count = kind === ARRAY ? payload : shapeStart[payload + 1] - shapeStart[payload];
        byte(kind === ARRAY ? 91 : 123);
        slot++;
        for (let i = 0; i < count; i++) {
          if (i > 0) byte(44);
          line(depth + 2);
          if (kind === OBJECT) { const key = keyBytes[shapeKeys[shapeStart[payload] + i]]; copy(key, 0, key.length); }
          slot = write(slot, depth + 2, places);
        }
        if (count > 0) line(depth);
        byte(kind === ARRAY ? 93 : 125);
        return slot;
      } else {
        const isQuoted = kindAt(slot) !== LITERAL;
        if (isQuoted) byte(34);
        if (kind === COLUMN || kind === OWN) places.push(used, kind === OWN ? -1 : columnAt[payload]);
        else put(word);
        if (isQuoted) byte(34);
      }
      return slot + 1;
    };
    const templateOf = (group) => {
      const output = buffer, outputUsed = used, places = [];
      buffer = spare;
      used = 0;
      write(groups[group * 2], 4, places);
      const template = { bytes: buffer.slice(0, used), places };
      spare = buffer;
      buffer = output;
      used = outputUsed;
      return template;
    };

    for (let p = 0; p < n; p++) {
      const group = groupOf[p], row = rowOf[p], rows = groupStart[group + 1] - groupStart[group];
      copy(COMMA, p === 0 ? 1 : 0, COMMA.length);
      // A group of one element has no columns.
      if (rows === 1) write(groups[group * 2], 4, []);
      else {
        const { bytes, places } = (templates[group] ??= templateOf(group));
        let copied = 0;
        for (let i = 0; i < places.length; i += 2) {
          copy(bytes, copied, places[i]);
          copied = places[i];
          put(places[i + 1] < 0 ? cell(ID, p) : values[places[i + 1] + row]);
        }
        copy(bytes, copied, bytes.length);
        if (row === rows - 1) templates[group] = undefined;
      }
      if (used >= size) { yield buffer.subarray(0, used); used = 0; }
    }
    yield buffer.subarray(0, used);
  }

  const index = () => ({ groupStart, rowOf, members, owner, start, target, code, intoStart, into, intoCode, contentStart, contentItems, ownerStart, ownerItems });
  return {
    n, counts, document: document === n ? null : document, root: utf8.decode(image.root), textsOf: (cells) => Array.from(cells, textOf), index,
    search: (needle, scanned) => needle === '' ? Uint32Array.from({ length: n }, (_, p) => p) : marked(elementHits(stringHits(needle, scanned))),
    strings: () => [[blanked(image.textBytes, image.textStart, TEXT), image.textStart], [blanked(image.tailBytes, image.tailStart, ID), image.tailStart]],
    searchFiles, packageCounts, dependencies: (elements) => Array.from(elements, dependencies), scope, neighbors, licenseUsers, exportPieces,
  };
}

export function finishNeighbors(center, nodes, edges, hidden) {
  edges.sort((a, b) => a.source - b.source || a.target - b.target || a.label.localeCompare(b.label) || (a.index ?? -1) - (b.index ?? -1));
  const seen = new Set();
  return { center, nodes, hidden, edges: edges.filter(({ index, source, target, label }) => { const key = `${index ?? ''}|${source}|${target}|${label}`; return !seen.has(key) && seen.add(key); }) };
}
