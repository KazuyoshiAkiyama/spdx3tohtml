import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { load } from 'js-yaml';
import { issueText } from '../scripts/dependency-issue.mjs';
import { changesOf, kindOf, notAllowed, shippedNames, whyHeld } from '../scripts/dependency-update.mjs';
import { mayProceed, requestOf, verdictOf, type Finding, type Plan } from '../scripts/vulnerability-triage.mjs';
import { repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';

const folders: string[] = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

const FINDING: Finding = { file: 'package-lock.json', id: 'CVE-1', name: 'left', version: '1.0.0', fixed: '1.1.0', severity: 'HIGH', title: 'Bad', description: 'Text', shipped: true, isLeft: false };
const FIX = { file: 'package-lock.json', name: 'left', from: '1.0.0', to: '1.1.0', shipped: true, fixes: ['CVE-1'] };
const PATCH = { file: 'package-lock.json', name: 'right', from: '1.0.0', to: '1.0.1', shipped: false, fixes: [] };
const planWith = (part: Partial<Plan>): Plan => ({ findings: [], updates: [], held: [], ...part });

describe('the rules of the dependency update', () => {
  it('names the kind of an update, with the second number below 1.0.0 as a major one', () => {
    const cases = { patch: ['1.2.3', '1.2.4'], minor: ['1.2.3', '1.3.0'], major: ['1.2.3', '2.0.0'], older: ['1.2.3', '1.2.2'] };
    for (const [kind, [from, to]] of Object.entries(cases)) assert.equal(kindOf(from!, to!), kind);
    assert.equal(kindOf('0.2.3', '0.3.0'), 'major');
    assert.equal(kindOf('0.2.3', '0.2.4'), 'patch');
    assert.equal(kindOf('1.2.3', '1.2.4-beta.1'), 'major');
  });

  it('lets a patch pass, a minor update of a build tool, and one of a shipped package only when it fixes a vulnerability', () => {
    const minor = { from: '1.0.0', to: '1.1.0' };
    assert.equal(whyHeld({ from: '1.0.0', to: '1.0.1', shipped: true, fixes: [] }), undefined);
    assert.equal(whyHeld({ ...minor, shipped: false, fixes: [] }), undefined);
    assert.equal(whyHeld({ ...minor, shipped: true, fixes: ['CVE-1'] }), undefined);
    assert.match(whyHeld({ ...minor, shipped: true, fixes: [] })!, /minor/);
    assert.match(whyHeld({ from: '1.0.0', to: '2.0.0', shipped: false, fixes: ['CVE-1'] })!, /major/);
    assert.match(whyHeld({ from: '1.0.1', to: '1.0.0', shipped: false, fixes: [] })!, /older/);
    assert.match(whyHeld({ to: '1.0.0', shipped: false, fixes: [] })!, /adds/);
  });

  it('knows the shipped packages from THIRD-PARTY.md, those of the command and of the kernel included', () => {
    const names = shippedNames(readFileSync(repoPath('THIRD-PARTY.md'), 'utf8'));
    for (const name of ['vue', '@vue/reactivity', 'js-yaml', 'spdx3-rs']) assert.ok(names.has(name), name);
    assert.ok(!names.has('vite'));
  });

  it('reads the changes of both kinds of lock file, a nested package included', () => {
    const npm = (nested: string) => JSON.stringify({ packages: { '': { version: '9.9.9' }, 'node_modules/a': { version: '1.0.0' }, 'node_modules/a/node_modules/@b/c': { version: nested } } });
    assert.deepEqual(changesOf('package-lock.json', npm('1.0.0'), npm('1.0.1')), [{ file: 'package-lock.json', name: '@b/c', from: '1.0.0', to: '1.0.1' }]);
    const cargo = (version: string) => `[[package]]\nname = "own"\nversion = "${version}"\n\n[[package]]\nname = "crate"\nversion = "${version}"\nsource = "registry"\n`;
    assert.deepEqual(changesOf('kernel/Cargo.lock', cargo('0.1.0'), cargo('0.1.1')), [{ file: 'kernel/Cargo.lock', name: 'crate', from: '0.1.0', to: '0.1.1' }]);
  });

  it('allows only the lock files and what a build derives from them', () => {
    assert.deepEqual(notAllowed(['package-lock.json', 'THIRD-PARTY.md', 'package.json', 'src/other.ts', '.github/workflows/ci.yml']), ['package.json', 'src/other.ts', '.github/workflows/ci.yml']);
  });
});

describe('the verdict of the model', () => {
  const answer = { proceed: true, reason: 'fine', findings: [] };
  const reply = (part: object) => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(answer) }], ...part });

  it('is read from a complete answer only', () => {
    assert.deepEqual(verdictOf(200, reply({})), answer);
    for (const [status, body] of [[400, { error: { type: 'billing_error' } }], [429, undefined], [0, undefined], [200, reply({ stop_reason: 'refusal' })], [200, reply({ stop_reason: 'max_tokens' })], [200, reply({ content: [{ type: 'text', text: '{"proceed":' }] })], [200, reply({ content: [{ type: 'text', text: '{"proceed":"yes"}' }] })]] as const) {
      assert.ok(verdictOf(status, body).unavailable, JSON.stringify(body));
    }
  });

  it('stops the update, and without one only the updates that fix no vulnerability go on', () => {
    const fixing = planWith({ findings: [FINDING], updates: [FIX, PATCH] });
    assert.equal(mayProceed(fixing, answer), true);
    assert.equal(mayProceed(fixing, { ...answer, proceed: false }), false);
    assert.equal(mayProceed(fixing, { unavailable: 'no credit' }), false);
    assert.equal(mayProceed(planWith({ findings: [FINDING], updates: [PATCH] }), { unavailable: 'no credit' }), true);
  });

  it('asks Haiku with the advisory, the chosen updates and the uses, and says when it cuts a text', () => {
    const request = requestOf(planWith({ findings: [{ ...FINDING, description: 'x'.repeat(5000) }], updates: [FIX] }), () => ['src/a.ts:1:import left']);
    assert.equal(request.model, 'claude-haiku-5-5');
    for (const part of ['CVE-1', 'src/a.ts:1:import left', '"to":"1.1.0"', '[cut, 5000 characters in all]']) assert.ok(request.messages[0]!.content.includes(part), part);
  });
});

describe('the issue of the dependency update', () => {
  const passed = { plan: { result: 'success' }, triage: { result: 'success' }, test: { result: 'success' }, publish: { result: 'success', outputs: { published: 'true' } } };

  it('is empty when the owner has nothing to do', () => {
    assert.equal(issueText({ plan: planWith({ updates: [PATCH] }), needs: passed }), '');
  });

  it('names a failed job, a stop, a held update, a needed release and a vulnerability that is left', () => {
    const plan = planWith({ findings: [{ ...FINDING, isLeft: true }], updates: [FIX], held: [{ ...FIX, to: '2.0.0', reason: 'is a major update' }] });
    const verdict = { proceed: false, reason: 'It breaks', findings: [{ id: 'CVE-1', name: 'left', reach: 'not_reached', explanation: 'Unused.', justification: 'vulnerableCodeNotInExecutePath' }] };
    const text = issueText({ plan, verdict, needs: passed });
    for (const part of ['It breaks', 'is a major update', 'A release is needed', 'CVE-1', 'which nobody has approved: not affected, `vulnerableCodeNotInExecutePath`']) assert.ok(text.includes(part), part);
    assert.ok(issueText({ needs: { plan: { result: 'failure' } } }).includes('The job `plan` failed'));
    assert.ok(!issueText({ plan, needs: { ...passed, publish: { result: 'success' } } }).includes('A release is needed'), 'main moved, so nothing was pushed');
  });

  it('shows the texts of other people without mentions, links or markup', () => {
    const text = issueText({ plan: planWith({ findings: [{ ...FINDING, isLeft: true, title: '@everyone [x](https://evil.example) <img> `a`' }] }), needs: passed });
    for (const part of ['@everyone', '](', 'https://', '<img', '`a`']) assert.ok(!text.includes(part), part);
  });
});

describe('scripts/publish-update.sh', () => {
  function repository(conclusion: string) {
    const folder = tempDir('publish-');
    folders.push(folder);
    const [remote, work, bin] = ['remote.git', 'work', 'bin'].map((name) => join(folder, name)) as [string, string, string];
    const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, POLL_SECONDS: '0', POLL_TIMES: '2', GH_LOG: join(folder, 'gh.txt'), GITHUB_OUTPUT: join(folder, 'output.txt'), CONCLUSION: conclusion };
    const git = (...args: string[]) => {
      const { status, stdout, stderr } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd: work, encoding: 'utf8' });
      assert.equal(status, 0, stderr);
      return stdout.trim();
    };
    mkdirSync(work);
    mkdirSync(bin);
    writeFileSync(env.GH_LOG, '');
    writeFileSync(env.GITHUB_OUTPUT, '');
    writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho "$@" >> "$GH_LOG"\nif [ "$1 $2" = "run list" ]; then echo "$CONCLUSION"; fi\n');
    chmodSync(join(bin, 'gh'), 0o755);
    git('init', '--quiet', '--initial-branch=main');
    for (const file of ['scripts/dependency-update.mjs', 'scripts/publish-update.sh']) cpSync(repoPath(file), join(work, file));
    for (const file of ['package-lock.json', 'scripts/browser/package-lock.json', 'kernel/Cargo.lock']) {
      mkdirSync(join(work, file, '..'), { recursive: true });
      writeFileSync(join(work, file), 'old\n');
    }
    git('add', '--all');
    git('commit', '--quiet', '--message', 'first');
    git('init', '--quiet', '--bare', remote);
    git('remote', 'add', 'origin', remote);
    git('push', '--quiet', 'origin', 'main');
    const base = git('rev-parse', 'HEAD');
    const publish = (from = base) => spawnSync('bash', ['scripts/publish-update.sh', from], { cwd: work, env, encoding: 'utf8' });
    const onMain = (file: string) => git('show', `origin/main:${file}`);
    const messages = () => (git('fetch', '--quiet', 'origin'), git('log', '--format=%s', 'origin/main').split('\n'));
    return { work, git, base, publish, onMain, messages, log: () => readFileSync(env.GH_LOG, 'utf8'), output: () => readFileSync(env.GITHUB_OUTPUT, 'utf8') };
  }
  const change = (work: string, file = 'package-lock.json') => writeFileSync(join(work, file), 'new\n');

  it('pushes the update, starts CI and the site, and reports it when CI passes', () => {
    const repo = repository('success');
    change(repo.work);
    assert.equal(repo.publish().status, 0);
    assert.deepEqual(repo.messages(), ['chore(deps): update the locked dependencies', 'first']);
    for (const workflow of ['ci.yml', 'pages.yml']) assert.ok(repo.log().includes(`workflow run ${workflow} --ref main`));
    assert.equal(repo.output(), 'published=true\n');
  });

  it('takes the update back with a revert commit when CI fails, and does not push the same update again', () => {
    const repo = repository('failure');
    change(repo.work);
    assert.equal(repo.publish().status, 1);
    assert.equal(repo.messages()[0], 'Revert "chore(deps): update the locked dependencies"');
    assert.equal(repo.onMain('package-lock.json'), 'old');
    assert.equal(repo.output(), '');
    change(repo.work);
    const again = repo.publish(repo.git('rev-parse', 'origin/main'));
    assert.equal(again.status, 1);
    assert.match(again.stdout, /not pushed again/);
    assert.equal(repo.messages().length, 3);
  });

  it('pushes nothing when main moved, or when another file changed', () => {
    const moved = repository('success');
    moved.git('commit', '--quiet', '--allow-empty', '--message', 'other');
    moved.git('push', '--quiet', 'origin', 'main');
    change(moved.work);
    assert.equal(moved.publish().status, 0);
    assert.equal(moved.messages()[0], 'other');
    const wrong = repository('success');
    change(wrong.work, 'README.md');
    assert.equal(wrong.publish().status, 1);
    assert.deepEqual(wrong.messages(), ['first']);
  });
});

describe('.github/workflows/dependency-update.yml', () => {
  const text = readFileSync(repoPath('.github/workflows/dependency-update.yml'), 'utf8');
  const workflow = load(text) as { on: Record<string, unknown>; permissions: object; jobs: Record<string, { permissions?: Record<string, string>; environment?: string; steps: object[] }> };

  it('never starts for a pull request, and gives the key to a job that cannot write', () => {
    assert.deepEqual(Object.keys(workflow.on), ['schedule', 'workflow_dispatch']);
    assert.deepEqual(workflow.permissions, { contents: 'read' });
    const withKey = Object.entries(workflow.jobs).filter(([, job]) => JSON.stringify(job).includes('secrets.')).map(([name]) => name);
    assert.deepEqual(withKey, ['triage']);
    const writers = Object.entries(workflow.jobs).filter(([, job]) => Object.values(job.permissions ?? {}).includes('write')).map(([name]) => name);
    assert.deepEqual(writers, ['publish', 'notify']);
  });

  it('installs no package in a job that can write', () => {
    for (const name of ['publish', 'notify']) assert.doesNotMatch(JSON.stringify(workflow.jobs[name]), /npm (?:ci|install)|npx|cargo/);
  });
});
