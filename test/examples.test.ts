import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { FRONT_PAGE, frontPage, GROUPS, SAMPLES, writeSample } from '../scripts/gen-examples.mjs';
import { THEME_NAMES } from '../src/html/themes.ts';
import { repoPath } from './fixture.ts';

// The examples are committed, and GitHub Pages serves them. Each must be
// what the command writes now: `node scripts/gen-examples.mjs` after a
// build writes them all again.
describe('examples', () => {
  it('holds a sample of each document in both languages, of each theme, and of a title with an icon', () => {
    const files = SAMPLES.map((sample) => sample.file);
    assert.equal(new Set(files).size, files.length);
    for (const fixture of ['rich-sample', 'agl-base-files', 'incomplete-sample']) {
      for (const lang of ['en', 'ja']) assert.ok(files.includes(`${fixture}.${lang}.html`), `${fixture}.${lang}.html`);
    }
    for (const name of THEME_NAMES.filter((theme) => theme !== 'default')) {
      const sample = SAMPLES.find((item) => item.file === `rich-sample.theme-${name}.en.html`);
      assert.deepEqual(sample?.options.slice(-2), ['--theme', name]);
      assert.equal(sample?.group, 'themes');
    }
    const custom = SAMPLES.filter((sample) => sample.group === 'custom');
    assert.deepEqual(custom.map((sample) => sample.file), ['s-bomb-sample.en.html']);
    assert.deepEqual(custom[0]?.options.slice(2), ['--title', 'S-BOMB', '--icon', join('examples', 's-bomb-icon.png')]);
  });

  for (const sample of SAMPLES) {
    it(`matches the committed examples/${sample.file}, under 8 MB`, async () => {
      const output = join(await mkdtemp(join(tmpdir(), 'spdx3-example-')), 'out.html');
      const result = writeSample(sample, output);
      assert.equal(result.status, 0, result.stderr);
      assert.ok((await stat(output)).size < 8 * 1024 * 1024);
      const fresh = await readFile(output, 'utf8');
      const committed = await readFile(repoPath('examples', sample.file), 'utf8');
      assert.equal(fresh === committed, true, `examples/${sample.file} is stale: run node scripts/gen-examples.mjs`);
    });
  }

  it('shows the title and the icon in the customized sample', async () => {
    const html = await readFile(repoPath('examples', 's-bomb-sample.en.html'), 'utf8');
    const icon = await readFile(repoPath('examples', 's-bomb-icon.png'));
    assert.match(html, /<title>S-BOMB<\/title>/);
    assert.ok(html.includes(`<link rel="icon" href="data:image/png;base64,${icon.toString('base64')}">`));
  });

  it('links every sample from the front page, by group, with one line for each', async () => {
    const page = frontPage();
    assert.equal(await readFile(repoPath('examples', FRONT_PAGE), 'utf8') === page, true, 'examples/index.html is stale: run node scripts/gen-examples.mjs');
    assert.deepEqual(GROUPS.map((group) => group.title), ['Samples', 'Themes', 'Customization']);
    assert.deepEqual([...page.matchAll(/<h2>([^<]+)<\/h2>/g)].map((match) => match[1]), GROUPS.map((group) => group.title));
    const links = [...page.matchAll(/<li><a href="([^"]+)">[^<]+<\/a><span>([^<]+)<\/span><\/li>/g)];
    assert.deepEqual(links.map((match) => match[1]), SAMPLES.map((sample) => sample.file));
    for (const match of links) assert.ok((match[2] ?? '').length > 20, match[1]);
    // The page shows no image and loads nothing: it stays a light list of links.
    assert.equal(/<img|<script|<link/.test(page), false);
    // No HTML file of the directory is left off the page.
    const held = (await readdir(repoPath('examples'))).filter((name) => name.endsWith('.html') && name !== FRONT_PAGE).sort();
    assert.deepEqual(held, SAMPLES.map((sample) => sample.file).sort());
  });
});
