// How a page holds the parts of a document in script elements. The page names the documents, the ids of their roots and any extra attribute of a root.
import { PARTS_VERSION, type PackedPart, type PartInput, type RootInput } from './format.ts';

const HTML_ESCAPE: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const JSON_ESCAPE: Readonly<Record<string, string>> = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };

const attribute = (name: string, value: string | number): string => ` ${name}="${String(value).replace(/[&<>"]/g, (char) => HTML_ESCAPE[char] ?? char)}"`;

export const partScript = (doc: string, part: PackedPart): string =>
  `<script type="application/octet-stream" class="spdx-chunk"${attribute('data-doc', doc)}${attribute('data-group', part.group)}${attribute('data-count', part.count)}${attribute('data-json', part.json)}${attribute('data-encoding', part.encoding)}>${part.data}</script>\n`;

// rootJson is the compact JSON of the root object with "@graph": [] at the place of @graph.
export const rootScript = (id: string, rootJson: string, count: number, extra: Readonly<Record<string, string>> = {}): string =>
  `<script type="application/json"${attribute('id', id)}${Object.entries(extra).map(([name, value]) => attribute(name, value)).join('')}${attribute('data-version', PARTS_VERSION)}${attribute('data-count', count)}>${rootJson.replace(/[<>&\u2028\u2029]/g, (char) => JSON_ESCAPE[char] ?? char)}</script>`;

export const partSelector = (doc: string): string => `script.spdx-chunk[data-doc="${doc}"]`;

export const PART_SCRIPT = /<script type="application\/octet-stream" class="spdx-chunk"((?: [\w-]+="[^"]*")*)>([^<]*)<\/script>/g;

const ROOT_SCRIPT = /<script type="application\/json"((?: [\w-]+="[^"]*")*)>([^<]*)<\/script>/g;

export function attributesOf(text: string): Record<string, string> {
  const named: Record<string, string> = {};
  for (const [, name = '', value = ''] of text.matchAll(/ ([\w-]+)="([^"]*)"/g)) named[name] = value.replace(/&(amp|lt|gt|quot);/g, (_, entity: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[entity] ?? '');
  return named;
}

// The root and the parts of one document in the text of a page, for a reader without a DOM.
export function pageParts(html: string, doc: string, rootId: string): { root: RootInput | null; parts: PartInput[] } {
  const roots = [...html.matchAll(ROOT_SCRIPT)].map(([, attributes = '', json = '']) => ({ named: attributesOf(attributes), json }));
  const root = roots.find(({ named }) => named['id'] === rootId);
  const parts = [...html.matchAll(PART_SCRIPT)].map(([, attributes = '', data = '']) => ({ named: attributesOf(attributes), data })).filter(({ named }) => named['data-doc'] === doc);
  return {
    root: root === undefined ? null : { version: root.named['data-version'], count: root.named['data-count'], json: root.json },
    parts: parts.map(({ named, data }) => ({ encoding: named['data-encoding'], count: named['data-count'], data })),
  };
}
