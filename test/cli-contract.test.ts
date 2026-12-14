import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { THEME_NAMES, themeVariables, type ThemeName } from '../src/html/themes.ts';
import { assertGolden } from './golden.ts';
import { fixture, licenseTexts, repoPath } from './fixture.ts';

const CLI = repoPath('dist', 'cli.js');
const COMMAND_TIMEOUT_MS = 60_000;
const EXIT = { arguments: 1, input: 2, writing: 3 } as const;
const dist = (name: string): string => readFileSync(repoPath('dist', name), 'utf8');
const assets = { css: dist('app.css'), js: dist('app.js'), notices: dist('notices.json'), defaultConfig: dist('default-columns.yaml'), licenseTexts };
const SOURCE = JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [{ type: 'Person', spdxId: 'urn:p', name: 'p' }] });

const EDITS = ['on', 'off'] as const;
const VIEWS = ['both', 'table', 'graph'] as const;
const LANGS = ['en', 'ja'] as const;

interface Choice {
  edit: (typeof EDITS)[number];
  view: (typeof VIEWS)[number];
  lang: (typeof LANGS)[number];
  theme: ThemeName;
}

const CHOICES: Choice[] = VIEWS.flatMap((view) => EDITS.flatMap((edit) => LANGS.flatMap((lang) => THEME_NAMES.map((theme) => ({ edit, view, lang, theme })))));

async function page(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run([...argv, '-o', '-'], { stdin: [SOURCE], stdout, stderr, cwd: tmpdir(), stdinIsTTY: false }, assets);
  return { code, out, err };
}

function sha(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

describe('the options that change the page', () => {
  it('cover every combination of view, edit mode, language, and theme', () => {
    assert.equal(CHOICES.length, 216);
  });

  it('write, for each combination, a page that carries those four choices and no other', async () => {
    const hashes = new Set<string>();
    for (const { edit, view, lang, theme } of CHOICES) {
      const result = await page(['--edit', edit, '--view', view, '--lang', lang, '--theme', theme]);
      const label = `--edit ${edit} --view ${view} --lang ${lang} --theme ${theme}`;
      assert.equal(result.code, 0, label);
      assert.equal(result.err, '', label);
      assert.equal(/<html lang="([^"]*)">/.exec(result.out)?.[1], lang, label);
      assert.equal(/<div id="app"([^>]*)>/.exec(result.out)?.[1], `${edit === 'off' ? ' data-edit="off"' : ''}${view === 'both' ? '' : ` data-view="${view}"`}`, label);
      const style = /<style>([\s\S]*?)<\/style>/.exec(result.out)?.[1] ?? '';
      const colors = themeVariables(theme);
      const markers = [...style.matchAll(/\/\* theme: ([a-z0-9-]+) \*\//g)].map((match) => match[1]);
      assert.deepEqual(markers, theme === 'default' ? [] : [theme], label);
      if (theme !== 'default') assert.ok(style.includes(`--bg: ${colors['--bg']};`), label);
      hashes.add(sha(result.out));
    }
    assert.equal(hashes.size, CHOICES.length, 'two combinations wrote the same page');
  });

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
    cwd = mkdtempSync(join(tmpdir(), 'spdx3-contract-'));
    writeFileSync(join(cwd, 'in.json'), SOURCE);
    writeFileSync(join(cwd, 'bad.json'), 'not json');
    writeFileSync(join(cwd, 'not-spdx.json'), '{"a":1}');
    writeFileSync(join(cwd, 'bad.yaml'), 'tables: 5\n');
    writeFileSync(join(cwd, 'icon.gif'), 'GIF89a');
    writeFileSync(join(cwd, 'vex.json'), fixture('vex/vendor.openvex.json'));
    listing = readdirSync(cwd).sort();
  });

  after(() => rmSync(cwd, { recursive: true, force: true }));

  const REFUSALS: { argv: string[]; code: number }[] = [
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
    { argv: ['in.json', '-o'], code: EXIT.arguments },
    { argv: ['in.json', '--config'], code: EXIT.arguments },
    { argv: ['in.json', 'in.json'], code: EXIT.arguments },
    { argv: ['in.json', '--serve', '-o', '-'], code: EXIT.arguments },
    { argv: ['in.json', '-o', 'in.json'], code: EXIT.arguments },
    { argv: ['in.json', '-o', './in.json'], code: EXIT.arguments },
    { argv: ['missing.json'], code: EXIT.input },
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
    { argv: ['rehash', 'in.json', '-o'], code: EXIT.arguments },
    { argv: ['rehash', 'in.json', '-o', 'in.json'], code: EXIT.arguments },
    { argv: ['rehash', 'missing.json'], code: EXIT.input },
    { argv: ['rehash', 'bad.json'], code: EXIT.input },
    { argv: ['rehash', 'not-spdx.json'], code: EXIT.input },
    { argv: ['rehash', 'in.json', '-o', 'no-such-dir/out.json'], code: EXIT.writing },
  ];

  for (const { argv, code } of REFUSALS) {
    it(`exits with ${code}, writes one line to standard error, and leaves no file: ${argv.map((word) => JSON.stringify(word)).join(' ')}`, () => {
      const result = spawnSync(process.execPath, [CLI, ...argv], { cwd, encoding: 'utf8', input: '', timeout: COMMAND_TIMEOUT_MS });
      assert.equal(result.status, code, `status ${String(result.status)}, signal ${String(result.signal)}, stderr ${result.stderr}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^[^\n]+\n$/);
      assert.deepEqual(readdirSync(cwd).sort(), listing);
    });
  }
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
      const result = spawnSync(process.execPath, [CLI, ...argv], { encoding: 'utf8', input: '', timeout: COMMAND_TIMEOUT_MS });
      assert.equal(result.status, 0);
      assert.equal(result.stderr, '');
      assertGolden(result.stdout, repoPath('test', 'golden', golden), `The output of ${argv.join(' ')}`, { changed: 'The help text', command: `node dist/cli.js ${regenerate} > test/golden/${golden}` });
    });
  }
});
