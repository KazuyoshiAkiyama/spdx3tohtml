import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { repoPath } from './fixture.ts';
import { documentWriter, gzipBase64Pack, type JsonObject, type Pack } from '../src/parts/index.ts';
import { gzipBase64PackLevel9 } from '../src/parts/node.ts';
import { smokeSteps } from '../scripts/ci-smoke.mjs';
import type { MeasureLimit } from '../scripts/check-measure-limits.mjs';
import { tempDir } from './support/temp.ts';

const folders: string[] = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function folderWith(files: Record<string, string>): string {
  const folder = tempDir('release-');
  folders.push(folder);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

function script(name: string, cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, [repoPath(`scripts/${name}`), ...args], { cwd, encoding: 'utf8' });
}

describe('scripts/check-release.mjs', () => {
  const CHANGELOG = '# Changelog\n\nIntro.\n\n## 1.2.3 - 2026-12-14\n\n### Added\n\n- A thing.\n\n## 1.2.2 - 2026-12-01\n\n- Older.\n';
  const release = ({ version = '1.2.3', lock = version, constant = version, changelog = CHANGELOG }: { version?: string; lock?: string; constant?: string; changelog?: string } = {}): string => folderWith({
    'package.json': JSON.stringify({ version }),
    'package-lock.json': JSON.stringify({ version: lock, packages: { '': { version: lock } } }),
    'src/model/version.ts': `export const TOOL_VERSION = '${constant}';\n`,
    'CHANGELOG.md': changelog,
  });

  it('prints the changelog entry of the version, and nothing of the entry before it', () => {
    const { status, stdout } = script('check-release.mjs', release(), 'v1.2.3');
    assert.deepEqual([status, stdout], [0, '### Added\n\n- A thing.\n']);
  });

  const FAILURES: [label: string, given: Parameters<typeof release>[0], tag: string[], message: RegExp][] = [
    ['another tag', {}, ['v1.2.4'], /the tag is v1\.2\.4, and package\.json has the version 1\.2\.3/],
    ['a tag without the v', {}, ['1.2.3'], /the tag is 1\.2\.3/],
    ['another version in package.json', { version: '1.2.4' }, ['v1.2.3'], /the first entry of CHANGELOG\.md is 1\.2\.3/],
    ['another version in package-lock.json', { lock: '1.2.2' }, ['v1.2.3'], /package-lock\.json has the version 1\.2\.2/],
    ['another version in the constant of the page and the command', { constant: '1.2.2' }, ['v1.2.3'], /TOOL_VERSION in src\/model\/version\.ts is 1\.2\.2/],
    ['another version in the changelog', { changelog: '## 1.2.2 - 2026-12-01\n\n- Older.\n' }, ['v1.2.3'], /the first entry of CHANGELOG\.md is 1\.2\.2/],
    ['an entry that is still named Unreleased', { changelog: '## Unreleased\n\n- A thing.\n' }, ['v1.2.3'], /it must be "1\.2\.3 - <yyyy-mm-dd>"/],
    ['an empty entry', { changelog: '## 1.2.3 - 2026-12-14\n\n## 1.2.2 - 2026-12-01\n\n- Older.\n' }, ['v1.2.3'], /the first entry of CHANGELOG\.md is empty/],
    ['no tag', {}, [], /Usage/],
  ];
  for (const [label, given, tag, message] of FAILURES) {
    it(`fails on ${label}, and prints no release notes`, () => {
      const { status, stdout, stderr } = script('check-release.mjs', release(given), ...tag);
      assert.deepEqual([status, stdout], [1, '']);
      assert.match(stderr, message);
    });
  }
});

describe('scripts/check-licenses.mjs', () => {
  const project = (added: object = {}, notices = readFileSync(repoPath('THIRD-PARTY.md'), 'utf8')): string => {
    const lock = JSON.parse(readFileSync(repoPath('package-lock.json'), 'utf8'));
    Object.assign(lock.packages, added);
    return folderWith({
      'THIRD-PARTY.md': notices,
      'package-lock.json': JSON.stringify(lock),
      'scripts/browser/package-lock.json': readFileSync(repoPath('scripts/browser/package-lock.json'), 'utf8'),
    });
  };

  it('accepts the dependencies of this project', () => {
    assert.equal(script('check-licenses.mjs', project()).status, 0);
  });

  for (const license of ['GPL-3.0-only', '(MIT OR GPL-3.0-only)', undefined]) {
    it(`fails on a dependency with ${license ?? 'no license'}, and names only that one`, () => {
      const { status, stderr } = script('check-licenses.mjs', project({ 'node_modules/vue/node_modules/@scope/new': { version: '1.0.0', license } }));
      assert.equal(status, 1);
      assert.deepEqual(stderr.match(/^\S*package-lock\.json: .+$/gm), [`package-lock.json: @scope/new 1.0.0: ${license ?? 'no license'}`]);
    });
  }

  it('accepts MPL-2.0 for lightningcss, its platform packages, and axe-core, and for no other package', () => {
    const held = (name: string) => script('check-licenses.mjs', project({ [`node_modules/${name}`]: { version: '1.0.0', license: 'MPL-2.0' } })).status;
    assert.deepEqual(['lightningcss-new-platform', 'axe-core', 'other', 'lightningcssx'].map(held), [0, 0, 1, 1]);
  });

  it('fails when THIRD-PARTY.md lists no license', () => {
    assert.equal(script('check-licenses.mjs', project({}, '# Third-party notices\n')).status, 1);
  });
});

describe('scripts/draft-changelog.mjs', () => {
  it('sorts the commits since the last tag, marks a break, and keeps a subject of another form', () => {
    const folder = folderWith({});
    const git = (...args: string[]): void => {
      const { status, stderr } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: folder, encoding: 'utf8' });
      assert.equal(status, 0, stderr);
    };
    const commit = (subject: string): void => git('commit', '-q', '--allow-empty', '-m', subject);
    git('init', '-q');
    commit('feat: before the tag');
    git('tag', 'v1.0.0');
    for (const subject of ['fix: a defect', 'feat(table): a column', 'feat!: an option is gone', 'docs: a page', 'Tidy up']) commit(subject);
    const { status, stdout, stderr } = script('draft-changelog.mjs', folder);
    assert.equal(status, 0, stderr);
    assert.equal(
      stdout.replace(/ \([0-9a-f]{7,}\)$/gm, ''),
      '## <version> - <yyyy-mm-dd>\n\n### Breaking changes\n\n- an option is gone\n\n### Added\n\n- a column\n\n### Fixed\n\n- a defect\n\n### Not sorted\n\n- Tidy up\n',
    );
    assert.match(stderr, /leaves out: 1 docs/);
  });
});

describe('scripts/check-measure-limits.mjs', () => {
  const limits: MeasureLimit[] = JSON.parse(readFileSync(repoPath('scripts/measure-limits.json'), 'utf8'));
  const [first] = limits;
  const check = (median: (limit: MeasureLimit) => number | undefined) => {
    const rows = limits.flatMap((c) => (median(c) === undefined ? [] : [`${c.document}\t${c.metric}\t${median(c)}`]));
    const folder = folderWith({ 'measurements.tsv': ['document\tmetric\tmedian', ...rows, ''].join('\n') });
    return script('check-measure-limits.mjs', folder, join(folder, 'measurements.tsv'));
  };

  it('passes a median at its limit, and fails a median above it and a limit without a measurement', () => {
    assert.equal(check((c) => c.limit).status, 0);
    const over = check((c) => (c === first ? c.limit + 1 : c.limit));
    assert.equal(over.status, 1);
    assert.match(over.stderr, new RegExp(`over the limit of ${first?.limit} `));
    const unmeasured = check((c) => (c === first ? undefined : c.limit));
    assert.equal(unmeasured.status, 1);
    assert.match(unmeasured.stderr, /not measured/);
  });
});

describe('scripts/compare-pages.mjs', () => {
  const page = (style: string, program: string, body: string): string =>
    `<head><style>${style}</style></head><body>${body}<script id="app-script">${program}</script><script id="data">{}</script></body>`;
  const compare = (a: string, b: string) => {
    const folder = folderWith({ 'a.html': a, 'b.html': b });
    return script('compare-pages.mjs', folder, 'a.html', 'b.html');
  };

  it('ignores the program and the style, and prints the first other difference', () => {
    assert.equal(compare(page('a{}', 'one()', 'x'), page('b{color:red}', 'two();three()', 'x')).status, 0);
    const { status, stdout } = compare(page('a{}', 'one()', 'x'), page('a{}', 'one()', 'y'));
    assert.equal(status, 1);
    assert.match(stdout, /^the pages differ at offset \d+ .*\n {2}a: .*x<script/);
  });

  it('ignores the text of the graph code and of the validator, and reports a page that lost one', () => {
    for (const id of ['graph-script', 'validator-script']) {
      const holding = (code: string): string => page('', '', `<script type="text/plain" id="${id}">${code}</script>`);
      assert.equal(compare(holding('one()'), holding('two()')).status, 0, id);
      assert.equal(compare(holding('one()'), holding('')).status, 1, id);
    }
  });

  it('compares the documents as the elements of their parts, whichever compressor wrote them', async () => {
    const holding = async (elements: JsonObject[], pack: Pack): Promise<string> => {
      let scripts = '';
      const writer = documentWriter({ doc: 'main', rootId: 'spdx-root', groupOf: () => 'all', pack, put: (text) => { scripts += text; } });
      for (const element of elements) await writer.add(element);
      await writer.end({ '@graph': elements });
      return scripts;
    };
    const one = { name: 'a</script>\u2028&' };
    const two = { name: 'b' };
    assert.equal(compare(page('', '', await holding([one, two], gzipBase64Pack)), page('', '', await holding([one, two], gzipBase64PackLevel9))).status, 0);
    const differ = compare(page('', '', await holding([one, two], gzipBase64Pack)), page('', '', await holding([two, one], gzipBase64Pack)));
    assert.equal(differ.status, 1);
    assert.match(differ.stdout, /differ/);
  });
});

describe('scripts/gen-repeated-document.mjs', () => {
  it('writes copies with new ids and one shared CreationInfo, its agent and its tool, and copy 0 is the input', () => {
    const input = repoPath('fixtures/rich-sample.spdx.json');
    const source = JSON.parse(readFileSync(input, 'utf8'));
    const generate = (copies: string) => JSON.parse(spawnSync(process.execPath, [repoPath('scripts/gen-repeated-document.mjs'), input, copies], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout);
    assert.deepEqual(generate('1'), source);
    const graph: { type: string; spdxId?: string; '@id'?: string; createdBy?: string[]; createdUsing?: string[] }[] = generate('3')['@graph'];
    const infos = graph.filter((obj) => obj.type === 'CreationInfo');
    const shared = new Set(infos.flatMap((info) => [info['@id'], ...(info.createdBy ?? []), ...(info.createdUsing ?? [])]));
    const ids = graph.map((obj) => obj.spdxId ?? obj['@id']);
    assert.equal(infos.length, source['@graph'].filter((obj: { type: string }) => obj.type === 'CreationInfo').length);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(graph.length, 3 * source['@graph'].length - 2 * ids.filter((id) => shared.has(id)).length);
    assert.ok(ids.some((id) => id?.endsWith('-copy2')));
  });
});

describe('scripts/ci-smoke.mjs', () => {
  it('runs every browser smoke of CI, the move to a validation issue included', () => {
    const workflow = readFileSync(repoPath('.github/workflows/ci.yml'), 'utf8');
    const runs = smokeSteps(workflow).map((step) => step.run).join('\n');
    const inCi = workflow.match(/node scripts\/browser-smoke\.mjs [^\n]*/g) ?? [];
    assert.ok(inCi.some((line) => line.endsWith(' jump')));
    for (const line of inCi) assert.ok(runs.includes(line), line);
    assert.ok(!runs.includes('npm ci'));
  });
});
