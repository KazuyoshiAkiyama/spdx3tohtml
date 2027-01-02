import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { load } from 'js-yaml';
import { changesOf, kindOf, notAllowed, shippedNames, whyHeld, withRelease } from '../scripts/dependency-update.mjs';
import { summaryOf } from '../scripts/update-summary.mjs';
import { requestOf, verdictOf, type Finding, type Plan } from '../scripts/vulnerability-triage.mjs';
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
    const two = (version: string) => `${cargo(version)}\n[[package]]\nname = "crate"\nversion = "2.0.0"\nsource = "registry"\n`;
    assert.deepEqual(changesOf('kernel/Cargo.lock', two('1.0.0'), two('1.0.1')), [{ file: 'kernel/Cargo.lock', name: 'crate', from: '1.0.0', to: '1.0.1' }]);
  });

  it('allows only the lock files and what a build derives from them', () => {
    assert.deepEqual(notAllowed(['package-lock.json', 'THIRD-PARTY.md', 'package.json', 'src/other.ts', '.github/workflows/ci.yml']), ['package.json', 'src/other.ts', '.github/workflows/ci.yml']);
    assert.deepEqual(notAllowed(['package.json', 'CHANGELOG.md', 'src/other.ts'], true), ['src/other.ts']);
  });
});

describe('the verdict of the model', () => {
  const answer = { findings: [] };
  const reply = (part: object) => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(answer) }], ...part });

  it('is read from a complete answer only', () => {
    assert.deepEqual(verdictOf(200, reply({})), answer);
    for (const [status, body] of [[400, { error: { type: 'billing_error' } }], [429, undefined], [0, undefined], [200, reply({ stop_reason: 'refusal' })], [200, reply({ stop_reason: 'max_tokens' })], [200, reply({ content: [{ type: 'text', text: '{"findings":' }] })], [200, reply({ content: [{ type: 'text', text: '{"findings":"none"}' }] })]] as const) {
      assert.ok(verdictOf(status, body).unavailable, JSON.stringify(body));
    }
  });

  it('asks the model with the advisory, the chosen updates and the uses, and says when it cuts a text', () => {
    const request = requestOf(planWith({ findings: [{ ...FINDING, description: 'x'.repeat(5000) }], updates: [FIX] }), () => ['src/a.ts:1:import left']);
    assert.ok(request.model);
    for (const part of ['CVE-1', 'src/a.ts:1:import left', '"to":"1.1.0"', '[cut, 5000 characters in all]']) assert.ok(request.messages[0]!.content.includes(part), part);
  });
});

describe('the summary of the dependency update', () => {
  const summaryText = (state: Parameters<typeof summaryOf>[0]) => summaryOf(state).text;
  const passed = { plan: { result: 'success' }, triage: { result: 'success' }, test: { result: 'success' }, publish: { result: 'success' }, watch: { result: 'success', outputs: { passed: 'true' } } };

  it('is empty when the owner has nothing to do', () => {
    assert.equal(summaryText({ plan: planWith({ updates: [PATCH] }), needs: passed }), '');
  });

  it('names a failed job, a held update and a vulnerability that is left', () => {
    const plan = planWith({ findings: [{ ...FINDING, isLeft: true }], updates: [FIX], held: [{ ...FIX, to: '2.0.0', reason: 'is a major update' }] });
    const verdict = { findings: [{ id: 'CVE-1', name: 'left', reach: 'not_reached', explanation: 'Unused.', justification: 'vulnerableCodeNotInExecutePath' }] };
    const text = summaryText({ plan, verdict, needs: passed });
    for (const part of ['is a major update', 'CVE-1', 'which nobody has approved: not affected, `vulnerableCodeNotInExecutePath`']) assert.ok(text.includes(part), part);
    assert.ok(summaryText({ needs: { plan: { result: 'failure' } } }).includes('The job `plan` failed'));
  });

  it('names a vulnerability whose update was stopped, and none that the update fixed', () => {
    const state = { plan: planWith({ findings: [FINDING], updates: [FIX] }), verdict: { unavailable: 'the API answered 401' } };
    const released = { ...passed, release: { result: 'success' } };
    assert.equal(summaryOf({ plan: state.plan, needs: released }).title, '');
    const stops: Parameters<typeof summaryOf>[0]['needs'][] = [{ test: { result: 'failure' } }, { rescan: { result: 'failure' } }, { publish: { result: 'failure' } }, { watch: { result: 'failure', outputs: { reverted: 'true' } } }];
    for (const stop of stops) assert.match(summaryText({ ...state, needs: { ...released, ...stop } }), /No update waits for the model[^]*## Vulnerabilities whose update was stopped\n\n- CVE-1/);
  });

  it('links the pull request of a held update, and names one that is old and has none', () => {
    const held = [{ ...FIX, name: '@a/b', to: '2.0.0' }, { ...FIX, file: 'scripts/browser/package-lock.json', name: 'left', to: '2.0.0' }];
    const plan = planWith({ held });
    const pulls = [{ number: 7, title: 'chore(deps): bump @a/b from 1.0.0 to 2.0.0', state: 'OPEN', versions: [] }, { number: 8, title: 'chore(deps): bump left and right in /scripts/browser', state: 'OPEN', versions: [] }];
    assert.equal(summaryOf({ plan, needs: passed, pulls }).title, '', 'a pull request needs no notice');
    assert.match(summaryText({ plan, needs: passed, pulls }), /^## Pull requests\n\n- #7: `a\/b` .*\n- #8: `left` .*\n$/);
    const elsewhere = [{ number: 9, title: 'chore(deps): bump @a/b from 1.0.0 to 2.0.0 in /scripts/browser', state: 'OPEN', versions: [] }, { number: 10, title: 'chore(deps): bump left from 1.0.0 to 2.0.0', state: 'OPEN', versions: [] }];
    assert.doesNotMatch(summaryText({ plan, needs: passed, pulls: elsewhere }), /## Pull requests/, 'a pull request of the other folder');
    assert.match(summaryText({ plan, needs: passed, pulls: pulls.slice(0, 1) }), /## Updates without a pull request yet\n\n- `left`[^#]*## Pull requests\n\n- #7/);
    const closed = (to: string) => [{ number: 11, title: 'chore(deps): bump @a/b and right', state: 'CLOSED', versions: ['Bumps [@a/b](https://example.com) and [right](https://example.com).', `Updates \`@a/b\` from 1.0.0 to ${to}`] }];
    const one = planWith({ held: held.slice(0, 1) });
    assert.equal(summaryText({ plan: one, needs: passed, pulls: closed('2.0.0') }), '', 'the owner closed it');
    assert.notEqual(summaryText({ plan: one, needs: passed, pulls: closed('1.9.0') }), '', 'the owner closed an older version');
    assert.equal(summaryText({ plan: planWith({ held: held.map((update) => ({ ...update, isNew: true })) }), needs: passed }), '', 'Dependabot still has time');
  });

  it('says whether an update that failed on main was taken back', () => {
    assert.match(summaryText({ needs: { watch: { result: 'failure', outputs: { reverted: 'true' } } } }), /took the update back/);
    assert.match(summaryText({ needs: { watch: { result: 'cancelled', outputs: {} } } }), /was not taken back/);
    assert.equal(summaryText({ needs: { watch: { result: 'skipped' } } }), '');
  });

  it('asks for a release only for a fix of a shipped package that is on main', () => {
    const plan = planWith({ updates: [FIX, PATCH, { ...FIX, name: 'tool', shipped: false }] });
    const needsRelease = (needs: Parameters<typeof summaryOf>[0]['needs']) => /## A fix needs a release\n\n- `left` 1\.0\.0 to 1\.1\.0 .*CVE-1.*\n$/.test(summaryText({ plan, needs }));
    assert.equal(needsRelease(passed), true);
    assert.equal(needsRelease({ ...passed, watch: { result: 'skipped' } }), false);
    assert.equal(needsRelease({ ...passed, release: { result: 'success' } }), false, 'the workflow released it');
    const failed = { ...passed, release: { result: 'failure' } };
    assert.equal(needsRelease(failed), true);
    assert.match(summaryText({ needs: failed }), /The job `release` failed/, 'without the plan');
  });

  it('names each kind of problem in the title, and no text of other people', () => {
    const plan = planWith({ findings: [{ ...FINDING, isLeft: true }], updates: [FIX] });
    const { title, text } = summaryOf({ plan, verdict: { unavailable: 'no credit' }, needs: { ...passed, test: { result: 'failure' } } });
    assert.equal(title, 'Action needed: Failed job: test; No draft of the model; Vulnerabilities without an update; A fix needs a release');
    assert.ok(text.startsWith(`# ${title}\n`));
  });

  it('shows the texts of other people without mentions, links or markup', () => {
    const text = summaryText({ plan: planWith({ findings: [{ ...FINDING, isLeft: true, title: '@everyone [x](https://evil.example) www.evil.example &commat;octocat GH-1 <img> `a`' }] }), needs: passed });
    for (const part of ['@everyone', '](', 'https://', 'www.', '&', 'GH-1', '<img', '`a`']) assert.ok(!text.includes(part), part);
  });
});

it('gives no workflow the right to write an issue', () => {
  for (const file of readdirSync(repoPath('.github/workflows'))) assert.doesNotMatch(readFileSync(repoPath(`.github/workflows/${file}`), 'utf8'), /issues: *write|write-all|gh issue/, file);
});

describe('the push of an update, and the watch over it', () => {
  function repository(conclusion: string, failing = 'nothing') {
    const folder = tempDir('publish-');
    folders.push(folder);
    const [remote, work, bin] = ['remote.git', 'work', 'bin'].map((name) => join(folder, name)) as [string, string, string];
    const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, POLL_SECONDS: '0', POLL_TIMES: '2', GH_LOG: join(folder, 'gh.txt'), GITHUB_OUTPUT: join(folder, 'output.txt'), CONCLUSION: conclusion, FAILING: failing };
    const git = (...args: string[]) => {
      const { status, stdout, stderr } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd: work, encoding: 'utf8' });
      assert.equal(status, 0, stderr);
      return stdout.trim();
    };
    mkdirSync(work);
    mkdirSync(bin);
    writeFileSync(env.GH_LOG, '');
    writeFileSync(env.GITHUB_OUTPUT, '');
    writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho "$@" >> "$GH_LOG"\nif [ "$1 $2" = "run list" ]; then if [ "$6" = "$(git rev-parse origin/main)" ]; then echo "$CONCLUSION"; fi; fi\ncase "$*" in *"$FAILING"*) exit 1;; esac\n');
    chmodSync(join(bin, 'gh'), 0o755);
    git('init', '--quiet', '--initial-branch=main');
    for (const file of ['scripts/dependency-update.mjs', 'scripts/publish-update.sh', 'scripts/watch-update.sh']) cpSync(repoPath(file), join(work, file));
    for (const file of ['package-lock.json', 'scripts/browser/package-lock.json', 'kernel/Cargo.lock']) {
      mkdirSync(join(work, file, '..'), { recursive: true });
      writeFileSync(join(work, file), 'old\n');
    }
    writeFileSync(join(work, 'THIRD-PARTY.md'), '### vue 1.0.0\n');
    git('add', '--all');
    git('commit', '--quiet', '--message', 'first');
    git('init', '--quiet', '--bare', remote);
    git('remote', 'add', 'origin', remote);
    git('push', '--quiet', 'origin', 'main');
    const run = (script: string, argument: string, event: string) => spawnSync('bash', [`scripts/${script}`, argument], { cwd: work, env: { ...env, GITHUB_EVENT_NAME: event }, encoding: 'utf8' });
    const publish = (event = 'schedule') => run('publish-update.sh', git('rev-parse', 'HEAD'), event);
    const watch = () => run('watch-update.sh', git('rev-parse', 'HEAD'), 'schedule');
    const onMain = (file: string) => git('show', `origin/main:${file}`);
    const messages = () => (git('fetch', '--quiet', 'origin'), git('log', '--format=%s', 'origin/main').split('\n'));
    return { work, git, publish, watch, onMain, messages, log: () => readFileSync(env.GH_LOG, 'utf8'), output: () => readFileSync(env.GITHUB_OUTPUT, 'utf8') };
  }
  const change = (work: string, file = 'package-lock.json') => writeFileSync(join(work, file), 'new\n');

  it('pushes the update, starts CI and the site, and says that CI passed', () => {
    const repo = repository('success');
    change(repo.work);
    assert.equal(repo.publish().status, 0);
    assert.equal(repo.output(), `commit=${repo.git('rev-parse', 'origin/main')}\n`);
    assert.equal(repo.watch().status, 0);
    assert.deepEqual(repo.messages(), ['chore(deps): update the locked dependencies', 'first']);
    for (const workflow of ['ci.yml', 'pages.yml']) assert.ok(repo.log().includes(`workflow run ${workflow} --ref main`));
    assert.match(repo.output(), /passed=true/);
  });

  it('takes the update back when CI fails or does not start, and not when only the site does not start', () => {
    for (const [conclusion, failing] of [['failure', undefined], ['', undefined], ['success', 'ci.yml']] as const) {
      const repo = repository(conclusion, failing);
      change(repo.work);
      repo.publish();
      assert.equal(repo.watch().status, 1);
      assert.equal(repo.messages()[0], 'Revert "chore(deps): update the locked dependencies"');
      assert.equal(repo.onMain('package-lock.json'), 'old');
      assert.match(repo.output(), /reverted=true/);
    }
    const noSite = repository('success', 'pages.yml');
    change(noSite.work);
    noSite.publish();
    assert.equal(noSite.watch().status, 0);
  });

  it('reads the CI of the newer main when a person pushed in the meantime', () => {
    const repo = repository('success');
    change(repo.work);
    repo.publish();
    const update = repo.git('rev-parse', 'HEAD');
    repo.git('commit', '--quiet', '--allow-empty', '--message', 'other');
    repo.git('push', '--quiet', 'origin', 'HEAD:main');
    repo.git('checkout', '--quiet', update);
    assert.equal(repo.watch().status, 0);
    assert.equal(repo.messages()[0], 'other');
  });

  it('says nothing of a revert when a later commit prevents it', () => {
    const repo = repository('failure');
    change(repo.work);
    repo.publish();
    const update = repo.git('rev-parse', 'HEAD');
    writeFileSync(join(repo.work, 'package-lock.json'), 'other\n');
    repo.git('commit', '--quiet', '--all', '--message', 'other');
    repo.git('push', '--quiet', 'origin', 'HEAD:main');
    repo.git('checkout', '--quiet', update);
    assert.equal(repo.watch().status, 1);
    assert.equal(repo.messages()[0], 'other');
    assert.doesNotMatch(repo.output(), /reverted/);
  });

  it('pushes nothing after a revert until a person starts the workflow', () => {
    const repo = repository('failure');
    change(repo.work);
    repo.publish();
    repo.watch();
    writeFileSync(join(repo.work, 'package-lock.json'), 'newer\n');
    assert.equal(repo.publish().status, 1);
    assert.equal(repo.messages().length, 3);
    assert.equal(repo.publish('workflow_dispatch').status, 0);
    assert.equal(repo.onMain('package-lock.json'), 'newer');
  });

  it('pushes nothing when main moved, when another file changed, or when a package is no longer listed as shipped', () => {
    const moved = repository('success');
    moved.git('commit', '--quiet', '--allow-empty', '--message', 'other');
    moved.git('push', '--quiet', 'origin', 'main');
    moved.git('reset', '--quiet', '--hard', 'HEAD~1');
    change(moved.work);
    assert.equal(moved.publish().status, 0);
    assert.equal(moved.messages()[0], 'other');
    const wrong = repository('success');
    change(wrong.work, 'README.md');
    assert.equal(wrong.publish().status, 1);
    assert.deepEqual(wrong.messages(), ['first']);
    const unlisted = repository('success');
    writeFileSync(join(unlisted.work, 'THIRD-PARTY.md'), '#### vue 1.0.1\n');
    assert.equal(unlisted.publish().status, 1);
    writeFileSync(join(unlisted.work, 'THIRD-PARTY.md'), '### vue 1.0.1\n');
    assert.equal(unlisted.publish().status, 0);
  });
});

describe('.github/workflows/dependency-update.yml', () => {
  const text = readFileSync(repoPath('.github/workflows/dependency-update.yml'), 'utf8');
  const workflow = load(text) as { on: Record<string, unknown>; permissions: object; jobs: Record<string, { permissions?: Record<string, string>; environment?: string; if?: string; steps: object[] }> };
  type Needs = Record<string, { result?: string; outputs?: Record<string, string> }>;
  // Whether GitHub runs the job. A condition without a status function also needs the success of every job before it.
  const runs = (job: string, needs: Needs, inputs: Record<string, boolean> = {}, cancelled = false): boolean => {
    const results = Object.values(needs).map(({ result = 'success' }) => result);
    const condition = (workflow.jobs[job]!.if ?? 'true').replace(/^\$\{\{|\}\}$/g, '').replace(/needs\.\*\.result/g, 'results').replace(/needs\.(\w+)\.outputs\.(\w+)/g, '(needs.$1?.outputs?.$2 ?? "")').replace(/inputs\.([\w-]+)/g, 'inputs["$1"]');
    const success = results.every((result) => result === 'success');
    const status = { always: () => true, cancelled: () => cancelled, success: () => success, failure: () => results.includes('failure') };
    return Boolean(runInNewContext(/\b(?:always|cancelled|success|failure)\(\)/.test(condition) ? condition : `success() && (${condition})`, { ...status, needs, results, inputs, contains: (list: string[], item: string) => list.includes(item) }));
  };

  it('never starts for a pull request, and gives the key to a job that cannot write', () => {
    assert.deepEqual(Object.keys(workflow.on), ['schedule', 'workflow_dispatch']);
    assert.deepEqual(workflow.permissions, { contents: 'read' });
    const withKey = Object.entries(workflow.jobs).filter(([, job]) => JSON.stringify(job).includes('secrets.')).map(([name]) => name);
    assert.deepEqual(withKey, ['triage']);
    const writers = Object.entries(workflow.jobs).filter(([, job]) => Object.values(job.permissions ?? {}).includes('write')).map(([name]) => name);
    assert.deepEqual(writers, ['publish', 'watch', 'release']);
  });

  it('pushes an update after its tests and a second scan, and never waits for the model', () => {
    const needs = Object.fromEntries(Object.entries(workflow.jobs).map(([name, job]) => [name, [(job as { needs?: string | string[] }).needs ?? []].flat()]));
    const before = (name: string): string[] => needs[name]!.flatMap((job) => [job, ...before(job)]);
    assert.deepEqual([...new Set(before('release'))].sort(), ['plan', 'publish', 'rescan', 'test', 'watch']);
    const plan = { outputs: { updates: 'true' } };
    for (const name of ['test', 'rescan', 'publish']) {
      const passed: Needs = { ...Object.fromEntries(needs[name]!.map((job) => [job, {}])), plan };
      assert.equal(runs(name, passed), true, name);
      for (const job of needs[name]!) for (const result of ['failure', 'cancelled', 'skipped']) assert.equal(runs(name, { ...passed, [job]: { ...passed[job], result } }), false, `${name} after ${job}: ${result}`);
    }
    for (const name of ['test', 'rescan']) assert.equal(runs(name, { plan: { outputs: { updates: 'false' } } }), false, `${name} without an update`);
    assert.match(JSON.stringify(workflow.jobs.rescan!.steps), /dependency-update\.mjs rescan/);
  });

  it('asks the model only for a vulnerability that stays or whose update was stopped', () => {
    const asks = ({ commit = '', reverted = '', ...plan }: Record<string, string>, test: string, publish = test) => runs('triage', { plan: { outputs: { findings: 'true', unfixed: 'false', ...plan } }, test: { result: test }, publish: { result: publish, outputs: { commit } }, watch: { result: reverted ? 'failure' : 'success', outputs: { reverted } } });
    assert.equal(asks({ commit: 'a' }, 'success'), false, 'all is fixed');
    assert.equal(asks({ findings: 'false' }, 'failure'), false);
    assert.equal(asks({ unfixed: 'true' }, 'skipped'), true);
    assert.equal(runs('triage', { plan: { outputs: { findings: 'true', unfixed: 'true' } } }, {}, true), false, 'a cancelled run');
    assert.equal(asks({}, 'failure', 'skipped'), true);
    assert.equal(asks({ commit: 'a', reverted: 'true' }, 'success'), true);
    assert.equal(asks({ commit: 'a' }, 'failure'), false, 'the fix is on main');
  });

  it('fails with the title of the summary as the name of a job', () => {
    const { name, steps } = workflow.jobs.notify as unknown as { name: string; steps: { run: string }[] };
    assert.match(name, /^\$\{\{ needs\.summary\.outputs\.title \|\| /);
    for (const result of ['success', 'failure']) assert.deepEqual(['x', ''].map((title) => runs('notify', { summary: { result, outputs: { title } } })), [true, false], result);
    assert.equal(spawnSync('bash', ['-c', steps[0]!.run], { env: { ...process.env, TITLE: 'x' } }).status, 1);
  });

  it('pushes nothing in a dry run and in a rehearsal', () => {
    const publishes = (inputs?: Record<string, boolean>) => runs('publish', { plan: {}, test: {}, rescan: {} }, inputs);
    assert.deepEqual([publishes(), publishes({ 'dry-run': false, rehearse: false }), publishes({ 'dry-run': true }), publishes({ rehearse: true })], [true, true, false, false]);
  });

  it('watches each pushed update, also when the push job fails later, and nothing else', () => {
    const watches = (result: string, commit: string) => runs('watch', { publish: { result, outputs: { commit } } }, { rehearse: true });
    assert.deepEqual([watches('success', 'a'), watches('failure', 'a'), watches('success', ''), watches('skipped', '')], [true, true, false, false]);
  });

  it('releases only a planned version whose CI passed on main', () => {
    const releases = (passed: string, release: string) => runs('release', { plan: { outputs: { release } }, publish: {}, watch: { outputs: { passed } } }, { rehearse: true });
    assert.deepEqual([releases('true', '1.2.4'), releases('', '1.2.4'), releases('true', ''), releases('', '')], [true, false, false, false]);
  });

  it('installs no package in a job that can write', () => {
    for (const name of ['publish', 'watch', 'release', 'summary']) assert.doesNotMatch(JSON.stringify(workflow.jobs[name]), /npm (?:ci|install)|npx|cargo/);
  });
});

describe('the plan of the dependency update', () => {
  type Release = { old?: string; young?: string };
  function planOf(packages: Record<string, string>, newest: Record<string, Release>, advisories: { id: string; name: string; bad: string[] }[], shipped = '', tag = 'v1.2.3', audit = 0): Plan & { release?: string; read: (path: string) => string; rescan: (versions?: Record<string, string>) => number | null } {
    const folder = tempDir('plan-');
    folders.push(folder);
    const write = (path: string, text: string) => {
      mkdirSync(join(folder, path, '..'), { recursive: true });
      writeFileSync(join(folder, path), text);
    };
    const lock = (versions: Record<string, string>) => JSON.stringify({ version: '1.2.3', packages: Object.fromEntries(Object.entries(versions).map(([name, version]) => [`node_modules/${name}`, { version }]).concat([['', { version: '1.2.3' }]])) });
    cpSync(repoPath('scripts/dependency-update.mjs'), join(folder, 'scripts/dependency-update.mjs'), { recursive: true });
    for (const [path, text] of Object.entries({ 'THIRD-PARTY.md': shipped, 'package.json': '{ "version": "1.2.3" }', 'src/model/version.ts': "export const TOOL_VERSION = '1.2.3';\n", 'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n- New.\n\n## 1.2.3 - 2026-12-14\n\n- Old.\n', 'scripts/browser/package.json': '{}', 'package-lock.json': lock(packages), 'scripts/browser/package-lock.json': lock({}), 'kernel/Cargo.lock': '', 'bin/package.json': '{"type":"commonjs"}' })) write(path, text);
    const stub = (name: string, code: string) => {
      write(`bin/${name}`, `#!${process.execPath}\nconst fs = require('fs'); const NEWEST = ${JSON.stringify(newest)}; const ADVISORIES = ${JSON.stringify(advisories)};\n${code}`);
      chmodSync(join(folder, 'bin', name), 0o755);
    };
    stub('cargo', '');
    stub('npm', `const args = process.argv.slice(2);
      if (args[0] === 'audit') process.exit(${audit});
      if (args[0] === 'view') { const { old, young } = NEWEST[args[1]]; console.log(JSON.stringify({ [young]: '9999-01-01T00:00:00.000Z', [old]: '2000-01-01T00:00:00.000Z' })); process.exit(); }
      const names = args.slice(1).filter((arg) => !arg.startsWith('-')); const lock = JSON.parse(fs.readFileSync('package-lock.json'));
      for (const [path, entry] of Object.entries(lock.packages)) { const name = path.split('/').at(-1); const { old, young } = NEWEST[name] ?? {}; const to = args.some((arg) => arg.startsWith('--before')) ? old : young ?? old; if (to && (names.length === 0 || names.includes(name))) entry.version = to; }
      fs.writeFileSync('package-lock.json', JSON.stringify(lock));`);
    stub('trivy', `const found = Object.entries(JSON.parse(fs.readFileSync('package-lock.json')).packages).flatMap(([path, { version }]) => ADVISORIES.filter(({ name, bad }) => path.endsWith('/' + name) && bad.includes(version)).map(({ id, name }) => ({ VulnerabilityID: id, PkgName: name, InstalledVersion: version, Severity: 'HIGH' })));
      console.log(JSON.stringify({ Results: [{ Target: 'package-lock.json', Vulnerabilities: found }, { Target: 'scripts/browser/package-lock.json' }, { Target: 'kernel/Cargo.lock' }] }));`);
    for (const args of [['init', '--quiet'], ['add', '--all'], ['commit', '--quiet', '--message', 'x'], ['tag', tag]]) spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgSign=false', '-c', 'tag.gpgSign=false', ...args], { cwd: folder });
    const script = (mode: string) => spawnSync(process.execPath, ['scripts/dependency-update.mjs', mode, 'plan.json'], { cwd: folder, encoding: 'utf8', env: { ...process.env, PATH: `${join(folder, 'bin')}${delimiter}${process.env.PATH}` } });
    const { status, stderr } = script('plan');
    assert.equal(status, 0, stderr);
    const read = (path: string) => readFileSync(join(folder, path), 'utf8');
    const rescan = (versions?: Record<string, string>) => {
      if (versions) write('package-lock.json', lock(versions));
      return script('rescan').status;
    };
    return { ...JSON.parse(read('plan.json')), read, rescan };
  }
  const short = (plan: Plan) => ({ updates: plan.updates.map(({ name, to, fixes }) => [name, to, fixes]), held: plan.held.map(({ name, reason }) => [name, reason]), left: plan.findings.filter((finding) => finding.isLeft).map((finding) => finding.id) });
  const both = { left: '1.0.0', right: '1.0.0' };

  it('takes an update that fixes a part of the vulnerabilities, and says which ones are left', () => {
    const plan = planOf(both, { left: { old: '1.0.1' }, right: { old: '1.0.1' } }, [{ id: 'CVE-1', name: 'left', bad: ['1.0.0'] }, { id: 'CVE-2', name: 'left', bad: ['1.0.0', '1.0.1'] }]);
    assert.deepEqual(short(plan), { updates: [['left', '1.0.1', ['CVE-1']], ['right', '1.0.1', []]], held: [], left: ['CVE-2'] });
    assert.equal(plan.rescan(), 0);
    assert.equal(plan.rescan(both), 1, 'the files do not have the fix');
  });

  it('makes the next patch version only for a fix of the npm package that leaves no vulnerability in it', () => {
    const newest = { left: { old: '1.0.1' }, right: { old: '1.0.1' } };
    const fixed = [{ id: 'CVE-1', name: 'left', bad: ['1.0.0'] }];
    const shipped = '### left 1.0.0\n### right 1.0.0\n';
    const plan = planOf(both, newest, fixed, shipped);
    assert.equal(plan.release, '1.2.4');
    assert.match(plan.read('package.json'), /"version": "1\.2\.4"/);
    assert.match(plan.read('src/model/version.ts'), /'1\.2\.4'/);
    const lock = JSON.parse(plan.read('package-lock.json'));
    assert.deepEqual([lock.version, lock.packages[''].version], ['1.2.4', '1.2.4']);
    assert.match(plan.read('CHANGELOG.md'), /^# Changelog\n\n## 1\.2\.4 - \d{4}-\d\d-\d\d\n\n- New\.\n\n### Security\n\n- `left` 1\.0\.0, .* is updated to 1\.0\.1\. This fixes CVE-1\.\n\n## 1\.2\.3 /);
    const none = [
      planOf(both, newest, fixed, '### right 1.0.0\n'),
      planOf(both, newest, [], shipped),
      planOf(both, newest, [...fixed, { id: 'CVE-2', name: 'right', bad: ['1.0.0', '1.0.1'] }], shipped),
      planOf(both, newest, fixed, shipped, 'v1.2.2'),
      planOf(both, newest, fixed, shipped, 'v1.2.3', 1),
    ];
    for (const other of none) assert.deepEqual([other.release, JSON.parse(other.read('package.json')).version], [undefined, '1.2.3']);
  });

  it('puts the fix under Security, also when that heading waits already, and names a removed copy', () => {
    const entry = (waiting: string, to?: string) => withRelease(`# Changelog\n\n## Unreleased\n\n${waiting}\n`, '1.2.4', '2026-12-31', [{ name: 'left', from: '1.0.0', to, fixes: ['CVE-1'] }]);
    assert.match(entry('### Security\n\n- Old.', '1.0.1'), /\n\n### Security\n\n- Old\.\n- `left`/);
    assert.match(entry('### Security\n\n- Old.\n\n### Fixed\n\n- Bug.', '1.0.1'), /- Bug\.\n\n### Security\n\n- `left`/);
    assert.match(entry('- New.'), /- `left` 1\.0\.0, .* is removed\. This fixes CVE-1\./);
  });

  it('holds only the update that brings a vulnerability', () => {
    const plan = planOf(both, { left: { old: '1.0.1' }, right: { old: '1.0.1' } }, [{ id: 'CVE-1', name: 'left', bad: ['1.0.0'] }, { id: 'CVE-9', name: 'right', bad: ['1.0.1'] }]);
    assert.deepEqual(short(plan), { updates: [['left', '1.0.1', ['CVE-1']]], held: [['right', 'brings CVE-9 in right 1.0.1']], left: [] });
  });

  it('holds an update that makes a clean copy as vulnerable as the other one', () => {
    const plan = short(planOf({ left: '2.0.0', 'x/node_modules/left': '2.0.1' }, { left: { old: '2.0.1' } }, [{ id: 'CVE-1', name: 'left', bad: ['2.0.1'] }]));
    assert.deepEqual(plan, { updates: [], held: [['left', 'brings CVE-1 in left 2.0.1']], left: ['CVE-1'] });
  });

  it('takes a young version only when it fixes a vulnerability', () => {
    const newest = { left: { old: '1.0.0', young: '1.0.1' } };
    assert.deepEqual(short(planOf(both, newest, [{ id: 'CVE-1', name: 'left', bad: ['1.0.0'] }])).updates, [['left', '1.0.1', ['CVE-1']]]);
    const older = short(planOf(both, { left: { old: '1.0.1', young: '1.0.2' } }, [{ id: 'CVE-1', name: 'left', bad: ['1.0.0', '1.0.1', '1.0.2'] }]));
    assert.deepEqual(older, { updates: [['left', '1.0.1', []]], held: [], left: ['CVE-1'] }, 'the older version goes on when the young one fixes nothing');
    const enough = short(planOf(both, { left: { old: '1.0.1', young: '1.0.2' } }, [{ id: 'CVE-1', name: 'left', bad: ['1.0.0'] }]));
    assert.deepEqual(enough.updates, [['left', '1.0.1', ['CVE-1']]], 'the older version already fixes it');
    const copies = short(planOf({ left: '2.0.0', 'x/node_modules/left': '1.0.0' }, newest, [{ id: 'CVE-1', name: 'left', bad: ['1.0.0'] }]));
    assert.deepEqual(copies.updates, [], 'the clean copy would take the young version too');
    const unfixed = short(planOf(both, newest, [{ id: 'CVE-1', name: 'left', bad: ['1.0.0', '1.0.1'] }]));
    assert.deepEqual(unfixed, { updates: [], held: [['left', 'is younger than 3 days']], left: ['CVE-1'] });
  });
});
