import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { parseDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from './support/mount.ts';
import { collectNotices, legalComments, NoticeError, type Declared, type FileSource } from '../src/notice/collect.ts';
import { readFileSync } from 'node:fs';
import { parseNotices, parsePackageNotices, renderThirdPartyMarkdown, type Notices } from '../src/notice/notices.ts';
import { ACCEPTED_LICENSES, BUILD_ONLY_LICENSES } from '../src/notice/declared.ts';
import { RUST_NOTICES } from '../src/notice/rust-notices.generated.ts';
import { text } from '../src/app/i18n.ts';
import { THEME_NAMES } from '../src/html/themes.ts';
import { noticesJson, repoPath } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, openableDialogs, pageParts, finder } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { loadValidator } from './support/validation.ts';

const ROOT = '/repo';
const MIT = (holder: string): string => `MIT License\n\nCopyright (c) ${holder}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy`;

type Files = Record<string, string>;

function sourceOf(files: Files): FileSource {
  return {
    read: (path) => files[path],
    list: (dir) => Object.keys(files).filter((path) => path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes('/')).map((path) => path.slice(dir.length + 1)),
  };
}

function library(name: string, extra: { dependencies?: Record<string, string>; license?: string | null; licenseFile?: string | null } = {}): Files {
  const dir = `${ROOT}/node_modules/${name}`;
  const files: Files = {
    [`${dir}/package.json`]: JSON.stringify({ name, version: '1.2.3', ...(extra.license === null ? {} : { license: extra.license ?? 'MIT' }), dependencies: extra.dependencies ?? {} }),
    [`${dir}/index.js`]: 'export default 1;',
  };
  if (extra.licenseFile !== null) files[`${dir}/${extra.licenseFile ?? 'LICENSE'}`] = MIT(`${name} authors`);
  return files;
}

const NONE: Declared = { inlined: [], generated: [], notBundled: {}, compiled: [] };

function collect(files: Files, ids: string[], declared: Declared = NONE) {
  const all: Files = {
    [`${ROOT}/package.json`]: JSON.stringify({ name: 'tool', version: '9.9.9', license: 'MIT' }),
    [`${ROOT}/LICENSE`]: MIT('the tool author'),
    ...files,
  };
  return collectNotices({ moduleIds: ids, root: ROOT, source: sourceOf(all), declared });
}

const idOf = (name: string, file = 'index.js'): string => `${ROOT}/node_modules/${name}/${file}`;

describe('collectNotices', () => {
  it('finds the package behind the last node_modules and ignores a query', () => {
    const files = library('inner');
    const nested = `${ROOT}/node_modules/outer/node_modules/inner`;
    const moved: Files = Object.fromEntries(Object.entries(files).map(([path, text]) => [path.replace(`${ROOT}/node_modules/inner`, nested), text]));
    const notices = collect(moved, [`${nested}/index.js?v=1`]);
    assert.deepEqual(notices.packages.map((entry) => entry.name), ['inner']);
  });

  it('fails and names the package when a dependency is in none of the three places', () => {
    const files = { ...library('host', { dependencies: { stray: '1.0.0' } }) };
    assert.throws(() => collect(files, [idOf('host')]), (error) => error instanceof NoticeError && /host depends on stray/.test(error.message) && /INLINED or NOT_BUNDLED/.test(error.message));
  });

  it('fails when a bundled package has no license file', () => {
    const files = library('bare', { licenseFile: null });
    assert.throws(() => collect(files, [idOf('bare')]), (error) => error instanceof NoticeError && /bare has no license file/.test(error.message));
  });

  it('fails when a package declares no license', () => {
    const files = library('unlabeled', { license: null });
    assert.throws(() => collect(files, [idOf('unlabeled')]), /unlabeled has no version or no license/);
  });

  const stale: [string, Files, string[], Declared, RegExp][] = [
    ['an inlined row whose host is not bundled', library('guest'), [], { ...NONE, inlined: [{ name: 'guest', host: 'gone' }] }, /INLINED row guest names the host gone/],
    ['an inlined row whose package is bundled now', { ...library('host'), ...library('guest') }, [idOf('host'), idOf('guest')], { ...NONE, inlined: [{ name: 'guest', host: 'host' }] }, /INLINED row guest is bundled as a module/],
    ['a generated row whose file is not bundled', library('maker'), [], { ...NONE, generated: [{ name: 'maker', file: 'src/gen.js' }] }, /GENERATED row maker names src\/gen.js/],
    ['a not-bundled row whose host is not bundled', {}, [], { ...NONE, notBundled: { gone: ['x'] } }, /NOT_BUNDLED row gone names a package that is not bundled/],
    ['a not-bundled row for a dependency that is bundled now', { ...library('host', { dependencies: { other: '1' } }), ...library('other') }, [idOf('host'), idOf('other')], { ...NONE, notBundled: { host: ['other'] } }, /NOT_BUNDLED row host lists other, which is bundled now/],
    ['a not-bundled row for a dependency that is gone', library('host'), [idOf('host')], { ...NONE, notBundled: { host: ['missing'] } }, /NOT_BUNDLED row host lists missing, which host does not depend on/],
  ];
  for (const [label, files, ids, declared, pattern] of stale) {
    it(`fails on ${label}`, () => {
      assert.throws(() => collect(files, ids, declared), (error) => error instanceof NoticeError && pattern.test(error.message) && /Delete/.test(error.message));
    });
  }
});

describe('legalComments', () => {
  it('keeps /*! comments and comments with @license or @preserve', () => {
    assert.deepEqual(legalComments('/*! a */ /* b */ /* @preserve c */ /** @license d */'), ['/*! a */', '/* @preserve c */', '/** @license d */']);
  });
});

const GRANT = 'Permission is hereby granted, free of charge';

const LIBRARIES: [name: string, holder: string][] = [
  ['vue', 'Yuxi (Evan) You'],
  ['sigma', 'Alexis Jacomy'],
  ['graphology', 'Guillaume Plique'],
  ['graphology-utils', 'Guillaume Plique'],
  ['events', 'Joyent, Inc.'],
  ['tabulator-tables', 'Oli Folkerd'],
  ['@dagrejs/dagre', 'Chris Pettitt'],
  ['@dagrejs/graphlib', 'Chris Pettitt'],
  ['ajv', 'Evgeny Poberezkin'],
];

// The code of Rust in the kernel. Not each has the MIT license.
const RUST: [name: string, holder: string][] = [
  ['spdx3-rs', 'Kazuyoshi Akiyama'],
  ['Rust standard library', 'The Rust Project Developers'],
  ['Rust compiler-builtins', 'University of Illinois'],
  ['Unicode data of the Rust standard library', 'Unicode, Inc.'],
  ['dlmalloc', 'Alex Crichton'],
  ['hashbrown', 'Amanieu d\'Antras'],
];

const MODES: [label: string, args: string[]][] = [
  ['the default page', []],
  ['--edit off', ['--edit', 'off']],
  ['--view table', ['--view', 'table']],
  ['--view graph', ['--view', 'graph']],
];

function noticesOfPage(args: string[]): Notices {
  const run = spawnSync(process.execPath, [repoPath('dist/cli.js'), repoPath('fixtures/example13.spdx3.json'), '-o', '-', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(run.status, 0, run.stderr);
  const { document } = parseHTML(run.stdout);
  const script = document.getElementById('license-notices');
  assert.equal(script?.getAttribute('type'), 'application/json');
  return parseNotices(script?.textContent ?? '');
}

describe('the notices inside the generated page', () => {
  for (const [label, args] of MODES) {
    it(`contain the MIT notice of every bundled library in ${label}`, () => {
      const notices = noticesOfPage(args);
      for (const [name, holder] of LIBRARIES) {
        const found = notices.packages.find((entry) => entry.name === name);
        assert.ok(found, `${name} has no notice`);
        assert.ok(found.text.includes(holder), `${name} names ${holder}`);
        assert.ok(found.text.includes(GRANT), `${name} carries the MIT grant`);
      }
      for (const [name, holder] of RUST) assert.ok(notices.packages.find((entry) => entry.name === name)?.text.includes(holder), `${name} names ${holder}`);
      assert.ok(notices.product.text.includes('Kazuyoshi Akiyama'));
      assert.ok(notices.product.text.includes(GRANT));
      const sigma = notices.packages.find((entry) => entry.name === 'sigma');
      assert.ok(sigma?.preserved.some((line) => line.includes('regenerator-runtime') && line.includes('Copyright (c) 2014-present, Facebook, Inc.')));
      assert.ok(notices.themes.some((theme) => theme.notice.includes('Ethan Schoonover')));
      assert.ok(notices.data.some((credit) => credit.name.includes('SPDX 3.0.1 JSON Schema')));
      assert.ok(notices.data.some((credit) => credit.source.includes('spdx3-spreadsheet') && credit.license.includes('Takashi Ninjouji') && credit.license.includes('CC-BY-4.0')));
      assert.ok(notices.data.some((credit) => credit.source.includes('spdx-3-model') && credit.license.includes('Community Specification License 1.0')));
    });
  }
});

describe('the credits of the color schemes', () => {
  it('name the scheme of every theme, apart from the two of this project', () => {
    const VARIANT = /-(light|dark|mocha|dawn)$/;
    const slug = (name: string): string => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll(' ', '-').replace(VARIANT, '');
    const credited = parseNotices(noticesJson()).themes.map((theme) => slug(theme.scheme));
    assert.deepEqual(THEME_NAMES.filter((name) => !credited.includes(slug(name))), ['default', 'ultramarine'], 'add the credit to THEME_CREDITS of src/notice/declared.ts, with the name of the theme as its scheme');
  });
});

const SOURCE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' },
    { type: 'Person', spdxId: 'urn:ann', creationInfo: '_:info', name: 'Ann' },
    { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', name: 'sample', rootElement: ['urn:p'] },
    { type: 'software_Package', spdxId: 'urn:p', creationInfo: '_:info', name: 'pkg' },
  ],
});

const PAGES: [label: string, parts: Partial<MountOptions['parts']>][] = [
  ['the default page', {}],
  ['a page of --edit off', { edit: false }],
  ['a page of --view table', { view: 'table' }],
  ['a page of --view graph', { view: 'graph' }],
];

function mountPage(parts: Partial<MountOptions['parts']>) {
  const document = globalThis.document;
  const view = document.defaultView as Window & typeof globalThis;
  const root = freshRoot();
  mount({
    root,
    document: parseDocument(SOURCE),
    parts: pageParts(parts),
    searchDelay: 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: () => fakeGraph(),
  });
  const find = finder(root);
  const dialog = find<HTMLDialogElement>('dialog[data-role="license-dialog"]');
  openableDialogs(root);
  const click = (selector: string): void => void find(selector).dispatchEvent(new view.Event('click', { bubbles: true, cancelable: true }));
  return { find, click, dialog };
}

describe('the licenses entry of Menu', () => {
  for (const [label, parts] of PAGES) {
    it(`opens the notices of every library on ${label}, in both languages, and closes`, () => {
      const page = mountPage(parts);
      assert.equal(page.dialog.hasAttribute('open'), false);
      page.click('button[data-role="menu-licenses"]');
      assert.equal(page.dialog.hasAttribute('open'), true);
      const shown = page.dialog.textContent ?? '';
      assert.ok(shown.includes('Kazuyoshi Akiyama'));
      for (const [name] of [...LIBRARIES, ...RUST]) assert.ok(shown.includes(name), name);
      assert.ok(shown.includes('Permission is hereby granted, free of charge'));
      assert.ok(shown.includes('THE SOFTWARE IS PROVIDED "AS IS"'));
      assert.ok(shown.includes('Ethan Schoonover'));
      assert.equal(page.dialog.querySelector('h2')?.textContent, text('en', 'licensesTitle'));
      page.click('button[data-lang="ja"]');
      assert.equal(page.dialog.querySelector('h2')?.textContent, text('ja', 'licensesTitle'));
      assert.equal(page.find('button[data-role="menu-licenses"]').textContent, text('ja', 'licenses'));
      page.click('button[data-role="license-close"]');
      assert.equal(page.dialog.hasAttribute('open'), false);
    });
  }

  it('names the version and the license of the tool', () => {
    const page = mountPage({});
    page.click('button[data-role="menu-licenses"]');
    const { version } = JSON.parse(readFileSync(repoPath('package.json'), 'utf8'));
    const line = page.dialog.querySelector('[data-section="tool"] p')?.textContent ?? '';
    for (const part of ['spdx3tohtml', version, 'MIT']) assert.ok(line.includes(part), part);
  });

  it('holds no link and no way to fetch anything', () => {
    const page = mountPage({});
    assert.equal(page.dialog.querySelector('a, [href], [src], form'), null);
  });
});

describe('the notices of the code that Rust puts into the kernel', () => {
  const read = (path: string): string => readFileSync(repoPath(path), 'utf8');
  const stale = 'write the notices again, as "Build the kernel" in CONTRIBUTING.md says';

  it('name each crate that the module names', () => {
    const crates = [...new Set([...readFileSync(repoPath('kernel/kernel.wasm'), 'latin1').matchAll(/\/([\w-]+)-(\d+\.\d+\.\d+)\/src\//g)].map(([, name, version]) => `${name} ${version}`))].sort();
    const noticed = RUST_NOTICES.map(({ name, version }) => `${name} ${version}`);
    assert.ok(crates.length > 0);
    assert.deepEqual(crates.filter((crate) => !noticed.includes(crate)), [], stale);
  });

  it('are of the toolchain and of the only library that the kernel uses', () => {
    const versionOf = (name: string): string | undefined => RUST_NOTICES.find((entry) => entry.name === name)?.version;
    const locked = [...read('kernel/Cargo.lock').matchAll(/^name = "(.*)"\nversion = "(.*)"$/gm)].map(([, name, version]) => [name, version]);
    assert.deepEqual(locked, [['spdx3-rs', versionOf('spdx3-rs')], ['spdx3tohtml-kernel', '0.0.0']], `a new package of kernel/Cargo.lock needs a notice; ${stale}`);
    assert.equal(/^channel = "(.*)"$/m.exec(read('kernel/rust-toolchain.toml'))?.[1], versionOf('Rust standard library'), stale);
  });
});

describe('the licenses of the code that Rust puts into the kernel', () => {
  it('are accepted: of each choice, one license is', () => {
    const isAccepted = (license: string): boolean => ACCEPTED_LICENSES.includes(license);
    for (const { name, license } of RUST_NOTICES) {
      const needed = license.split(' AND ').map((part) => part.replace(/^\(|\)$/g, '').split(/ OR |\//));
      assert.ok(needed.every((choice) => choice.some(isAccepted)), `${name}: ${license}. Ask the owner to accept it in src/notice/declared.ts`);
    }
  });
});

describe('THIRD-PARTY.md', () => {
  const committed = readFileSync(repoPath('THIRD-PARTY.md'), 'utf8');

  it('is the render of dist/notices.json and dist/command-notices.json', () => {
    const fresh = renderThirdPartyMarkdown(parseNotices(noticesJson()), parsePackageNotices(readFileSync(repoPath('dist', 'command-notices.json'), 'utf8')));
    assert.equal(committed === fresh, true, 'THIRD-PARTY.md is stale: run npm run build, then npm run generate-third-party');
  });

  it('is not hidden by REUSE.toml: no file of ours carries a license header, which its first table would override', () => {
    const { status, stdout, stderr } = spawnSync('git', ['grep', '-lE', 'SPDX-(License-Identifier|FileCopyrightText)[:]', '--', ':!LICENSES', ':!REUSE.toml', ':!fixtures/corpus', ':!test/expected/examplemaven'], { cwd: repoPath('.'), encoding: 'utf8' });
    assert.equal(stdout, '', 'declare the file in a table of its own in REUSE.toml, and remove the header');
    assert.equal(status, 1, `git grep did not search: ${stderr}`);
  });

  it('states the truth about the licenses that are accepted for development only', () => {
    const { files, dependencies } = JSON.parse(readFileSync(repoPath('package.json'), 'utf8'));
    assert.deepEqual([files, dependencies], [['dist', 'schema', 'LICENSES', 'README.md', 'LICENSE', 'THIRD-PARTY.md'], undefined]);
    const bundled = [...parseNotices(noticesJson()).packages, ...parsePackageNotices(readFileSync(repoPath('dist', 'command-notices.json'), 'utf8'))];
    const locked = (file: string): [string, { license?: string; dev?: boolean }][] => Object.entries(JSON.parse(readFileSync(repoPath(file), 'utf8')).packages);
    const smoke = locked('scripts/browser/package-lock.json').map(([path, entry]): [string, { license?: string; dev?: boolean }] => [path, { ...entry, dev: true }]);
    const installed = [...locked('package-lock.json'), ...smoke];
    for (const { license, package: name } of BUILD_ONLY_LICENSES) {
      assert.deepEqual(bundled.filter((entry) => entry.license === license || entry.name === name), [], license);
      const own = installed.filter(([path]) => path.startsWith(`node_modules/${name}`));
      assert.ok(own.some(([, entry]) => entry.license === license), `${name} does not have ${license} any more: delete its row`);
      assert.deepEqual(own.filter(([, entry]) => !entry.dev), [], license);
      const names = BUILD_ONLY_LICENSES.filter((entry) => entry.license === license).map((entry) => `node_modules/${entry.package}`);
      assert.deepEqual(installed.filter(([path, entry]) => entry.license === license && !names.some((start) => path.startsWith(start))), [], license);
    }
  });

  it('holds the full license text of every library, the color theme credits, and the data credit', () => {
    for (const [name, holder] of [...LIBRARIES, ...RUST]) {
      assert.ok(committed.includes(`### ${name} `), name);
      assert.ok(committed.includes(holder), holder);
    }
    assert.ok(committed.includes('Permission is hereby granted, free of charge'));
    assert.ok(committed.includes('| Solarized | Copyright (c) 2011 Ethan Schoonover | MIT | <https://github.com/altercation/solarized> |'));
    assert.ok(committed.includes('SPDX 3.0.1 JSON Schema'));
  });

  it('holds the notice of every package that dist/cli.js bundles', () => {
    const bundled = [...new Set([...readFileSync(repoPath('dist', 'cli.js'), 'utf8').matchAll(/^\/\/ node_modules\/((?:@[^/\n]+\/)?[^/\n]+)\//gm)].map((match) => match[1] ?? ''))];
    assert.ok(bundled.includes('js-yaml'), 'the command line tool bundles the YAML parser');
    const listed = (committed.split('## Bundled in the command line tool')[1] ?? '').split('## Color themes')[0] ?? '';
    for (const name of bundled) {
      assert.ok(listed.includes(`### ${name} `), `${name} is bundled in dist/cli.js and has no notice`);
    }
    assert.ok(listed.includes('Vitaly Puzrin'));
    assert.ok(listed.includes(GRANT));
  });
});
