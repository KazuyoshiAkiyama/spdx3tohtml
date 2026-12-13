import { CORE_SCHEMA, load } from 'js-yaml';
import { ConfigError, resolveLayout, type ColumnConfig } from '../config/columns.ts';
import { COLUMN_CONFIG_SCHEMA } from '../config/schema.ts';
import validate from '../config/validate-config.generated.js';

interface Failure {
  instancePath: string;
  keyword: string;
  params: Record<string, unknown>;
  message?: string;
}

const NOUN: Readonly<Record<number, string>> = { 0: 'key', 1: 'table', 2: 'key', 4: 'setting' };

function dotted(pointer: string): string {
  return pointer === '' ? '' : pointer.slice(1).split('/').map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~')).join('.');
}

type Schema = { $ref?: string; properties?: Record<string, Schema>; additionalProperties?: Schema | boolean; $defs?: Record<string, Schema> };

function resolved(node: Schema): Schema {
  return node.$ref === undefined ? node : (COLUMN_CONFIG_SCHEMA.$defs as Record<string, Schema>)[node.$ref.slice('#/$defs/'.length)] ?? node;
}

function knownKeys(segments: readonly string[]): string[] {
  let node: Schema = COLUMN_CONFIG_SCHEMA as Schema;
  for (const segment of segments) {
    const here = resolved(node);
    const next = here.properties?.[segment] ?? here.additionalProperties;
    if (typeof next !== 'object') return [];
    node = next;
  }
  return Object.keys(resolved(node).properties ?? {});
}

function describe(failure: Failure): { path: string; reason: string } {
  const path = dotted(failure.instancePath);
  const at = (name: string): string => (path === '' ? name : `${path}.${name}`);
  const { params } = failure;
  if (failure.keyword === 'additionalProperties') {
    const segments = failure.instancePath === '' ? [] : failure.instancePath.slice(1).split('/');
    const noun = NOUN[segments.length] ?? 'key';
    return { path: at(String(params['additionalProperty'])), reason: `unknown ${noun}. Known ${noun}s: ${knownKeys(segments).join(', ')}` };
  }
  if (failure.keyword === 'required') return { path: at(String(params['missingProperty'])), reason: 'is required' };
  if (failure.keyword === 'const') return { path, reason: `must be ${JSON.stringify(params['allowedValue'])}` };
  if (failure.keyword === 'enum') return { path, reason: `must be one of ${(params['allowedValues'] as unknown[]).join(', ')}` };
  if (failure.keyword === 'type') return { path, reason: params['type'] === 'object' ? 'must be a mapping' : `must be a ${String(params['type'])}` };
  if (failure.keyword === 'exclusiveMinimum') return { path, reason: `must be greater than ${String(params['limit'])}` };
  if (failure.keyword === 'minProperties') return { path, reason: 'must list at least one column' };
  return { path, reason: failure.message ?? 'is not valid' };
}

function mention(path: string, reason: string): string {
  return path === '' ? `Config: ${reason}` : `Config ${path}: ${reason}`;
}

export function parseColumnConfig(source: string): ColumnConfig {
  let data: unknown;
  try {
    data = load(source, { schema: CORE_SCHEMA });
  } catch (error) {
    const first = (error instanceof Error ? error.message : String(error)).split('\n')[0];
    throw new ConfigError(`Config is not valid YAML: ${first}`);
  }
  if (!validate(data)) {
    const [failure] = validate.errors ?? [];
    const { path, reason } = failure ? describe(failure as unknown as Failure) : { path: '', reason: 'is not valid' };
    throw new ConfigError(mention(path, reason));
  }
  const config = data as ColumnConfig;
  try {
    resolveLayout(config);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    const split = error.message.indexOf(': ');
    throw new ConfigError(mention(error.message.slice(0, split), error.message.slice(split + 2)));
  }
  return config;
}
