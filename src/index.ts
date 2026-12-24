import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAssets } from './assets.ts';
import { ConfigError } from './config/columns.ts';
import { parseColumnConfig } from './config/yaml.ts';
import { StreamError } from './convert/input.ts';
import { DEFAULT_TITLE, DIFF_NEEDS_TABLE, iconType, iconUrl, INVALID_LANG, INVALID_VIEW, NOT_AN_ICON, readBase, unknownTheme, VEX_NEEDS_TABLE, writePage, type Base, type PageOptions } from './convert/page.ts';
import { isThemeName } from './html/themes.ts';
import { parseOpenVex, VexError } from './model/openvex.ts';

const assets = loadAssets(dirname(fileURLToPath(import.meta.url)));

/** The bytes of a JSON-LD document: a Node.js Readable, a ReadableStream, or an array of Uint8Array or string pieces. */
export type Chunks = AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>;

/** The conversion options of the command, with contents in place of file paths. */
export interface ConvertOptions {
  /** -t. The default is spdx3tohtml. */
  title?: string;
  /** --lang. The default is en. */
  lang?: 'en' | 'ja';
  /** --theme: one of the names that spdx3tohtml --help lists. The default is default. */
  theme?: string;
  /** --edit. The default is true. */
  edit?: boolean;
  /** --view. The default is both. */
  view?: 'both' | 'table' | 'graph';
  /** --icon. The extension of name gives the type: png, svg, jpg, jpeg or ico. */
  icon?: { name: string; bytes: Uint8Array };
  /** --config: the YAML text. */
  config?: string;
  /** --vex, in order. The warnings name each file by name. */
  vex?: readonly { name: string; text: string }[];
  /** --diff: the older document. The warnings and the page name it by name. */
  diff?: { name: string; input: Chunks };
  /** --license-texts. The default is true. */
  licenseTexts?: boolean;
}

export interface Converted {
  /** The lines that the command prints after "Warning: ", in the same order. */
  warnings: string[];
}

/** The input or an option is refused. The message is the line that the command prints. */
export class InputError extends Error {
  override name = 'InputError';
}

/** Writes one page to write, in pieces and in order, and waits for each promise that write returns. When convert rejects, write may have received part of a page. */
export async function convert(input: Chunks, write: (piece: string) => void | Promise<void>, options: ConvertOptions = {}): Promise<Converted> {
  let own: { error: unknown } | undefined;
  const keep = (error: unknown): never => {
    own ??= { error };
    throw error;
  };
  const put = async (piece: string): Promise<void> => {
    try {
      await write(piece);
    } catch (error) {
      keep(error);
    }
  };
  async function* from(source: Chunks): AsyncGenerator<Uint8Array | string> {
    try {
      yield* source;
    } catch (error) {
      keep(error);
    }
  }
  try {
    const { page, warnings } = await pageOptions(options, from);
    return { warnings: [...warnings, ...await writePage(from(input), put, page, assets)] };
  } catch (error) {
    if (own !== undefined) throw own.error;
    throw error instanceof StreamError || error instanceof ConfigError || error instanceof VexError ? new InputError(error.message) : error;
  }
}

async function pageOptions(options: ConvertOptions, from: (source: Chunks) => Chunks): Promise<{ page: PageOptions; warnings: string[] }> {
  const { lang = 'en', theme = 'default', view = 'both', vex: files = [] } = options;
  if (lang !== 'en' && lang !== 'ja') throw new InputError(INVALID_LANG);
  if (!isThemeName(theme)) throw new InputError(unknownTheme(theme));
  if (view !== 'both' && view !== 'table' && view !== 'graph') throw new InputError(INVALID_VIEW);
  let icon: string | null = null;
  if (options.icon !== undefined) {
    const type = iconType(options.icon.name);
    if (type === null) throw new InputError(NOT_AN_ICON);
    icon = iconUrl(type, options.icon.bytes);
  }
  const columns = options.config === undefined ? null : parseColumnConfig(options.config);
  if (files.length > 0 && view === 'graph') throw new InputError(VEX_NEEDS_TABLE);
  const vex = files.flatMap(({ name, text }) => parseOpenVex(text, name));
  let diff: Base | null = null;
  let warnings: string[] = [];
  if (options.diff !== undefined) {
    if (view === 'graph') throw new InputError(DIFF_NEEDS_TABLE);
    ({ base: diff, warnings } = await readBase(options.diff.name, from(options.diff.input)));
  }
  const page = { title: options.title ?? DEFAULT_TITLE, theme, lang, edit: options.edit ?? true, view, licenseTexts: options.licenseTexts ?? true, icon, columns, vex, diff };
  return { page, warnings };
}
