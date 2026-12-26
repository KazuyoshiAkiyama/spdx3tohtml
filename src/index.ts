import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAssets } from './assets.ts';
import { DEFAULT_TITLE, INVALID_LANG, INVALID_VIEW, isRefusal, pageOptions, unknownTheme, writePage } from './convert/page.ts';
import { isThemeName, type ThemeName } from './html/themes.ts';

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

/** The input or an option is refused. When the command refuses the same thing, the message is the line that the command prints. */
export class InputError extends Error {
  override readonly name = 'InputError';
}

type Check = readonly [valid: (value: unknown) => boolean, message: (value: unknown) => string];

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const string = (value: unknown): value is string => typeof value === 'string';
const boolean = (value: unknown): boolean => typeof value === 'boolean';
// Not instanceof: a Uint8Array of another realm is one too.
const bytes = (value: unknown): boolean => Object.prototype.toString.call(value) === '[object Uint8Array]';
const iterable = (value: unknown): boolean => [Symbol.asyncIterator, Symbol.iterator].some((key) => typeof (Object(value) as Record<symbol, unknown>)[key] === 'function');
const optional = (valid: (value: unknown) => boolean) => (value: unknown): boolean => value === undefined || valid(value);

const CHECKS: { readonly [K in 'input' | 'write' | 'options' | keyof ConvertOptions]-?: Check } = {
  input: [iterable, () => 'Invalid input. Use an iterable or an async iterable of Uint8Array or string pieces.'],
  write: [(value) => typeof value === 'function', () => 'Invalid write. Use a function.'],
  options: [record, () => 'Invalid options. Use an object.'],
  title: [optional(string), () => 'Invalid title. Use a string.'],
  lang: [optional((value) => value === 'en' || value === 'ja'), () => INVALID_LANG],
  theme: [optional((value) => string(value) && isThemeName(value)), (value) => unknownTheme(String(value))],
  edit: [optional(boolean), () => 'Invalid edit. Use true or false.'],
  view: [optional((value) => value === 'both' || value === 'table' || value === 'graph'), () => INVALID_VIEW],
  icon: [optional((value) => record(value) && string(value['name']) && bytes(value['bytes'])), () => 'Invalid icon. Use { name: string, bytes: Uint8Array }.'],
  config: [optional(string), () => 'Invalid config. Use a string.'],
  vex: [optional((value) => Array.isArray(value) && value.every((file) => record(file) && string(file['name']) && string(file['text']))), () => 'Invalid vex. Use an array of { name: string, text: string }.'],
  diff: [optional((value) => record(value) && string(value['name']) && iterable(value['input'])), () => 'Invalid diff. Use { name: string, input: Chunks }.'],
  licenseTexts: [optional(boolean), () => 'Invalid licenseTexts. Use true or false.'],
};

/** Writes one page to write, in pieces and in order, and waits for each promise that write returns. When convert rejects, write may have received part of a page. */
export async function convert(input: Chunks, write: (piece: string) => void | Promise<void>, options: ConvertOptions = {}): Promise<Converted> {
  const given: Record<string, unknown> = { input, write, options };
  for (const [key, [valid, message]] of Object.entries(CHECKS)) {
    // Read as convert reads it below, so that an inherited option is checked too.
    const value = key in given ? given[key] : (options as Record<string, unknown>)[key];
    if (!valid(value)) throw new InputError(message(value));
  }
  let own: { error: unknown } | undefined;
  const keep = (error: unknown): never => {
    own ??= { error };
    throw error;
  };
  const put = async (piece: string): Promise<void> => {
    // A stream of Node.js takes a thrown undefined for no error.
    if (own !== undefined) throw own.error;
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
    const { icon, config, diff } = options;
    const { page, warnings } = await pageOptions({
      title: options.title ?? DEFAULT_TITLE,
      theme: (options.theme ?? 'default') as ThemeName,
      lang: options.lang ?? 'en',
      edit: options.edit ?? true,
      view: options.view ?? 'both',
      licenseTexts: options.licenseTexts ?? true,
      icon: icon === undefined ? null : { name: icon.name, bytes: async () => icon.bytes },
      config: config === undefined ? null : async () => config,
      vex: (options.vex ?? []).map(({ name, text }) => ({ name, text: async () => text })),
      diff: diff === undefined ? null : { name: diff.name, input: () => from(diff.input) },
    }, assets);
    return { warnings: [...warnings, ...await writePage(from(input), put, page, assets)] };
  } catch (error) {
    if (own !== undefined) throw own.error;
    throw isRefusal(error) ? new InputError(error.message) : error;
  }
}
