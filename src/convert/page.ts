import { Buffer } from 'node:buffer';
import { ConfigError } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import { parseColumnConfig } from '../config/yaml.ts';
import { oneLine } from '../model/one-line.ts';
import { parseOpenVex, VexError } from '../model/openvex.ts';
import type { UnmatchedProduct, VexStatement } from '../model/vex.ts';
import type { EmbeddedAdapter, Lang, PageInput, Views } from '../html/page.ts';
import { themeCss, THEME_NAMES, type ThemeName } from '../html/themes.ts';
import { inputWarnings, StreamError, type ChunkSource, type Put } from './input.ts';
import { readBase, streamPage, type Base, type StreamAssets } from './stream.ts';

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
  adapter: EmbeddedAdapter | null;
  licenseTexts: boolean;
}

interface PageSources extends Pick<PageOptions, 'title' | 'theme' | 'lang' | 'edit' | 'view' | 'licenseTexts'> {
  icon: { name: string; bytes: () => Promise<Uint8Array> } | null;
  config: (() => Promise<string>) | null;
  vex: readonly { name: string; text: () => Promise<string> }[];
  diff: { name: string; input: () => ChunkSource } | null;
  adapter: { bytes: () => Promise<Uint8Array>; connect: string | null } | null;
}

export class OptionError extends Error {}

export const isRefusal = (error: unknown): error is Error => error instanceof StreamError || error instanceof ConfigError || error instanceof VexError || error instanceof OptionError;

// </script ends the element, <!-- can hide its end, and the parser changes NUL to U+FFFD.
const NOT_IN_A_SCRIPT = /<\/script|<!--|\0/i;

// The text goes into the page as it is, because a rewrite could change what an unknown script means.
function adapterScript(bytes: Uint8Array): string {
  let js;
  try {
    js = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new OptionError('The adapter file is not UTF-8');
  }
  const found = NOT_IN_A_SCRIPT.exec(js)?.[0];
  if (found === undefined) return js;
  throw new OptionError(found === '\0' ? 'The adapter file contains a NUL character, which a page cannot contain' : `The adapter file contains ${found}, which a page cannot contain. In a string, write ${found.replace('<', '<\\')}`);
}

export async function pageOptions(sources: PageSources, assets: StreamAssets): Promise<{ page: PageOptions; warnings: string[] }> {
  const { title, theme, lang, edit, view, licenseTexts } = sources, connect = sources.adapter?.connect;
  const adapter = sources.adapter === null ? null : { js: adapterScript(await sources.adapter.bytes()), ...(connect && { connect }) };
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
    ({ base: diff, warnings } = await readBase(sources.diff.name, sources.diff.input(), assets));
  }
  return { page: { title, theme, lang, edit, view, licenseTexts, icon, columns, vex, diff, adapter }, warnings };
}

type PageAssets = Pick<PageInput, 'css' | 'js' | 'graph' | 'validator' | 'notices'> & StreamAssets;

export async function writePage(source: ChunkSource | null, put: Put, options: PageOptions, assets: PageAssets): Promise<string[]> {
  const { icon, columns, vex, adapter } = options;
  const read = await streamPage({
    source,
    put,
    vex,
    assets,
    licenseTexts: options.licenseTexts,
    ...(options.diff === null ? {} : { diff: options.diff }),
    page: {
      title: options.title,
      css: `${assets.css}${themeCss(options.theme)}`,
      js: assets.js,
      graph: assets.graph,
      validator: assets.validator,
      notices: assets.notices,
      lang: options.lang,
      ...(icon === null ? {} : { icon }),
      ...(options.edit ? {} : { edit: false }),
      ...(options.view === 'both' ? {} : { view: options.view }),
      ...(columns === null ? {} : { columns: JSON.stringify(columns) }),
      ...(vex.length === 0 ? {} : { vex: JSON.stringify(vex) }),
      ...(adapter && { adapter }),
    },
  });
  return [...(read.problems ? inputWarnings(read.problems, 'the page', '') : []), ...unmatchedWarnings(read.unmatched)];
}

function unmatchedWarnings(unmatched: readonly UnmatchedProduct[]): string[] {
  return [...new Set(unmatched.map(({ source, label }) => `${oneLine(source)}: ${label === '' ? 'a product without a package URL' : oneLine(label)} matches no package`))];
}
