import { ACCEPTED_LICENSES, BUILD_ONLY_LICENSES, THEME_INTRO, THEME_OUTRO } from './declared.ts';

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

function packageNotice(entry: unknown, where: string): PackageNotice {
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
}

export function parsePackageNotices(json: string): PackageNotice[] {
  let top: unknown;
  try {
    top = JSON.parse(json);
  } catch {
    throw new Error('Notices: the text is not JSON');
  }
  return list(top, 'the packages').map((entry, at) => packageNotice(entry, `packages[${at}]`));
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
    packages: list(top['packages'], 'packages').map((entry, at) => packageNotice(entry, `packages[${at}]`)),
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

function fence(content: string): string {
  const longest = Math.max(0, ...[...content.matchAll(/`+/g)].map((run) => run[0].length));
  return '`'.repeat(Math.max(3, longest + 1));
}

function block(content: string): string {
  const mark = fence(content);
  return `${mark}text\n${content.replace(/\n+$/, '')}\n${mark}`;
}

function cell(value: string): string {
  return value.replaceAll('|', '\\|');
}

function basisSentence(basis: NoticeBasis): string {
  if (basis.kind === 'inlined') return `${basis.host} contains this package, and the generated page bundles ${basis.host}.`;
  if (basis.kind === 'generated') return `This package generated \`${basis.file}\`, and the generated page bundles that file.`;
  return 'The generated page bundles this package.';
}

const GENERATED_NOTE = '`npm run generate-third-party` writes this file from the notices of the build. To change the file, run `npm run build`, and then run `npm run generate-third-party`.';
const PRESERVED_INTRO = 'The source of this package also holds these legal notices:';

function library(entry: PackageNotice, sentence: string): string[] {
  const out = [`### ${entry.name} ${entry.version}`, '', `License: ${entry.license}. ${sentence}`, '', block(entry.text), ''];
  if (entry.preserved.length > 0) out.push(PRESERVED_INTRO, '', ...entry.preserved.flatMap((item) => [block(item), '']));
  return out;
}

export function renderThirdPartyMarkdown(notices: Notices, command: readonly PackageNotice[] = []): string {
  const out: string[] = ['# Third-party notices', '', GENERATED_NOTE, ''];
  out.push('## Bundled libraries', '');
  for (const entry of notices.packages) out.push(...library(entry, basisSentence(entry.basis)));
  if (command.length > 0) {
    out.push('## Bundled in the command line tool', '', 'The command line tool, `dist/cli.js`, bundles these packages. The generated page does not.', '');
    for (const entry of command) out.push(...library(entry, 'The command line tool bundles this package.'));
  }
  out.push('## Licenses of the dependencies', '', 'A package that this project installs, for the build and the tests too, has one of these licenses. `node scripts/check-licenses.mjs` fails on any other license.', '');
  out.push(...ACCEPTED_LICENSES.map((license) => `- ${license}`), '');
  out.push('The licenses of the next list are accepted for development only. Another development dependency or the browser smoke installs each package of the list. The package is present only in a `node_modules` folder of the repository, and the published package does not contain it. The published package holds `dist`, `schema`, `README.md`, `LICENSE`, `THIRD-PARTY.md`, and `package.json`.', '');
  out.push(...BUILD_ONLY_LICENSES.map((entry) => `- ${entry.license}: \`${entry.package}\`, which \`${entry.installedBy}\` installs`), '');
  out.push('## Color themes', '', THEME_INTRO, '', '| Scheme | Author and copyright notice | License | Project |', '| --- | --- | --- | --- |');
  for (const theme of notices.themes) out.push(`| ${cell(theme.scheme)} | ${cell(theme.notice)} | ${cell(theme.license)} | <${theme.project}> |`);
  out.push('', THEME_OUTRO, '', '## Data', '', '| Data | Source | License |', '| --- | --- | --- |');
  for (const credit of notices.data) out.push(`| ${cell(credit.name)} | <${credit.source}> | ${cell(credit.license)} |`);
  return `${out.join('\n')}\n`;
}
