import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { basename, isAbsolute, join } from 'node:path';
import type { Lang, Views } from '../html/page.ts';
import { isThemeName, type ThemeName } from '../html/themes.ts';
import { oneLine } from '../model/one-line.ts';
import { DEFAULT_TITLE, INVALID_LANG, INVALID_VIEW, unknownTheme } from '../convert/page.ts';

export const RECOMPUTE_COMMAND = 'rehash';

export type ParsedCli =
  | { kind: 'help' }
  | { kind: 'recompute-help' }
  | { kind: 'recompute'; input: string | null; output: string | null }
  | { kind: 'version' }
  | { kind: 'default-config' }
  | { kind: 'error'; message: string }
  | {
    kind: 'convert';
    input: string | null;
    output: string | null;
    title: string | null;
    lang: Lang;
    icon: string | null;
    theme: ThemeName;
    edit: boolean;
    licenseTexts: boolean;
    view: Views;
    config: string | null;
    vex: string[];
    diff: string | null;
    adapter: string | null;
    // The value of connect-src, null without --adapter-connect.
    connect: string | null;
    serve: boolean;
    port: number;
  };

const CONVERT_OPTIONS = {
  output: { type: 'string', short: 'o' },
  title: { type: 'string', short: 't' },
  lang: { type: 'string', default: 'en' },
  icon: { type: 'string' },
  theme: { type: 'string', default: 'default' },
  edit: { type: 'string', default: 'on' },
  'license-texts': { type: 'string', default: 'on' },
  view: { type: 'string', default: 'both' },
  config: { type: 'string' },
  vex: { type: 'string', multiple: true },
  diff: { type: 'string' },
  adapter: { type: 'string' },
  'adapter-connect': { type: 'string', multiple: true },
  'print-default-config': { type: 'boolean', default: false },
  serve: { type: 'boolean', default: false },
  port: { type: 'string', short: 'p', default: '4173' },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', short: 'v', default: false },
} as const satisfies ParseArgsOptionsConfig;

const RECOMPUTE_OPTIONS = {
  output: { type: 'string', short: 'o' },
  help: { type: 'boolean', short: 'h', default: false },
} as const satisfies ParseArgsOptionsConfig;

export function parseCli(argv: string[]): ParsedCli {
  if (argv[0] === RECOMPUTE_COMMAND) return parseRecompute(argv.slice(1));
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, strict: true, options: CONVERT_OPTIONS });
  } catch (error) {
    return { kind: 'error', message: argumentError(error, argv, CONVERT_OPTIONS) };
  }

  if (parsed.values.help) return { kind: 'help' };
  if (parsed.values.version) return { kind: 'version' };
  if (parsed.values['print-default-config']) return { kind: 'default-config' };

  const lang = parsed.values.lang;
  if (lang !== 'en' && lang !== 'ja') return { kind: 'error', message: INVALID_LANG };
  const theme = parsed.values.theme;
  if (!isThemeName(theme)) return { kind: 'error', message: unknownTheme(theme) };
  const edit = parsed.values.edit;
  if (edit !== 'on' && edit !== 'off') return { kind: 'error', message: 'Invalid edit mode. Use on or off.' };
  const licenseTexts = parsed.values['license-texts'];
  if (licenseTexts !== 'on' && licenseTexts !== 'off') return { kind: 'error', message: 'Invalid value of --license-texts. Use on or off.' };
  const view = parsed.values.view;
  if (view !== 'both' && view !== 'table' && view !== 'graph') return { kind: 'error', message: INVALID_VIEW };
  if (parsed.positionals.length > 1) {
    return { kind: 'error', message: 'Specify only one input file' };
  }

  const port = parsePort(parsed.values.port);
  if (port === null) return { kind: 'error', message: 'Invalid port number' };
  if (parsed.values.serve && parsed.values.output === '-') {
    return { kind: 'error', message: '--serve cannot be used with -o -' };
  }

  const adapter = parsed.values.adapter ?? null, sources = parsed.values['adapter-connect'] ?? [];
  if (adapter === null && sources.length > 0) return { kind: 'error', message: '--adapter-connect needs --adapter' };
  const refused = sources.find((source) => !isConnectSource(source));
  if (refused !== undefined) return { kind: 'error', message: `Invalid value of --adapter-connect: ${oneLine(refused)}. Use self, or an origin such as https://sbom.example.com, with a port if it has one. http:// is for localhost and 127.0.0.1 only` };

  return {
    kind: 'convert',
    input: parsed.positionals[0] ?? null,
    output: parsed.values.output ?? null,
    title: parsed.values.title ?? null,
    lang,
    icon: parsed.values.icon ?? null,
    theme,
    edit: edit === 'on',
    licenseTexts: licenseTexts === 'on',
    view,
    config: parsed.values.config ?? null,
    vex: parsed.values.vex ?? [],
    diff: parsed.values.diff ?? null,
    adapter,
    connect: sources.length === 0 ? null : [...new Set(sources)].map((source) => (source === 'self' ? "'self'" : source)).join(' '),
    serve: parsed.values.serve,
    port,
  };
}

const ORIGIN = /^(?:https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*|http:\/\/(?:localhost|127\.0\.0\.1))(?::([1-9][0-9]{0,4}))?$/;

// The source goes into the policy of the page as it is. A URL parser would let a semicolon and an asterisk through.
function isConnectSource(source: string): boolean {
  const origin = ORIGIN.exec(source);
  return source === 'self' || origin !== null && Number(origin[1] ?? 1) <= 65535;
}

function parseRecompute(argv: string[]): ParsedCli {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, strict: true, options: RECOMPUTE_OPTIONS });
  } catch (error) {
    return { kind: 'error', message: argumentError(error, argv, RECOMPUTE_OPTIONS) };
  }
  if (parsed.values.help) return { kind: 'recompute-help' };
  if (parsed.positionals.length > 1) return { kind: 'error', message: 'Specify only one input file' };
  const output = parsed.values.output;
  return { kind: 'recompute', input: parsed.positionals[0] ?? null, output: output === undefined || output === '-' ? null : output };
}

// Node.js refuses an option without its value, and a value that starts with a dash, which it takes for another option.
function argumentError(error: unknown, argv: string[], options: ParseArgsOptionsConfig): string {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') return 'Unknown option';
  const { tokens } = parseArgs({ args: argv, allowPositionals: true, strict: false, tokens: true, options });
  for (const token of tokens) {
    if (token.kind !== 'option' || options[token.name]?.type !== 'string' || token.inlineValue === true) continue;
    if (token.value === undefined || isOption(token.value, options)) return `${token.rawName} needs a value`;
    if (token.value.length > 1 && token.value.startsWith('-')) return `${token.rawName} needs a value. To give a value that starts with -, write --${token.name}=${token.value}`;
  }
  return error.message;
}

function isOption(arg: string, options: ParseArgsOptionsConfig): boolean {
  const name = arg.split('=')[0];
  return arg === '--' || Object.entries(options).some(([long, { short }]) => name === `--${long}` || short !== undefined && arg === `-${short}`);
}

export function outputPath(cwd: string, input: string | null, output: string | null): string | null {
  if (output === '-') return null;
  return resolveInput(cwd, output ?? `${defaultTitle(input)}.html`);
}

export function resolveInput(cwd: string, input: string): string {
  return isAbsolute(input) ? input : join(cwd, input);
}

function parsePort(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const port = Number(value);
  if (port > 65535) return null;
  return port;
}

export function defaultTitle(input: string | null): string {
  if (input === null) return DEFAULT_TITLE;
  const base = basename(input);
  if (base.endsWith('.jsonld')) return base.slice(0, -'.jsonld'.length);
  if (base.endsWith('.json')) return base.slice(0, -'.json'.length);
  return base;
}
