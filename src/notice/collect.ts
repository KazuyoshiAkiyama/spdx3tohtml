import { DATA_CREDITS, GENERATED, INLINED, NOT_BUNDLED, THEME_CREDITS, type GeneratedPackage, type InlinedPackage } from './declared.ts';
import type { Notices, PackageNotice } from './notices.ts';
import { RUST_NOTICES } from './rust-notices.generated.ts';

export interface FileSource {
  read(path: string): string | undefined;
  list(dir: string): readonly string[];
}

export interface Declared {
  inlined: readonly InlinedPackage[];
  generated: readonly GeneratedPackage[];
  notBundled: Readonly<Record<string, readonly string[]>>;
  compiled: readonly PackageNotice[];
}

interface CollectInput {
  moduleIds: readonly string[];
  root: string;
  source: FileSource;
  declared?: Declared;
}

export class NoticeError extends Error {
  constructor(problems: readonly string[]) {
    super(`The license notices cannot be built:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
  }
}

interface Located {
  name: string;
  dir: string;
}

const MARKER = '/node_modules/';
const LICENSE_FILE = /^(licen[cs]e|copying)(\..*)?$/i;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const DECLARED_FILE = 'src/notice/declared.ts';

function clean(id: string): string {
  const query = id.indexOf('?');
  return (query < 0 ? id : id.slice(0, query)).replaceAll('\\', '/');
}

function locate(id: string): Located | null {
  const path = clean(id);
  const at = path.lastIndexOf(MARKER);
  if (at < 0) return null;
  const parts = path.slice(at + MARKER.length).split('/');
  const name = parts.slice(0, parts[0]?.startsWith('@') ? 2 : 1).join('/');
  return { name, dir: `${path.slice(0, at + MARKER.length)}${name}` };
}

export function legalComments(source: string): string[] {
  return (source.match(BLOCK_COMMENT) ?? []).filter((comment) => comment.startsWith('/*!') || /@license|@preserve/.test(comment));
}

interface Manifest {
  version: string;
  license: string;
  dependencies: readonly string[];
}

export function collectNotices(input: CollectInput): Notices {
  const { source, root } = input;
  const declared = input.declared ?? { inlined: INLINED, generated: GENERATED, notBundled: NOT_BUNDLED, compiled: RUST_NOTICES };
  const problems: string[] = [];
  const ids = [...new Set(input.moduleIds.map(clean))].sort();
  const graph = new Map<string, { dir: string; files: string[] }>();
  for (const id of ids) {
    const found = locate(id);
    if (!found) continue;
    const entry = graph.get(found.name) ?? { dir: found.dir, files: [] };
    entry.files.push(id);
    graph.set(found.name, entry);
  }

  const manifest = (name: string, dir: string): Manifest | null => {
    const text = source.read(`${dir}/package.json`);
    if (text === undefined) {
      problems.push(`${name} has no package.json at ${dir}. Install it, or remove it from the bundle.`);
      return null;
    }
    const json = JSON.parse(text) as { version?: unknown; license?: unknown; dependencies?: unknown };
    if (typeof json.version !== 'string' || typeof json.license !== 'string') {
      problems.push(`${name} has no version or no license string in its package.json. Bundle a package that declares both.`);
      return null;
    }
    const dependencies = typeof json.dependencies === 'object' && json.dependencies !== null ? Object.keys(json.dependencies) : [];
    return { version: json.version, license: json.license, dependencies };
  };

  const licenseText = (name: string, dir: string): string | null => {
    const file = source.list(dir).filter((entry) => LICENSE_FILE.test(entry)).sort()[0];
    const text = file === undefined ? undefined : source.read(`${dir}/${file}`);
    if (text === undefined) {
      problems.push(`${name} has no license file (LICENSE, LICENCE, or COPYING) in ${dir}. Bundle a package that ships its license text.`);
      return null;
    }
    return text;
  };

  const packages: PackageNotice[] = [...declared.compiled];
  const checked: { name: string; dependencies: readonly string[] }[] = [];

  const add = (name: string, dir: string, basis: PackageNotice['basis'], preserved: readonly string[]): void => {
    const info = manifest(name, dir);
    const text = licenseText(name, dir);
    if (!info || text === null) return;
    packages.push({ name, version: info.version, license: info.license, basis, text, preserved });
    if (basis.kind !== 'generated') checked.push({ name, dependencies: info.dependencies });
  };

  for (const [name, entry] of [...graph].sort(([left], [right]) => (left < right ? -1 : 1))) {
    const found = new Set<string>();
    for (const file of entry.files) {
      for (const comment of legalComments(source.read(file) ?? '')) found.add(comment);
      const legal = source.read(`${file}.LEGAL.txt`);
      if (legal !== undefined) found.add(legal);
    }
    add(name, entry.dir, { kind: 'bundled' }, [...found]);
  }

  const modules = `${root}/node_modules`;
  for (const row of declared.inlined) {
    if (!graph.has(row.host)) problems.push(`INLINED row ${row.name} names the host ${row.host}, which is not bundled. Delete the row in ${DECLARED_FILE}.`);
    else if (graph.has(row.name)) problems.push(`INLINED row ${row.name} is bundled as a module of its own. Delete the row in ${DECLARED_FILE}.`);
    else add(row.name, `${modules}/${row.name}`, { kind: 'inlined', host: row.host }, []);
  }
  for (const row of declared.generated) {
    if (!ids.includes(`${root}/${row.file}`)) problems.push(`GENERATED row ${row.name} names ${row.file}, which is not bundled. Delete the row in ${DECLARED_FILE}.`);
    else if (graph.has(row.name)) problems.push(`GENERATED row ${row.name} is bundled as a module of its own. Delete the row in ${DECLARED_FILE}.`);
    else add(row.name, `${modules}/${row.name}`, { kind: 'generated', file: row.file }, []);
  }
  for (const [host, names] of Object.entries(declared.notBundled)) {
    const dependencies = checked.find((entry) => entry.name === host)?.dependencies;
    if (!dependencies) {
      problems.push(`NOT_BUNDLED row ${host} names a package that is not bundled. Delete the row in ${DECLARED_FILE}.`);
      continue;
    }
    for (const name of names) {
      if (!dependencies.includes(name)) problems.push(`NOT_BUNDLED row ${host} lists ${name}, which ${host} does not depend on. Delete it in ${DECLARED_FILE}.`);
      else if (graph.has(name)) problems.push(`NOT_BUNDLED row ${host} lists ${name}, which is bundled now. Delete it in ${DECLARED_FILE}.`);
    }
  }

  for (const { name, dependencies } of checked) {
    for (const dependency of dependencies) {
      const known =
        graph.has(dependency) ||
        declared.inlined.some((row) => row.name === dependency && row.host === name) ||
        (declared.notBundled[name]?.includes(dependency) ?? false);
      if (!known) problems.push(`${name} depends on ${dependency}, which is not bundled, inlined, or declared. Add it to INLINED or NOT_BUNDLED in ${DECLARED_FILE}, whichever is true.`);
    }
  }

  const product = JSON.parse(source.read(`${root}/package.json`) ?? '{}') as { name?: string; version?: string; license?: string };
  const productText = licenseText('the product', root);
  if (problems.length > 0 || productText === null) throw new NoticeError(problems);
  return {
    product: { name: product.name ?? '', version: product.version ?? '', license: product.license ?? '', text: productText },
    packages: packages.sort((left, right) => (left.name < right.name ? -1 : 1)),
    themes: THEME_CREDITS,
    data: DATA_CREDITS,
  };
}
