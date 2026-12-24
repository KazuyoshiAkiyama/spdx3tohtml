import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAssets } from './assets.ts';
import { DEFAULT_TITLE, INVALID_LANG, INVALID_VIEW, isRefusal, pageOptions, unknownTheme, writePage } from './convert/page.ts';
import { isThemeName } from './html/themes.ts';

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
    const { lang = 'en', theme = 'default', view = 'both', icon, config, diff } = options;
    if (lang !== 'en' && lang !== 'ja') throw new InputError(INVALID_LANG);
    if (!isThemeName(theme)) throw new InputError(unknownTheme(theme));
    if (view !== 'both' && view !== 'table' && view !== 'graph') throw new InputError(INVALID_VIEW);
    const { page, warnings } = await pageOptions({
      title: options.title ?? DEFAULT_TITLE,
      theme,
      lang,
      edit: options.edit ?? true,
      view,
      licenseTexts: options.licenseTexts ?? true,
      icon: icon === undefined ? null : { name: icon.name, bytes: async () => icon.bytes },
      config: config === undefined ? null : async () => config,
      vex: (options.vex ?? []).map(({ name, text }) => ({ name, text: async () => text })),
      diff: diff === undefined ? null : { name: diff.name, input: () => from(diff.input) },
    });
    return { warnings: [...warnings, ...await writePage(from(input), put, page, assets)] };
  } catch (error) {
    if (own !== undefined) throw own.error;
    throw isRefusal(error) ? new InputError(error.message) : error;
  }
}
