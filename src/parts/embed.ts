import { PARTS_VERSION, PartsError, type PackedPart, type RawPart, type RawRoot } from './format.ts';

const HTML_ESCAPE: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const JSON_ESCAPE: Readonly<Record<string, string>> = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };

const attribute = (name: string, value: string | number): string => ` ${name}="${String(value).replace(/[&<>"]/g, (char) => HTML_ESCAPE[char] ?? char)}"`;

function checkedName(name: string): string {
  if (!/^[\w-]+$/.test(name)) throw new PartsError(`A name of a document or a root id must be letters, digits, _ and -: ${name}`);
  return name;
}

export const partScript = (doc: string, part: PackedPart): string =>
  `<script type="application/octet-stream" class="jsonld-part"${attribute('data-doc', checkedName(doc))}${attribute('data-group', part.group)}${attribute('data-count', part.count)}${attribute('data-json', part.json)}${attribute('data-encoding', part.encoding)}>${part.data}</script>\n`;

export function rootScript(id: string, jsonWithEmptyGraph: string, count: number, extra: Readonly<Record<string, string>> = {}): string {
  for (const name of Object.keys(extra)) {
    if (!/^data-[\w-]+$/.test(name) || name === 'data-version' || name === 'data-count') throw new PartsError(`A root script cannot have the attribute ${name}`);
  }
  return `<script type="application/json"${attribute('id', checkedName(id))}${Object.entries(extra).map(([name, value]) => attribute(name, value)).join('')}${attribute('data-version', PARTS_VERSION)}${attribute('data-count', count)}>${jsonWithEmptyGraph.replace(/[<>&\u2028\u2029]/g, (char) => JSON_ESCAPE[char] ?? char)}</script>`;
}

export const partSelector = (doc: string): string => `script.jsonld-part[data-doc="${checkedName(doc)}"]`;

const PART_SCRIPT = /<script type="application\/octet-stream" class="jsonld-part"((?: [\w-]+="[^"]*")*)>([^<]*)<\/script>/g;

const ROOT_SCRIPT = /<script type="application\/json"((?: [\w-]+="[^"]*")*)>([^<]*)<\/script>/g;

function attributesOf(text: string): Record<string, string> {
  const named: Record<string, string> = {};
  for (const [, name = '', value = ''] of text.matchAll(/ ([\w-]+)="([^"]*)"/g)) named[name] = value.replace(/&(amp|lt|gt|quot);/g, (_, entity: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[entity] ?? '');
  return named;
}

// Reads only the scripts that partScript and rootScript write; a page from another writer needs an HTML parser.
export function partsInHtml(html: string, doc: string, rootId: string): { root: RawRoot | null; parts: RawPart[] } {
  checkedName(doc);
  checkedName(rootId);
  const roots = [...html.matchAll(ROOT_SCRIPT)].map(([, attributes = '', json = '']) => ({ named: attributesOf(attributes), json }));
  const root = roots.find(({ named }) => named['id'] === rootId);
  const parts = [...html.matchAll(PART_SCRIPT)].map(([, attributes = '', data = '']) => ({ named: attributesOf(attributes), data })).filter(({ named }) => named['data-doc'] === doc);
  return {
    root: root === undefined ? null : { version: root.named['data-version'], count: root.named['data-count'], json: root.json },
    parts: parts.map(({ named, data }) => ({ group: named['data-group'], encoding: named['data-encoding'], count: named['data-count'], data })),
  };
}
