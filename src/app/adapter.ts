// The adapter that the operator embeds with --adapter. docs/integration/adapter.md describes the interface.
import type { Lang } from '../html/page.ts';
import { text, type CopyKey } from './i18n.ts';

const VERSION = 1;

export interface Loaded {
  text: string;
  title: string | null;
}

export interface SaveRequest {
  text: string;
  title: string;
}

export interface Adapter {
  name: string;
  load?(signal: AbortSignal): Promise<Loaded>;
  save?(request: SaveRequest): Promise<void>;
}

export class AdapterError extends Error {
  readonly words: (lang: Lang) => string;
  constructor(key: CopyKey, vars?: Readonly<Record<string, string | number>>) {
    super(text('en', key, vars));
    this.words = (lang) => text(lang, key, vars);
  }
}

const stringOr = <T>(value: unknown, other: T): string | T => (typeof value === 'string' && value !== '' ? value : other);

export function adapterFrom(value: unknown, hasDocument: boolean): Adapter {
  const given = Object(value) as Record<string, unknown>, { apiVersion, load, save } = given;
  if (!Number.isInteger(apiVersion)) throw new AdapterError('adapterMissing');
  if (apiVersion !== VERSION) throw new AdapterError('adapterVersion', { page: VERSION, adapter: String(apiVersion) });
  for (const [name, member] of [['load', load], ['save', save]] as const) if (member !== undefined && typeof member !== 'function') throw new AdapterError('adapterNoFunction', { name });
  if (load === undefined && save === undefined) throw new AdapterError('adapterEmpty');
  if (typeof load !== 'function' && !hasDocument) throw new AdapterError('adapterNoDocument');
  return {
    name: stringOr(given['name'], 'adapter'),
    ...(typeof load === 'function' && {
      async load(signal) {
        const result = Object(await load.call(given, { signal })) as Record<string, unknown>, { text: loaded, title } = result;
        if (typeof loaded !== 'string') throw new AdapterError('adapterNoText');
        return { text: loaded, title: stringOr(title, null) };
      },
    }),
    ...(typeof save === 'function' && {
      async save(request) {
        // A Response of fetch is no proof that the server stored the document.
        if (await save.call(given, request) !== undefined) throw new AdapterError('adapterSaveValue');
      },
    }),
  };
}

export function reasonOf(error: unknown, lang: Lang): string {
  if (error instanceof AdapterError) return error.words(lang);
  return stringOr(typeof error === 'string' ? error : (Object(error) as { message?: unknown }).message, text(lang, 'adapterNoReason'));
}
