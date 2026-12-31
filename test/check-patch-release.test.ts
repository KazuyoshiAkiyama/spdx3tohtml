import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';

const folders: string[] = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

type Files = Record<string, string>;
const npmLock = (own: string, left: string) => JSON.stringify({ version: own, packages: { '': { version: own }, 'node_modules/left': { version: left } } });
const manifest = (version: string, range = '^1.0.0') => `{\n  "name": "own",\n  "version": "${version}",\n  "dependencies": { "left": "${range}" }\n}\n`;
const RELEASED = '## 1.2.3 - 2026-12-14\n\n- A thing.\n';
const LAST: Files = {
  'package.json': manifest('1.2.3'),
  'package-lock.json': npmLock('1.2.3', '1.0.0'),
  'scripts/browser/package-lock.json': npmLock('0.0.0', '1.0.0'),
  'kernel/Cargo.lock': '[[package]]\nname = "crate"\nversion = "1.0.0"\nsource = "registry"\n',
  'src/model/version.ts': "export const TOOL_VERSION = '1.2.3';\n",
  'CHANGELOG.md': `# Changelog\n\n${RELEASED}`,
  'THIRD-PARTY.md': 'left 1.0.0\n',
  'src/other.ts': 'one\n',
};
const bump = (version: string): Files => ({
  'package.json': manifest(version),
  'package-lock.json': npmLock(version, '1.0.1'),
  'src/model/version.ts': `export const TOOL_VERSION = '${version}';\n`,
  'CHANGELOG.md': `# Changelog\n\n## ${version} - 2026-12-31\n\n- A fix.\n\n${RELEASED}`,
  'THIRD-PARTY.md': 'left 1.0.1\n',
});

function gate(next: Files, base = 'v1.2.3') {
  const cwd = tempDir('gate-');
  folders.push(cwd);
  const git = (...args: string[]) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'tag.gpgSign=false', '-c', 'commit.gpgSign=false', ...args], { cwd }).status, 0);
  const commit = (files: Files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), text);
    }
    git('add', '--all');
    git('commit', '--quiet', '--message', 'x');
  };
  git('init', '--quiet');
  commit(LAST);
  git('tag', 'v1.2.3');
  commit(next);
  return spawnSync(process.execPath, [repoPath('scripts/check-patch-release.mjs'), base], { cwd, encoding: 'utf8' });
}

describe('scripts/check-patch-release.mjs', () => {
  it('lets the next patch version with an updated dependency pass', () => {
    const { status, stdout, stderr } = gate(bump('1.2.4'));
    assert.deepEqual([status, stderr], [0, '']);
    assert.match(stdout, /1\.2\.4 changes only the locked dependencies since v1\.2\.3/);
  });

  const STOPS: [label: string, next: Files, message: RegExp][] = [
    ['a minor version', bump('1.3.0'), /1\.3\.0 is not the next patch version/],
    ['a major version', bump('2.0.0'), /2\.0\.0 is not the next patch version/],
    ['a skipped patch version', bump('1.2.5'), /1\.2\.5 is not the next patch version/],
    ['the same version', { ...bump('1.2.3'), 'CHANGELOG.md': LAST['CHANGELOG.md']! }, /1\.2\.3 is not the next patch version/],
    ['a prerelease', bump('1.2.4-beta.1'), /1\.2\.4-beta\.1 is not the next patch version/],
    ['a changed source file', { ...bump('1.2.4'), 'src/other.ts': 'two\n' }, /src\/other\.ts changed since v1\.2\.3/],
    ['a new workflow', { ...bump('1.2.4'), '.github/workflows/x.yml': 'x\n' }, /\.github\/workflows\/x\.yml changed/],
    ['another range in package.json', { ...bump('1.2.4'), 'package.json': manifest('1.2.4', '^2.0.0') }, /package\.json has a change other than the version/],
    ['more code in the file of the version', { ...bump('1.2.4'), 'src/model/version.ts': "export const TOOL_VERSION = '1.2.4';\nmore();\n" }, /version\.ts has a change other than the version/],
    ['an older changelog entry that changed', { ...bump('1.2.4'), 'CHANGELOG.md': bump('1.2.4')['CHANGELOG.md']!.replace('A thing', 'Other') }, /CHANGELOG\.md has a change other/],
    ['unreleased changes in the changelog', { ...bump('1.2.4'), 'CHANGELOG.md': `# Changelog\n\n## Unreleased\n\n- New.\n\n${RELEASED}` }, /CHANGELOG\.md has a change other/],
    ['a major update of a dependency', { ...bump('1.2.4'), 'package-lock.json': npmLock('1.2.4', '2.0.0') }, /left in package-lock\.json is a major update/],
    ['no updated dependency', { ...bump('1.2.4'), 'package-lock.json': npmLock('1.2.4', '1.0.0') }, /no locked dependency changed/],
  ];
  for (const [label, next, message] of STOPS) {
    it(`stops ${label}`, () => {
      const { status, stdout, stderr } = gate(next);
      assert.deepEqual([status, stdout], [1, '']);
      assert.match(stderr, message);
    });
  }

  it('refuses a base that is not a release', () => {
    assert.equal(gate(bump('1.2.4'), 'main').status, 2);
  });
});
