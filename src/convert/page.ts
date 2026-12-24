import { Buffer, constants } from 'node:buffer';
import { ConfigError } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import { parseColumnConfig } from '../config/yaml.ts';
import { graphOf, indentedPieces, stringLimit, type SpdxDocument } from '../model/document.ts';
import { textCollector, type LicenseTexts } from '../model/license-texts.ts';
import { parseOpenVex, VexError } from '../model/openvex.ts';
import { unmatchedProducts, type UnmatchedProduct, type VexStatement } from '../model/vex.ts';
import { pageHead, pageTail, spdxWriter, type Lang, type PageInput, type Views } from '../html/page.ts';
import { themeCss, THEME_NAMES, type ThemeName } from '../html/themes.ts';
import { gzipBase64PackLevel9 } from '../parts/node.ts';
import { inputWarnings, reading, readDocument, readInput, StreamError, type ChunkSource, type InputFacts } from './input.ts';
import { oneLine } from '../model/one-line.ts';

export type Put = (text: string) => void | Promise<void>;

export interface PageStream {
  source: ChunkSource;
  page: Omit<PageInput, 'licenseTexts'>;
  diff?: { name: string; document: SpdxDocument };
  list: (() => LicenseTexts) | null;
  vex: readonly VexStatement[];
  put: Put;
  partCharacters?: number;
}

export async function streamPage(input: PageStream): Promise<{ facts: InputFacts; unmatched: UnmatchedProduct[] }> {
  const { page, put: write } = input;
  const collector = input.list === null ? null : textCollector(input.list);
  const unmatched = unmatchedProducts(input.vex);
  await write(pageHead(page));
  const writer = spdxWriter('main', gzipBase64PackLevel9, write, input.partCharacters);
  const { root, facts, problem } = await readInput(input.source, async (element) => {
    collector?.add(element);
    reading(() => unmatched.add(element));
    await writing('An element of @graph', writer.add(element));
  });
  await writing('The root without @graph', writer.end(root));
  if (problem !== null) throw new StreamError(problem);
  if (input.diff !== undefined) {
    const { name, document } = input.diff;
    const prefix = `${oneLine(name)}: `;
    const base = spdxWriter('base', gzipBase64PackLevel9, write);
    for (const element of graphOf(document)) await writing(`${prefix}An element of @graph`, base.add(element));
    await writing(`${prefix}The root without @graph`, base.end(document.root, { 'data-name': name }));
  }
  const texts = collector?.texts() ?? null;
  await write(pageTail(texts === null ? page : { ...page, licenseTexts: JSON.stringify(texts) }));
  return { facts, unmatched: unmatched.products() };
}

export const writeDocument = (document: SpdxDocument, put: Put): Promise<void> => writing('An element of @graph or the root without @graph', (async () => {
  for (const piece of indentedPieces(document)) await put(piece);
})());

const writing = <T>(what: string, work: Promise<T>): Promise<T> => work.catch((error: unknown) => {
  throw error instanceof RangeError ? new StreamError(`${what} is too large to write as one string. ${stringLimit(constants.MAX_STRING_LENGTH)}`) : error;
});

export const DEFAULT_TITLE = 'spdx3tohtml';
export const INVALID_LANG = 'Invalid language. Use ja or en.';
export const unknownTheme = (theme: string): string => `Unknown theme: ${theme}. Use one of: ${THEME_NAMES.join(', ')}`;
export const INVALID_VIEW = 'Invalid view. Use both, table or graph.';
export const NOT_AN_ICON = 'The icon is not a png, svg, jpg or ico file';
const VEX_NEEDS_TABLE = '--vex needs a table, and --view graph writes none';
const DIFF_NEEDS_TABLE = '--diff needs a table, and --view graph writes none';

const ICON_TYPE: Readonly<Record<string, string>> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  ico: 'image/x-icon',
};

export function iconType(name: string): string | null {
  const extension = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
  return Object.hasOwn(ICON_TYPE, extension) ? ICON_TYPE[extension] ?? null : null;
}

const iconUrl = (type: string, bytes: Uint8Array): string => `data:${type};base64,${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')}`;

type Base = { name: string; document: SpdxDocument };

async function readBase(name: string, source: ChunkSource): Promise<{ base: Base; warnings: string[] }> {
  const prefix = `${oneLine(name)}: `;
  const { document, facts } = await readDocument(source).catch((error: unknown) => {
    throw error instanceof StreamError ? new StreamError(`${prefix}${error.message}`) : error;
  });
  return { base: { name, document }, warnings: inputWarnings(facts, 'the page', prefix) };
}

export interface PageOptions {
  title: string;
  theme: ThemeName;
  lang: Lang;
  edit: boolean;
  view: Views;
  icon: string | null;
  columns: ColumnConfig | null;
  vex: readonly VexStatement[];
  diff: Base | null;
  licenseTexts: boolean;
}

export interface PageSources extends Pick<PageOptions, 'title' | 'theme' | 'lang' | 'edit' | 'view' | 'licenseTexts'> {
  icon: { name: string; bytes: () => Promise<Uint8Array> } | null;
  config: (() => Promise<string>) | null;
  vex: readonly { name: string; text: () => Promise<string> }[];
  diff: { name: string; input: () => ChunkSource } | null;
}

export class OptionError extends Error {}

export const isRefusal = (error: unknown): error is Error => error instanceof StreamError || error instanceof ConfigError || error instanceof VexError || error instanceof OptionError;

export async function pageOptions(sources: PageSources): Promise<{ page: PageOptions; warnings: string[] }> {
  const { title, theme, lang, edit, view, licenseTexts } = sources;
  let icon: string | null = null;
  if (sources.icon !== null) {
    const type = iconType(sources.icon.name);
    if (type === null) throw new OptionError(NOT_AN_ICON);
    try {
      icon = iconUrl(type, await sources.icon.bytes());
    } catch {
      throw new OptionError('Cannot read the icon');
    }
  }
  const columns = sources.config === null ? null : parseColumnConfig(await sources.config());
  if (sources.vex.length > 0 && view === 'graph') throw new OptionError(VEX_NEEDS_TABLE);
  let vex: readonly VexStatement[] = [];
  for (const { name, text } of sources.vex) vex = vex.concat(parseOpenVex(await text(), name));
  let diff: Base | null = null;
  let warnings: string[] = [];
  if (sources.diff !== null) {
    if (view === 'graph') throw new OptionError(DIFF_NEEDS_TABLE);
    ({ base: diff, warnings } = await readBase(sources.diff.name, sources.diff.input()));
  }
  return { page: { title, theme, lang, edit, view, licenseTexts, icon, columns, vex, diff }, warnings };
}

export type PageAssets = Pick<PageInput, 'css' | 'js' | 'graph' | 'notices'> & { licenseTexts: () => LicenseTexts };

export async function writePage(source: ChunkSource, put: Put, options: PageOptions, assets: PageAssets): Promise<string[]> {
  const { icon, columns, vex } = options;
  const read = await streamPage({
    source,
    put,
    vex,
    list: options.licenseTexts ? assets.licenseTexts : null,
    ...(options.diff === null ? {} : { diff: options.diff }),
    page: {
      title: options.title,
      css: `${assets.css}${themeCss(options.theme)}`,
      js: assets.js,
      graph: assets.graph,
      notices: assets.notices,
      lang: options.lang,
      ...(icon === null ? {} : { icon }),
      ...(options.edit ? {} : { edit: false }),
      ...(options.view === 'both' ? {} : { view: options.view }),
      ...(columns === null ? {} : { columns: JSON.stringify(columns) }),
      ...(vex.length === 0 ? {} : { vex: JSON.stringify(vex) }),
    },
  });
  return [...inputWarnings(read.facts, 'the page', ''), ...unmatchedWarnings(read.unmatched)];
}

function unmatchedWarnings(unmatched: readonly UnmatchedProduct[]): string[] {
  return [...new Set(unmatched.map(({ source, label }) => `${source}: ${label === '' ? 'a product without a package URL' : oneLine(label)} matches no package`))];
}
