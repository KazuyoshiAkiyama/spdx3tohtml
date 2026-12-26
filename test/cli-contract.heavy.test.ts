import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { THEME_NAMES, themeVariables, type ThemeName } from '../src/html/themes.ts';
import { licenseTexts, repoPath } from './fixture.ts';
import { kernel } from './support/kernel-asset.ts';

const dist = (name: string): string => readFileSync(repoPath('dist', name), 'utf8');
const assets = { css: dist('app.css'), js: dist('app.js'), graph: dist('graph.js'), validator: dist('validator.js'), notices: dist('notices.json'), defaultConfig: dist('default-columns.yaml'), licenseTexts, kernel };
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

  it('write, for each combination, a page that has those four choices and no other', async () => {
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
});
