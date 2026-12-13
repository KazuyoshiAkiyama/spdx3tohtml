export type NoticeBasis =
  | { kind: 'bundled' }
  | { kind: 'inlined'; host: string }
  | { kind: 'generated'; file: string };

export interface PackageNotice {
  name: string;
  version: string;
  license: string;
  basis: NoticeBasis;
  text: string;
  preserved: readonly string[];
}

export interface ThemeCredit {
  scheme: string;
  notice: string;
  license: string;
  project: string;
}

export interface DataCredit {
  name: string;
  source: string;
  license: string;
}

export interface Notices {
  product: { name: string; version: string; license: string; text: string };
  packages: readonly PackageNotice[];
  themes: readonly ThemeCredit[];
  data: readonly DataCredit[];
}

type Shape = Record<string, unknown>;

function record(value: unknown, where: string): Shape {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`Notices: ${where} is not an object`);
  return value as Shape;
}

function list(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Notices: ${where} is not an array`);
  return value;
}

function string(shape: Shape, key: string, where: string): string {
  const value = shape[key];
  if (typeof value !== 'string') throw new Error(`Notices: ${where}.${key} is not a string`);
  return value;
}

function basis(value: unknown, where: string): NoticeBasis {
  const shape = record(value, where);
  const kind = string(shape, 'kind', where);
  if (kind === 'bundled') return { kind };
  if (kind === 'inlined') return { kind, host: string(shape, 'host', where) };
  if (kind === 'generated') return { kind, file: string(shape, 'file', where) };
  throw new Error(`Notices: ${where}.kind is not a known basis`);
}

export function parseNotices(json: string): Notices {
  let top: Shape;
  try {
    top = record(JSON.parse(json), 'the document');
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Notices: the text is not JSON');
    throw error;
  }
  const product = record(top['product'], 'product');
  return {
    product: {
      name: string(product, 'name', 'product'),
      version: string(product, 'version', 'product'),
      license: string(product, 'license', 'product'),
      text: string(product, 'text', 'product'),
    },
    packages: list(top['packages'], 'packages').map((entry, at) => {
      const where = `packages[${at}]`;
      const shape = record(entry, where);
      return {
        name: string(shape, 'name', where),
        version: string(shape, 'version', where),
        license: string(shape, 'license', where),
        basis: basis(shape['basis'], `${where}.basis`),
        text: string(shape, 'text', where),
        preserved: list(shape['preserved'], `${where}.preserved`).map((item, index) => {
          if (typeof item !== 'string') throw new Error(`Notices: ${where}.preserved[${index}] is not a string`);
          return item;
        }),
      };
    }),
    themes: list(top['themes'], 'themes').map((entry, at) => {
      const where = `themes[${at}]`;
      const shape = record(entry, where);
      return { scheme: string(shape, 'scheme', where), notice: string(shape, 'notice', where), license: string(shape, 'license', where), project: string(shape, 'project', where) };
    }),
    data: list(top['data'], 'data').map((entry, at) => {
      const where = `data[${at}]`;
      const shape = record(entry, where);
      return { name: string(shape, 'name', where), source: string(shape, 'source', where), license: string(shape, 'license', where) };
    }),
  };
}
