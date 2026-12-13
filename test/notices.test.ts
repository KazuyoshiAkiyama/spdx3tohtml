import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { collectNotices, legalComments, NoticeError, type Declared, type FileSource } from '../src/notice/collect.ts';
import { parseNotices } from '../src/notice/notices.ts';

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
