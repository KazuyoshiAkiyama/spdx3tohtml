import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { parseDocument } from '../src/model/document.ts';
import { mount, type PageParts } from '../src/app/mount.ts';
import { collectNotices, legalComments, NoticeError, type Declared, type FileSource } from '../src/notice/collect.ts';
import { readFileSync } from 'node:fs';
import { parseNotices, parsePackageNotices, renderThirdPartyMarkdown, type Notices } from '../src/notice/notices.ts';
import { BUILD_ONLY_LICENSES } from '../src/notice/declared.ts';
import { THEME_NAMES } from '../src/html/themes.ts';
import { noticesJson, repoPath } from './fixture.ts';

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

const NONE: Declared = { inlined: [], generated: [], notBundled: {} };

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
  it('lists each bundled package once, sorted by name, with the text of its license file', () => {
    const files = { ...library('zeta'), ...library('@scope/alpha', { licenseFile: 'LICENSE.txt' }) };
    const notices = collect(files, [idOf('zeta'), idOf('zeta', 'more.js'), idOf('@scope/alpha'), `${ROOT}/src/app/main.ts`, '\0virtual']);
    assert.deepEqual(notices.packages.map((entry) => [entry.name, entry.version, entry.license, entry.basis.kind]), [
      ['@scope/alpha', '1.2.3', 'MIT', 'bundled'],
      ['zeta', '1.2.3', 'MIT', 'bundled'],
    ]);
    assert.match(notices.packages[0]?.text ?? '', /Copyright \(c\) @scope\/alpha authors/);
    assert.match(notices.product.text, /the tool author/);
    assert.equal(notices.product.version, '9.9.9');
  });

  it('finds the package behind the last node_modules and ignores a query', () => {
    const files = library('inner');
    const nested = `${ROOT}/node_modules/outer/node_modules/inner`;
    const moved: Files = Object.fromEntries(Object.entries(files).map(([path, text]) => [path.replace(`${ROOT}/node_modules/inner`, nested), text]));
    const notices = collect(moved, [`${nested}/index.js?v=1`]);
    assert.deepEqual(notices.packages.map((entry) => entry.name), ['inner']);
  });

  it('keeps legal comments and LEGAL.txt files of the loaded modules, once each', () => {
    const files: Files = {
      ...library('lib'),
      [idOf('lib')]: '/*! keep one */\nvar a = 1; /** @license keep two */\n/* drop */\n',
      [idOf('lib', 'b.js')]: '/*! keep one */\nvar b = 2;',
      [`${idOf('lib', 'b.js')}.LEGAL.txt`]: 'legal file text',
    };
    const notices = collect(files, [idOf('lib'), idOf('lib', 'b.js')]);
    assert.deepEqual([...(notices.packages[0]?.preserved ?? [])].sort(), ['/*! keep one */', '/** @license keep two */', 'legal file text']);
  });

  it('adds an inlined package and a generated one from node_modules, with the basis', () => {
    const files = { ...library('host', { dependencies: { guest: '1.0.0' } }), ...library('guest'), ...library('maker'), [`${ROOT}/src/gen.js`]: 'x' };
    const declared: Declared = { inlined: [{ name: 'guest', host: 'host' }], generated: [{ name: 'maker', file: 'src/gen.js' }], notBundled: {} };
    const notices = collect(files, [idOf('host'), `${ROOT}/src/gen.js`], declared);
    assert.deepEqual(notices.packages.map((entry) => [entry.name, entry.basis]), [
      ['guest', { kind: 'inlined', host: 'host' }],
      ['host', { kind: 'bundled' }],
      ['maker', { kind: 'generated', file: 'src/gen.js' }],
    ]);
  });

  it('accepts a dependency that is declared as not bundled', () => {
    const files = library('host', { dependencies: { optional: '1.0.0' } });
    const notices = collect(files, [idOf('host')], { ...NONE, notBundled: { host: ['optional'] } });
    assert.deepEqual(notices.packages.map((entry) => entry.name), ['host']);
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

  it('is the same for the same input in any order of ids', () => {
    const files = { ...library('a'), ...library('b') };
    const forward = JSON.stringify(collect(files, [idOf('a'), idOf('b')]));
    const backward = JSON.stringify(collect(files, [idOf('b'), idOf('a')]));
    assert.equal(forward, backward);
  });
});

describe('legalComments', () => {
  it('keeps /*! comments and comments with @license or @preserve', () => {
    assert.deepEqual(legalComments('/*! a */ /* b */ /* @preserve c */ /** @license d */'), ['/*! a */', '/* @preserve c */', '/** @license d */']);
  });
});

describe('parseNotices', () => {
  it('rejects text that is not the shape of the notices', () => {
    assert.throws(() => parseNotices('nope'), /not JSON/);
    assert.throws(() => parseNotices('{}'), /product is not an object/);
    assert.throws(() => parseNotices(JSON.stringify({ product: { name: 'a', version: '1', license: 'MIT', text: 't' }, packages: [{ name: 'p' }], themes: [], data: [] })), /packages\[0\]\.version is not a string/);
  });

  it('reads what collectNotices wrote', () => {
    const notices = collect(library('lib'), [idOf('lib')]);
    assert.deepEqual(parseNotices(JSON.stringify(notices)), JSON.parse(JSON.stringify(notices)));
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
    it(`carry the MIT notice of every bundled library in ${label}`, () => {
      const notices = noticesOfPage(args);
      for (const [name, holder] of LIBRARIES) {
        const found = notices.packages.find((entry) => entry.name === name);
        assert.ok(found, `${name} has no notice`);
        assert.ok(found.text.includes(holder), `${name} names ${holder}`);
        assert.ok(found.text.includes(GRANT), `${name} carries the MIT grant`);
      }
      assert.ok(notices.product.text.includes('Kazuyoshi Akiyama'));
      assert.ok(notices.product.text.includes(GRANT));
      const sigma = notices.packages.find((entry) => entry.name === 'sigma');
      assert.ok(sigma?.preserved.some((line) => line.includes('regenerator-runtime') && line.includes('Copyright (c) 2014-present, Facebook, Inc.')));
      assert.ok(notices.themes.some((theme) => theme.notice.includes('Ethan Schoonover')));
      assert.ok(notices.data.some((credit) => credit.name.includes('SPDX 3.0.1 JSON Schema')));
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

const PAGES: [label: string, parts: Partial<PageParts>][] = [
  ['the default page', {}],
  ['a page of --edit off', { edit: false }],
  ['a page of --view table', { view: 'table' }],
  ['a page of --view graph', { view: 'graph' }],
];

function mountPage(parts: Partial<PageParts>) {
  const document = globalThis.document;
  const view = document.defaultView as Window & typeof globalThis;
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  mount({
    root,
    document: parseDocument(SOURCE),
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson(), ...parts },
    searchDelay: 0,
    attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, setConnect() {}, destroy() {} }),
  });
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const dialog = find<HTMLDialogElement>('dialog[data-role="license-dialog"]');
  dialog.showModal = () => dialog.setAttribute('open', '');
  dialog.close = () => dialog.removeAttribute('open');
  Object.defineProperty(dialog, 'open', { get: () => dialog.hasAttribute('open') });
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
      for (const [name] of LIBRARIES) assert.ok(shown.includes(name), name);
      assert.ok(shown.includes('Permission is hereby granted, free of charge'));
      assert.ok(shown.includes('THE SOFTWARE IS PROVIDED "AS IS"'));
      assert.ok(shown.includes('Ethan Schoonover'));
      assert.equal(page.dialog.querySelector('h2')?.textContent, 'Licenses and notices');
      page.click('button[data-lang="ja"]');
      assert.equal(page.dialog.querySelector('h2')?.textContent, 'ライセンスと著作権表示');
      assert.equal(page.find('button[data-role="menu-licenses"]').textContent, 'ライセンス');
      page.click('button[data-role="license-close"]');
      assert.equal(page.dialog.hasAttribute('open'), false);
    });
  }

  it('names the version and the license of the tool', () => {
    const page = mountPage({});
    page.click('button[data-role="menu-licenses"]');
    const { version } = JSON.parse(readFileSync(repoPath('package.json'), 'utf8'));
    assert.ok(page.dialog.textContent?.includes(`spdx3tohtml ${version}. License: MIT.`));
  });

  it('holds no link and no way to fetch anything', () => {
    const page = mountPage({});
    assert.equal(page.dialog.querySelector('a, [href], [src], form'), null);
  });
});

describe('THIRD-PARTY.md', () => {
  const committed = readFileSync(repoPath('THIRD-PARTY.md'), 'utf8');

  it('is the render of dist/notices.json and dist/command-notices.json', () => {
    const fresh = renderThirdPartyMarkdown(parseNotices(noticesJson()), parsePackageNotices(readFileSync(repoPath('dist', 'command-notices.json'), 'utf8')));
    assert.equal(committed === fresh, true, 'THIRD-PARTY.md is stale: run npm run build, then npm run generate-third-party');
  });

  it('states the truth about the licenses that are accepted for development only', () => {
    const { files, dependencies } = JSON.parse(readFileSync(repoPath('package.json'), 'utf8'));
    assert.deepEqual([files, dependencies], [['dist', 'schema', 'README.md', 'LICENSE', 'THIRD-PARTY.md'], undefined]);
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
    for (const [name, holder] of LIBRARIES) {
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
