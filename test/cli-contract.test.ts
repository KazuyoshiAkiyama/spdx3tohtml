import assert from 'node:assert/strict';
import { spawn, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { assertGolden } from './golden.ts';
import { fixture, licenseTexts, repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';

const CLI = repoPath('dist', 'cli.js');
const COMMAND_TIMEOUT_MS = 60_000;
const EXIT = { arguments: 1, input: 2, writing: 3 } as const;
const dist = (name: string): string => readFileSync(repoPath('dist', name), 'utf8');
const assets = { css: dist('app.css'), js: dist('app.js'), graph: dist('graph.js'), notices: dist('notices.json'), defaultConfig: dist('default-columns.yaml'), licenseTexts };
const SOURCE = JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [{ type: 'Person', spdxId: 'urn:p', name: 'p' }] });

interface Outcome { code: number; out: string; err: string }

async function runInProcess(argv: string[], cwd: string, stdin: string[]): Promise<Outcome> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run(argv, { stdin, stdout, stderr, cwd, stdinIsTTY: false }, assets);
  return { code, out, err };
}

const page = (argv: string[]): Promise<Outcome> => runInProcess([...argv, '-o', '-'], tmpdir(), [SOURCE]);

const cli = (argv: string[], options: { cwd?: string; input?: string; env?: NodeJS.ProcessEnv } = {}): SpawnSyncReturns<string> => spawnSync(process.execPath, [CLI, ...argv], { encoding: 'utf8', input: '', maxBuffer: 1 << 26, timeout: COMMAND_TIMEOUT_MS, ...options });

describe('the options that change the page', () => {
  it('write the same page without an option as with its default from docs/cli.md', async () => {
    const bare = await page([]);
    const spelled = await page(['--edit', 'on', '--view', 'both', '--lang', 'en', '--theme', 'default']);
    assert.equal(bare.code, 0);
    assert.equal(bare.out, spelled.out);
  });
});

describe('a command that is refused', () => {
  let cwd = '';
  let listing: string[] = [];

  before(() => {
    cwd = tempDir('spdx3-contract-');
    writeFileSync(join(cwd, 'in.json'), SOURCE);
    writeFileSync(join(cwd, 'bad.json'), 'not json');
    writeFileSync(join(cwd, 'not-spdx.json'), '{"a":1}');
    writeFileSync(join(cwd, 'bad.yaml'), 'tables: 5\n');
    writeFileSync(join(cwd, 'icon.gif'), 'GIF89a');
    writeFileSync(join(cwd, 'vex.json'), fixture('vex/vendor.openvex.json'));
    listing = readdirSync(cwd).sort();
  });

  after(() => rmSync(cwd, { recursive: true, force: true }));

  const REFUSALS: { argv: string[]; code: number; err?: string }[] = [
    { argv: ['in.json', '--edit', 'maybe'], code: EXIT.arguments },
    { argv: ['in.json', '--edit', ''], code: EXIT.arguments },
    { argv: ['in.json', '--edit', 'ON'], code: EXIT.arguments },
    { argv: ['in.json', '--license-texts', 'maybe'], code: EXIT.arguments },
    { argv: ['in.json', '--license-texts'], code: EXIT.arguments },
    { argv: ['in.json', '--view', 'tables'], code: EXIT.arguments },
    { argv: ['in.json', '--view', ''], code: EXIT.arguments },
    { argv: ['in.json', '--view', 'Table'], code: EXIT.arguments },
    { argv: ['in.json', '--lang', 'fr'], code: EXIT.arguments },
    { argv: ['in.json', '--lang', ''], code: EXIT.arguments },
    { argv: ['in.json', '--lang', 'EN'], code: EXIT.arguments },
    { argv: ['in.json', '--theme', 'nope'], code: EXIT.arguments },
    { argv: ['in.json', '--theme', ''], code: EXIT.arguments },
    { argv: ['in.json', '--theme', 'Nord'], code: EXIT.arguments },
    { argv: ['in.json', '--port', 'abc'], code: EXIT.arguments },
    { argv: ['in.json', '--port', ''], code: EXIT.arguments },
    { argv: ['in.json', '--port=-1'], code: EXIT.arguments },
    { argv: ['in.json', '--port', '65536'], code: EXIT.arguments },
    { argv: ['in.json', '--port', '1.5'], code: EXIT.arguments },
    { argv: ['in.json', '--serve', '--port', '99999'], code: EXIT.arguments },
    { argv: ['in.json', '--icon', 'icon.gif'], code: EXIT.arguments },
    { argv: ['in.json', '--icon', ''], code: EXIT.arguments },
    { argv: ['in.json', '--nope'], code: EXIT.arguments },
    { argv: ['in.json', '-x'], code: EXIT.arguments },
    { argv: ['in.json', '--theme'], code: EXIT.arguments },
    { argv: ['in.json', '-o'], code: EXIT.arguments, err: '-o needs a value\n' },
    { argv: ['in.json', '--title', '-x'], code: EXIT.arguments, err: '--title needs a value. To give a value that starts with -, write --title=-x\n' },
    { argv: ['in.json', '-o', '--title', 'x'], code: EXIT.arguments, err: '-o needs a value\n' },
    { argv: ['in.json', '-o', '--'], code: EXIT.arguments, err: '-o needs a value\n' },
    { argv: ['in.json', '--config'], code: EXIT.arguments },
    { argv: ['in.json', 'in.json'], code: EXIT.arguments },
    { argv: ['in.json', '--serve', '-o', '-'], code: EXIT.arguments },
    { argv: ['in.json', '-o', 'in.json'], code: EXIT.arguments },
    { argv: ['in.json', '-o', './in.json'], code: EXIT.arguments },
    { argv: ['missing.json'], code: EXIT.input, err: 'Cannot read the input\n' },
    { argv: ['bad.json'], code: EXIT.input },
    { argv: ['not-spdx.json'], code: EXIT.input },
    { argv: ['in.json', '--config', 'missing.yaml'], code: EXIT.input },
    { argv: ['in.json', '--config', 'bad.yaml'], code: EXIT.input },
    { argv: ['in.json', '--icon', 'missing.png'], code: EXIT.input },
    { argv: ['in.json', '--vex'], code: EXIT.arguments },
    { argv: ['in.json', '--vex', 'missing.json'], code: EXIT.input },
    { argv: ['in.json', '--vex', ''], code: EXIT.input },
    { argv: ['in.json', '--vex', 'bad.json'], code: EXIT.input },
    { argv: ['in.json', '--vex', 'not-spdx.json'], code: EXIT.input },
    { argv: ['in.json', '--vex', 'vex.json', '--vex', 'bad.json'], code: EXIT.input },
    { argv: ['in.json', '--vex', 'vex.json', '--view', 'graph'], code: EXIT.input },
    { argv: ['in.json', '--diff'], code: EXIT.arguments },
    { argv: ['in.json', '--diff', 'missing.json'], code: EXIT.input },
    { argv: ['in.json', '--diff', ''], code: EXIT.input },
    { argv: ['in.json', '--diff', 'bad.json'], code: EXIT.input },
    { argv: ['in.json', '--diff', 'not-spdx.json'], code: EXIT.input },
    { argv: ['in.json', '--diff', 'in.json', '--view', 'graph'], code: EXIT.input },
    { argv: ['in.json', '--diff', 'icon.gif', '-o', 'icon.gif'], code: EXIT.input },
    { argv: ['in.json', '-o', 'no-such-dir/out.html'], code: EXIT.writing },
    { argv: ['rehash', 'in.json', '--diff', 'in.json'], code: EXIT.arguments },
    { argv: ['rehash', 'in.json', '--nope'], code: EXIT.arguments },
    { argv: ['rehash', 'in.json', '--edit', 'on'], code: EXIT.arguments },
    { argv: ['rehash', 'in.json', '--license-texts', 'on'], code: EXIT.arguments },
    { argv: ['rehash', 'in.json', '--vex', 'vex.json'], code: EXIT.arguments },
    { argv: ['rehash', 'in.json', 'in.json'], code: EXIT.arguments },
    { argv: ['rehash', 'in.json', '-o'], code: EXIT.arguments, err: '-o needs a value\n' },
    { argv: ['rehash', 'in.json', '-o', '-h'], code: EXIT.arguments, err: '-o needs a value\n' },
    { argv: ['rehash', 'in.json', '-o', 'in.json'], code: EXIT.arguments },
    { argv: ['rehash', 'missing.json'], code: EXIT.input },
    { argv: ['rehash', 'bad.json'], code: EXIT.input },
    { argv: ['rehash', 'not-spdx.json'], code: EXIT.input },
    { argv: ['rehash', 'in.json', '-o', 'no-such-dir/out.json'], code: EXIT.writing },
  ];

  for (const { argv, code, err } of REFUSALS) {
    it(`exits with ${code}, writes one line to standard error, and leaves no file: ${argv.map((word) => JSON.stringify(word)).join(' ')}`, async (t) => {
      t.after(() => { for (const name of readdirSync(cwd)) if (!listing.includes(name)) rmSync(join(cwd, name), { recursive: true, force: true }); });
      const result = await runInProcess(argv, cwd, []);
      assert.equal(result.code, code, `stderr ${result.err}`);
      assert.equal(result.out, '');
      assert.match(result.err, /^[^\n]+\n$/);
      if (err !== undefined) assert.equal(result.err, err);
      assert.deepEqual(readdirSync(cwd).sort(), listing);
    });
  }
});

describe('-o -', () => {
  it('writes the page of -o <file> to standard output, and nothing when the input fails after the page began', (t) => {
    const cwd = tempDir('spdx3-stdout-');
    const temporary = tempDir('spdx3-stdout-tmp-');
    t.after(() => { rmSync(cwd, { recursive: true, force: true }); rmSync(temporary, { recursive: true, force: true }); });
    const env = { ...process.env, TMPDIR: temporary };
    writeFileSync(join(cwd, 'in.json'), SOURCE);
    assert.equal(cli(['in.json', '-o', 'in.html'], { cwd, env }).status, 0);
    const piped = cli(['in.json', '-o', '-'], { cwd, env });
    assert.deepEqual([piped.status, piped.stderr, piped.stdout === readFileSync(join(cwd, 'in.html'), 'utf8')], [0, '', true]);
    const broken = cli(['-o', '-'], { cwd, env, input: `${SOURCE.slice(0, -1)},"x":}` });
    assert.deepEqual([broken.status, broken.stdout, broken.stderr], [EXIT.input, '', 'The input is not JSON\n']);
    assert.deepEqual([readdirSync(cwd).sort(), readdirSync(temporary)], [['in.html', 'in.json'], []]);
  });

  it('rehash still reports on standard error when the reader of standard output closes it early', async (t) => {
    const cwd = tempDir('spdx3-early-close-');
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const graph = Array.from({ length: 40_000 }, (_, at) => ({ type: 'Tool', spdxId: `urn:t${at}`, name: `t${at}` }));
    writeFileSync(join(cwd, 'big.json'), `{"n":12345678901234567890,"@graph":${JSON.stringify(graph)}}`);
    const child = spawn(process.execPath, [CLI, 'rehash', 'big.json'], { cwd, env: { ...process.env, TMPDIR: cwd }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.once('data', () => child.stdout.destroy());
    let err = '';
    child.stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
    const [code] = await once(child, 'close') as [number];
    assert.deepEqual([code, err], [0, 'Warning: 1 number in the input cannot be carried exactly, and the output holds a different value\nRecomputed 0 package verification codes, 0 changed, 0 skipped\n']);
  });
});

describe('--help', () => {
  const CASES = [
    { argv: ['--help'], golden: 'help.txt', regenerate: '--help' },
    { argv: ['-h'], golden: 'help.txt', regenerate: '--help' },
    { argv: ['rehash', '--help'], golden: 'rehash-help.txt', regenerate: 'rehash --help' },
    { argv: ['rehash', '-h'], golden: 'rehash-help.txt', regenerate: 'rehash --help' },
  ];

  for (const { argv, golden, regenerate } of CASES) {
    it(`prints the text of ${golden} for ${argv.join(' ')}`, () => {
      const result = cli(argv);
      assert.equal(result.status, 0);
      assert.equal(result.stderr, '');
      assertGolden(result.stdout, repoPath('test', 'golden', golden), `The output of ${argv.join(' ')}`, { changed: 'The help text', command: `node dist/cli.js ${regenerate} > test/golden/${golden}` });
    });
  }
});
