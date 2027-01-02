import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { load } from 'js-yaml';
import { withRelease } from '../scripts/dependency-update.mjs';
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
// main has gone on since the release.
const WAITING = '### Added\n\n- New.';
const UNRELEASED: Files = { 'src/other.ts': 'two\n', 'CHANGELOG.md': `# Changelog\n\n## Unreleased\n\n${WAITING}\n\n${RELEASED}` };
const UPDATE = { name: 'left', from: '1.0.0', to: '1.0.1', fixes: ['CVE-1'] };
const bump = (version: string): Files => ({
  'package.json': manifest(version),
  'package-lock.json': npmLock(version, '1.0.1'),
  'src/model/version.ts': `export const TOOL_VERSION = '${version}';\n`,
  'CHANGELOG.md': withRelease(UNRELEASED['CHANGELOG.md']!, version, '2026-12-31', [UPDATE]),
  'THIRD-PARTY.md': 'left 1.0.1\n',
});

function repository(next: Files, waiting = UNRELEASED) {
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
  commit(waiting);
  commit(next);
  return { cwd, git };
}
const gate = (next: Files, waiting?: Files) => spawnSync(process.execPath, [repoPath('scripts/check-patch-release.mjs')], { cwd: repository(next, waiting).cwd, encoding: 'utf8' });

describe('scripts/check-patch-release.mjs', () => {
  it('lets the next patch version with an updated dependency pass, also when main has unreleased changes', () => {
    const { status, stdout, stderr } = gate(bump('1.2.4'));
    assert.deepEqual([status, stderr], [0, '']);
    assert.match(stdout, /1\.2\.4 follows 1\.2\.3/);
  });

  const STOPS: [label: string, next: Files, message: RegExp][] = [
    ['a minor version', bump('1.3.0'), /1\.3\.0 is not the next patch version/],
    ['a major version', bump('2.0.0'), /2\.0\.0 is not the next patch version/],
    ['a skipped patch version', bump('1.2.5'), /1\.2\.5 is not the next patch version/],
    ['the same version', { ...bump('1.2.3'), 'CHANGELOG.md': LAST['CHANGELOG.md']! }, /1\.2\.3 is not the next patch version/],
    ['a prerelease', bump('1.2.4-beta.1'), /1\.2\.4-beta\.1 is not the next patch version/],
    ['a changed source file', { ...bump('1.2.4'), 'src/other.ts': 'three\n' }, /src\/other\.ts changed/],
    ['a new workflow', { ...bump('1.2.4'), '.github/workflows/x.yml': 'x\n' }, /\.github\/workflows\/x\.yml changed/],
    ['another range in package.json', { ...bump('1.2.4'), 'package.json': manifest('1.2.4', '^2.0.0') }, /package\.json has a change other than the version/],
    ['more code in the file of the version', { ...bump('1.2.4'), 'src/model/version.ts': "export const TOOL_VERSION = '1.2.4';\nmore();\n" }, /version\.ts has a change other than the version/],
    ['an older changelog entry that changed', { ...bump('1.2.4'), 'CHANGELOG.md': bump('1.2.4')['CHANGELOG.md']!.replace('A thing', 'Other') }, /CHANGELOG\.md has a change other/],
    ['an entry that is still named Unreleased', { ...bump('1.2.4'), 'CHANGELOG.md': UNRELEASED['CHANGELOG.md']! }, /CHANGELOG\.md has a change other/],
    ['an entry without the waiting changes', { ...bump('1.2.4'), 'CHANGELOG.md': withRelease(LAST['CHANGELOG.md']!, '1.2.4', '2026-12-31', [UPDATE]) }, /CHANGELOG\.md has a change other/],
    ['more text in the entry', { ...bump('1.2.4'), 'CHANGELOG.md': bump('1.2.4')['CHANGELOG.md']!.replace('- `left`', 'Free text.\n\n- `left`') }, /CHANGELOG\.md has a change other/],
    ['a major update of a dependency', { ...bump('1.2.4'), 'package-lock.json': npmLock('1.2.4', '2.0.0') }, /left in package-lock\.json goes from 1\.0\.0 to 2\.0\.0/],
    ['a new dependency', { ...bump('1.2.4'), 'kernel/Cargo.lock': `${LAST['kernel/Cargo.lock']}\n[[package]]\nname = "more"\nversion = "1.0.0"\nsource = "registry"\n` }, /more in kernel\/Cargo\.lock goes from nothing to 1\.0\.0/],
    ['a package from another server', { ...bump('1.2.4'), 'package-lock.json': npmLock('1.2.4', '1.0.1').replace('"1.0.1"', '"1.0.1","resolved":"https://evil.example/left.tgz"') }, /gets a package from https:\/\/evil\.example/],
    ['no updated dependency', { ...bump('1.2.4'), 'package-lock.json': npmLock('1.2.4', '1.0.0') }, /no locked dependency changed/],
  ];
  for (const [label, next, message] of STOPS) {
    it(`stops ${label}`, () => {
      const { status, stdout, stderr } = gate(next);
      assert.deepEqual([status, stdout], [1, '']);
      assert.match(stderr, message);
    });
  }

  it('stops when main already has another version than the last release', () => {
    assert.match(gate(bump('1.3.1'), { ...UNRELEASED, 'package.json': manifest('1.3.0') }).stderr, /had the version 1\.3\.0 before the update, and the last release is 1\.2\.3/);
  });
});

it('scripts/check-patch-release.mjs stops a merge, whose second parent nobody compares', () => {
  const { cwd, git } = repository(bump('1.2.4'));
  const gitText = (...args: string[]) => spawnSync('git', args, { cwd, encoding: 'utf8' }).stdout.trim();
  const other = gitText('rev-parse', 'HEAD~2');
  const merge = gitText('-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD^', '-p', other, '-m', 'x');
  git('reset', '--quiet', '--hard', merge);
  const { status, stderr } = spawnSync(process.execPath, [repoPath('scripts/check-patch-release.mjs')], { cwd, encoding: 'utf8' });
  assert.deepEqual([status, stderr.match(/^- .*/gm)], [1, ['- the commit is a merge']]);
});

describe('scripts/tag-release.sh', () => {
  function tagRelease(next: Files, version: string, tagged?: string, conclusion = 'success') {
    const { cwd, git } = repository(next);
    if (tagged) git('tag', `v${version}`, tagged);
    const [remote, bin, log] = ['remote.git', 'bin', 'gh.txt'].map((name) => join(cwd, name)) as [string, string, string];
    for (const file of ['dependency-update.mjs', 'check-release.mjs', 'check-patch-release.mjs', 'tag-release.sh']) cpSync(repoPath(`scripts/${file}`), join(cwd, 'scripts', file));
    mkdirSync(bin);
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\nif [ "$1" = run ]; then echo '${conclusion}'; else echo "$@" >> '${log}'; fi\n`);
    chmodSync(join(bin, 'gh'), 0o755);
    git('init', '--quiet', '--bare', remote);
    git('remote', 'add', 'origin', remote);
    const { status } = spawnSync('bash', ['scripts/tag-release.sh', version], { cwd, encoding: 'utf8', env: { ...process.env, POLL_SECONDS: '0', POLL_TIMES: '2', PATH: `${bin}${delimiter}${process.env.PATH}` } });
    const tags = spawnSync('git', ['ls-remote', '--tags', 'origin'], { cwd, encoding: 'utf8' }).stdout.trim().split('/').at(-1);
    return { status, tags, log: existsSync(log) ? readFileSync(log, 'utf8') : '' };
  }

  it('tags the commit and starts the workflow Release on the tag', () => {
    assert.deepEqual(tagRelease(bump('1.2.4'), '1.2.4'), { status: 0, tags: 'v1.2.4', log: 'workflow run release.yml --ref v1.2.4\n' });
  });

  it('starts the workflow again when an earlier run only made the tag, and never moves a tag', () => {
    assert.deepEqual(tagRelease(bump('1.2.4'), '1.2.4', 'HEAD'), { status: 0, tags: 'v1.2.4', log: 'workflow run release.yml --ref v1.2.4\n' });
    const { status, log } = tagRelease(bump('1.2.4'), '1.2.4', 'HEAD~2');
    assert.deepEqual([status === 0, log], [false, '']);
  });

  it('fails when the workflow Release fails or does not end', () => {
    for (const conclusion of ['failure', 'cancelled', '']) assert.equal(tagRelease(bump('1.2.4'), '1.2.4', undefined, conclusion).status, 1);
  });

  it('makes no tag when the gate stops the release, or for another version', () => {
    for (const [next, version] of [[{ ...bump('1.2.4'), 'src/other.ts': 'three\n' }, '1.2.4'], [bump('1.3.0'), '1.3.0'], [bump('1.2.4'), '1.2.5']] as const) {
      assert.deepEqual(tagRelease(next, version), { status: 1, tags: '', log: '' });
    }
  });
});

describe('.github/workflows/release.yml', () => {
  const steps = (load(readFileSync(repoPath('.github/workflows/release.yml'), 'utf8')) as { jobs: { decide: { steps: { id?: string; run?: string }[] } } }).jobs.decide.steps;
  const mode = steps.find(({ id }) => id === 'mode')!.run!;

  function publishes(event: string, actor: string, ref: string, next = bump('1.2.4'), main = 'HEAD') {
    const { cwd, git } = repository(next);
    git('update-ref', 'refs/remotes/origin/main', main);
    for (const file of ['dependency-update.mjs', 'check-patch-release.mjs']) cpSync(repoPath(`scripts/${file}`), join(cwd, 'scripts', file));
    const output = join(cwd, 'output.txt');
    writeFileSync(output, '');
    spawnSync('bash', ['-e', '-c', mode], { cwd, env: { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_ACTOR: actor, GITHUB_REF: ref, GITHUB_REF_NAME: ref.split('/').at(-1), GITHUB_OUTPUT: output } });
    return /^publish=true$/m.test(readFileSync(output, 'utf8'));
  }

  it('decides in a job that installs no package', () => {
    assert.doesNotMatch(JSON.stringify(steps), /npm|npx|cargo/);
  });

  it('publishes a tag that a person pushes, and a tag of the update workflow only through the gate', () => {
    const [bot, tag] = ['github-actions[bot]', 'refs/tags/v1.2.4'];
    assert.equal(publishes('push', 'owner', tag), true);
    assert.equal(publishes('workflow_dispatch', bot, tag), true);
    assert.equal(publishes('workflow_dispatch', bot, tag, { ...bump('1.2.4'), 'src/other.ts': 'three\n' }), false, 'the gate stops it');
    assert.equal(publishes('workflow_dispatch', 'owner', tag), false, 'a dry run');
    assert.equal(publishes('workflow_dispatch', bot, 'refs/heads/main'), false, 'no tag');
    assert.equal(publishes('push', 'owner', 'refs/tags/v1.2.4-beta.1'), false, 'a prerelease');
    for (const [event, actor] of [['push', 'owner'], ['workflow_dispatch', bot]] as const) assert.equal(publishes(event, actor, tag, undefined, 'HEAD^'), false, 'a commit that is not on main');
  });
});
