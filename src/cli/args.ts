import { parseArgs } from 'node:util';
import { basename, isAbsolute, join } from 'node:path';

export type ParsedCli =
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'error'; message: string }
  | {
    kind: 'convert';
    input: string | null;
    output: string | null;
    title: string;
    serve: boolean;
    port: number;
  };

export function parseCli(argv: string[]): ParsedCli {
  let parsed: {
    values: {
      output?: string;
      title: string;
      serve: boolean;
      port: string;
      help: boolean;
      version: boolean;
    };
    positionals: string[];
  };
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        output: { type: 'string', short: 'o' },
        title: { type: 'string', short: 't', default: 'SPDX Workbench' },
        serve: { type: 'boolean', default: false },
        port: { type: 'string', short: 'p', default: '4173' },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
    });
  } catch {
    return { kind: 'error', message: '未知のオプションです' };
  }

  if (parsed.values.help) return { kind: 'help' };
  if (parsed.values.version) return { kind: 'version' };
  if (parsed.positionals.length > 1) {
    return { kind: 'error', message: '入力ファイルは1つだけ指定できます' };
  }

  const port = parsePort(parsed.values.port);
  if (port === null) return { kind: 'error', message: 'ポート番号が不正です' };
  if (parsed.values.serve && parsed.values.output === '-') {
    return { kind: 'error', message: '--serve では -o - を使えません' };
  }

  return {
    kind: 'convert',
    input: parsed.positionals[0] ?? null,
    output: parsed.values.output ?? null,
    title: parsed.values.title,
    serve: parsed.values.serve,
    port,
  };
}

export function outputPath(cwd: string, input: string | null, output: string | null): string | null {
  if (output === '-') return null;
  if (output === null) return join(cwd, defaultOutputName(input));
  return isAbsolute(output) ? output : join(cwd, output);
}

export function resolveInput(cwd: string, input: string): string {
  return isAbsolute(input) ? input : join(cwd, input);
}

function defaultOutputName(input: string | null): string {
  if (input === null) return 'spdx-workbench.html';
  const base = basename(input);
  if (base.endsWith('.jsonld')) return `${base.slice(0, -'.jsonld'.length)}.html`;
  if (base.endsWith('.json')) return `${base.slice(0, -'.json'.length)}.html`;
  return `${base}.html`;
}

function parsePort(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const port = Number(value);
  if (port > 65535) return null;
  return port;
}
