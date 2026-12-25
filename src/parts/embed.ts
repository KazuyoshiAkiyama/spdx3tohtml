import { ENCODING, type Pack } from './codec.ts';
import { PARTS_VERSION, PartsError, rawPart, rawRoot, type FoundParts, type JsonObject, type RawPart } from './format.ts';

const HTML_ESCAPE: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const JSON_ESCAPE: Readonly<Record<string, string>> = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };

const PART_CHARACTERS = 3_300_000;

// Packs overlap with reading the next elements. Against 1 at a time: the CLI on the Automotive Grade Linux sample 1590 to 1056 ms; Export HTML of that sample in Chromium 948 to 913 ms.
const PACKS_IN_FLIGHT = 4;

const attribute = (name: string, value: string | number): string => ` ${name}="${String(value).replace(/[&<>"]/g, (char) => HTML_ESCAPE[char] ?? char)}"`;

function checkedName(name: string): string {
  if (!/^[\w-]+$/.test(name)) throw new PartsError(`A name of a document or a root id must be letters, digits, _ and -: ${name}`);
  return name;
}

interface PackedPart {
  group: string;
  count: number;
  json: number;
  data: string;
}

const partScript = (doc: string, part: PackedPart): string =>
  `<script type="application/octet-stream" class="jsonld-part"${attribute('data-doc', doc)}${attribute('data-group', part.group)}${attribute('data-count', part.count)}${attribute('data-json', part.json)}${attribute('data-encoding', ENCODING)}>${part.data}</script>\n`;

function rootScript(id: string, root: JsonObject, count: number, extra: Readonly<Record<string, string>>): string {
  for (const name of Object.keys(extra)) {
    if (!/^data-[\w-]+$/.test(name) || name === 'data-version' || name === 'data-count') throw new PartsError(`A root script cannot have the attribute ${name}`);
  }
  const json = JSON.stringify(root, function (this: unknown, key, value: unknown) {
    return this === root && key === '@graph' ? [] : value;
  });
  return `<script type="application/json"${attribute('id', id)}${Object.entries(extra).map(([name, value]) => attribute(name, value)).join('')}${attribute('data-version', PARTS_VERSION)}${attribute('data-count', count)}>${json.replace(/[<>&\u2028\u2029]/g, (char) => JSON_ESCAPE[char] ?? char)}</script>`;
}

export interface DocumentWriter {
  add(element: JsonObject): Promise<void>;
  end(root: JsonObject, extra?: Readonly<Record<string, string>>): Promise<number>;
}

const partText = (batch: { keys: number[]; texts: string[] }): string => `[${JSON.stringify(batch.keys.map((at, index) => at - (batch.keys[index - 1] ?? 0)))},${batch.texts.join(',')}]`;

export function documentWriter(options: { doc: string; rootId: string; groupOf: (element: JsonObject) => string; pack: Pack; put: (text: string) => unknown; partCharacters?: number }): DocumentWriter {
  const { groupOf, pack, put, partCharacters = PART_CHARACTERS } = options;
  const doc = checkedName(options.doc);
  const rootId = checkedName(options.rootId);
  const open = new Map<string, { keys: number[]; texts: string[]; size: number }>();
  const packing: { json: number; script: Promise<string> }[] = [];
  let packingCharacters = 0;
  let key = 0;
  const writeOldestWhile = async (more: () => boolean): Promise<void> => {
    for (let oldest = packing[0]; oldest !== undefined && more(); oldest = packing[0]) {
      packing.shift();
      packingCharacters -= oldest.json;
      await put(await oldest.script);
    }
  };
  // A closure that named batch here would keep its texts alive in the context it shares with the closure given to then, until the pack ends.
  const flush = async (group: string, batch: { keys: number[]; texts: string[] }): Promise<void> => {
    const text = partText(batch);
    const count = batch.keys.length;
    const json = text.length;
    const script = pack(text).then((data) => partScript(doc, { group, count, json, data }));
    // Marks the rejection handled; it is rethrown when this part's turn to be written comes.
    script.catch(() => {});
    packing.push({ json, script });
    packingCharacters += json;
    // The characters bound the packs too, so a part of PACKS_IN_FLIGHT × partCharacters or more is written before the next element is read, as with one pack at a time.
    await writeOldestWhile(() => packing.length >= PACKS_IN_FLIGHT || packingCharacters >= PACKS_IN_FLIGHT * partCharacters);
  };
  return {
    async add(element) {
      const group = groupOf(element);
      const batch = open.get(group) ?? { keys: [], texts: [], size: 0 };
      open.set(group, batch);
      const text = JSON.stringify(element);
      batch.keys.push(key);
      key += 1;
      batch.texts.push(text);
      batch.size += text.length + 1;
      if (batch.size < partCharacters) return;
      open.delete(group);
      await flush(group, batch);
    },
    async end(root, extra = {}) {
      for (const [group, batch] of open) await flush(group, batch);
      open.clear();
      await writeOldestWhile(() => true);
      await put(rootScript(rootId, root, key, extra));
      return key;
    },
  };
}

export const partSelector = (doc: string): string => `script.jsonld-part[data-doc="${checkedName(doc)}"]`;

const PART_SCRIPT = /<script type="application\/octet-stream" class="jsonld-part"((?: [\w-]+="[^"]*")*)>([^<]*)<\/script>/g;

const ROOT_SCRIPT = /<script type="application\/json"((?: [\w-]+="[^"]*")*)>([^<]*)<\/script>/g;

function attributesOf(text: string): Record<string, string> {
  const named: Record<string, string> = {};
  for (const [, name = '', value = ''] of text.matchAll(/ ([\w-]+)="([^"]*)"/g)) named[name] = value.replace(/&(amp|lt|gt|quot);/g, (_, entity: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[entity] ?? '');
  return named;
}

export const withoutParts = (html: string): string => html.replace(new RegExp(`${PART_SCRIPT.source}\\n?`, 'g'), '');

export function partsInHtml(html: string, doc: string, rootId: string): FoundParts & { parts: RawPart[] } {
  checkedName(doc);
  checkedName(rootId);
  const roots = [...html.matchAll(ROOT_SCRIPT)].map(([, attributes = '', json = '']) => ({ named: attributesOf(attributes), json }));
  const root = roots.find(({ named }) => named['id'] === rootId);
  const parts = [...html.matchAll(PART_SCRIPT)].map(([, attributes = '', data = '']) => ({ named: attributesOf(attributes), data })).filter(({ named }) => named['data-doc'] === doc);
  return {
    root: root === undefined ? null : rawRoot(root.named, root.json),
    parts: parts.map(({ named, data }) => rawPart(named, data)),
  };
}
