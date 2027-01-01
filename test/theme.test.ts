import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { loadAssets } from '../src/assets.ts';
import { mount } from './support/mount.ts';
import { nodeColor } from '../src/app/theme.ts';
import { THEME_NAMES, themeCss, themeVariables } from '../src/html/themes.ts';
import { parseDocument } from '../src/model/document.ts';
import { FAMILY_COLOR } from '../src/model/presentation.ts';
import { repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, pageParts } from './support/page.ts';
import { runCli } from './support/cli.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { loadValidator } from './support/validation.ts';

const SOURCE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [{ type: 'software_Package', spdxId: 'urn:p', name: 'pkg' }],
});
const assets = { ...loadAssets(repoPath('dist')), css: 'body{margin:0}', js: '', graph: '', validator: '' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>';

async function call(argv: string[]): Promise<{ code: number; out: string; err: string; cwd: string }> {
  const cwd = tempDir('spdx3-theme-');
  await writeFile(join(cwd, 'in.spdx.json'), SOURCE);
  await writeFile(join(cwd, 'firmware.jsonld'), SOURCE);
  await writeFile(join(cwd, 'icon.png'), PNG);
  await writeFile(join(cwd, 'icon.SVG'), SVG);
  await writeFile(join(cwd, 'icon.gif'), 'GIF89a');
  for (const name of ['a.jpg', 'a.jpeg', 'a.ico']) await writeFile(join(cwd, name), PNG);
  return { ...await runCli(argv, assets, { cwd, stdinIsTTY: true }), cwd };
}

function distance(left: string, right: string): number {
  const channel = (color: string, at: number): number => Number.parseInt(color.slice(1 + at * 2, 3 + at * 2), 16);
  return Math.hypot(...[0, 1, 2].map((at) => channel(left, at) - channel(right, at)));
}

function luminance(color: string): number {
  const linear = [0, 1, 2].map((at) => {
    const value = Number.parseInt(color.slice(1 + at * 2, 3 + at * 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
}

function contrast(left: string, right: string): number {
  const [high, low] = [luminance(left), luminance(right)].sort((a, b) => b - a);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

function mounted(parts: { title: string; icon?: string }): HTMLElement {
  const root = freshRoot();
  mount({
    root,
    document: parseDocument(SOURCE),
    parts: pageParts(parts),
    searchDelay: 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: () => fakeGraph(),
  });
  return root;
}

describe('--theme', () => {
  it('lists the eighteen themes, with the default first', () => {
    assert.deepEqual(THEME_NAMES, ['default', 'solarized-light', 'solarized-dark', 'monokai', 'gruvbox-dark', 'gruvbox-light', 'dracula', 'nord', 'one-dark', 'catppuccin-mocha', 'tokyo-night', 'github-light', 'cobalt2', 'night-owl', 'ultramarine', 'rose-pine', 'rose-pine-dawn', 'everforest']);
  });

  it('writes a page with each theme, and with that theme alone', async () => {
    for (const name of THEME_NAMES) {
      const result = await call(['in.spdx.json', '--theme', name, '-o', '-']);
      assert.equal(result.code, 0, `${name}: ${result.err}`);
      const style = /<style>([\s\S]*?)<\/style>/.exec(result.out)?.[1] ?? '';
      assert.equal(style, `${assets.css}${themeCss(name)}`, name);
      assert.deepEqual(style.match(/\/\* theme: [a-z0-9-]+ \*\//g) ?? [], name === 'default' ? [] : [`/* theme: ${name} */`]);
      assert.equal(result.out.match(/<style>/g)?.length, 1);
    }
    assert.equal((await call(['in.spdx.json', '-o', '-'])).out, (await call(['in.spdx.json', '--theme', 'default', '-o', '-'])).out);
  });

  it('sets only variables that the stylesheet of the page declares, each to a color', async () => {
    const sheet = await readFile(repoPath('src', 'app', 'style.css'), 'utf8');
    const root = /:root \{([\s\S]*?)\n\}/.exec(sheet)?.[1] ?? '';
    const declared = new Set(root.match(/--[a-z0-9-]+(?=:)/g) ?? []);
    for (const name of THEME_NAMES) {
      const variables = themeVariables(name);
      for (const [key, value] of Object.entries(variables)) {
        assert.ok(declared.has(key), `${name}: ${key} is not a variable of the page`);
        assert.match(value, /^#[0-9a-f]{6}$/, `${name}: ${key}`);
      }
    }
  });

  it('keeps required, recommended and optional apart, and readable, in every theme', () => {
    for (const name of THEME_NAMES.filter((theme) => theme !== 'default')) {
      const v = themeVariables(name);
      const levels = [v['--level-required'] ?? '', v['--level-recommended'] ?? '', v['--level-optional'] ?? ''];
      for (const [at, level] of levels.entries()) {
        for (const other of levels.slice(at + 1)) assert.ok(distance(level, other) >= 25, `${name}: ${level} and ${other} are too near`);
        assert.ok(contrast(v['--ink'] ?? '', level) >= 4, `${name}: the text on ${level} has a contrast of ${contrast(v['--ink'] ?? '', level).toFixed(2)}`);
      }
      const impacts = [...levels, v['--diff-added'] ?? '', ...['unassessed', 'unexplained', 'mitigated', 'unreachable'].map((impact) => v[`--impact-${impact}`] ?? '')];
      for (const [at, impact] of impacts.entries()) {
        for (const other of impacts.slice(at + 1)) assert.ok(distance(impact, other) >= 9, `${name}: ${impact} and ${other} are too near`);
        assert.ok(contrast(v['--ink'] ?? '', impact) >= 4.5, `${name}: the text on ${impact} has a contrast of ${contrast(v['--ink'] ?? '', impact).toFixed(2)}`);
      }
      const warn = v['--warn-bg'] ?? '';
      const redness = (color: string): number => Number.parseInt(color.slice(1, 3), 16) - Number.parseInt(color.slice(3, 5), 16);
      assert.ok(redness(warn) >= redness(v['--panel'] ?? '') + 15, `${name}: ${warn} is not a tint of red`);
      assert.ok(contrast(v['--warn'] ?? '', warn) >= 3, `${name}: the warning text has a contrast of ${contrast(v['--warn'] ?? '', warn).toFixed(2)}`);
    }
  });

  it('tints the added and the removed lines of a diff apart, behind readable text, in every theme and in both defaults', async () => {
    const css = await readFile(repoPath('src/app/style.css'), 'utf8');
    const defaults = [...css.matchAll(/:root \{([^}]*)\}/g)].map(([, body]) => Object.fromEntries([...(body ?? '').matchAll(/(--[a-z-]+): (#[0-9a-f]{6});/g)].map(([, key, value]) => [key, value])));
    assert.equal(defaults.length, 2);
    const palettes = [...defaults.map((v, at) => [at === 0 ? 'default light' : 'default dark', v] as const), ...THEME_NAMES.filter((theme) => theme !== 'default').map((name) => [name, themeVariables(name)] as const)];
    for (const [name, v] of palettes) {
      const [added, removed, panel, ink] = [v['--diff-added'] ?? '', v['--diff-removed'] ?? '', v['--panel'] ?? '', v['--ink'] ?? ''];
      for (const tint of [added, removed]) {
        assert.ok(contrast(ink, tint) >= 4.5, `${name}: the text on ${tint} has a contrast of ${contrast(ink, tint).toFixed(2)}`);
        assert.ok(distance(tint, panel) >= 25, `${name}: ${tint} is too near the panel`);
      }
      assert.ok(distance(added, removed) >= 18, `${name}: ${added} and ${removed} are too near`);
    }
  });

  it('gives each family of node its own color, apart from the background of the graph, in every theme', () => {
    for (const name of THEME_NAMES.filter((theme) => theme !== 'default')) {
      const v = themeVariables(name);
      for (const family of Object.keys(FAMILY_COLOR)) assert.ok(v[`--node-${family}`], `${name}: no color for the ${family} family`);
      const nodes = Object.entries(v).filter(([key]) => key.startsWith('--node-')).map(([, value]) => value);
      for (const [at, node] of nodes.entries()) {
        for (const other of nodes.slice(at + 1)) assert.ok(distance(node, other) >= 30, `${name}: ${node} and ${other} are too near`);
      }
      for (const node of nodes) assert.ok(distance(node, v['--panel'] ?? '') >= 60, `${name}: ${node} is too near the background of the graph`);
      assert.ok(distance(v['--graph-selected'] ?? '', v['--panel'] ?? '') >= 60, `${name}: the selection is too near the background of the graph`);
      assert.ok(contrast(v['--graph-ink'] ?? '', v['--graph-halo'] ?? '') >= 4.5, `${name}: the label of a node`);
    }
  });

  it('has the same default family colors in the stylesheet and in the graph', async () => {
    const css = await readFile(repoPath('src', 'app', 'style.css'), 'utf8');
    const colors = [...css.matchAll(/^ +--node-([a-z]+): (#[0-9a-f]{6});$/gm)].map((match) => [match[1], match[2]]);
    assert.deepEqual(Object.fromEntries(colors), FAMILY_COLOR);
  });

  it('gives each family of node the color of the theme in the graph', () => {
    for (const [family, color] of Object.entries(FAMILY_COLOR)) {
      const view = { getComputedStyle: () => ({ getPropertyValue: (name: string) => (name === `--node-${family}` ? '#010203' : '') }) };
      assert.equal(nodeColor({ defaultView: view, documentElement: {} } as unknown as Document, color), '#010203', `add ${family} to FAMILIES of src/app/theme.ts`);
    }
  });

  it('refuses an unknown theme with the list of the themes, and writes nothing', async () => {
    const result = await call(['in.spdx.json', '--theme', 'not-a-theme']);
    assert.equal(result.code, 2);
    assert.equal(result.err, `Unknown theme: not-a-theme. Use one of: ${THEME_NAMES.join(', ')}\n`);
    assert.equal(result.out, '');
    await assert.rejects(stat(join(result.cwd, 'in.spdx.html')));
    for (const name of THEME_NAMES) assert.match((await call(['--help'])).out, new RegExp(`\\b${name}\\b`));
  });
});

describe('--icon', () => {
  it('embeds the image as the favicon of the page, as a data URI of its type', async () => {
    const png = await call(['in.spdx.json', '--icon', 'icon.png', '-o', '-']);
    assert.equal(png.code, 0, png.err);
    assert.ok(png.out.includes(`<link rel="icon" href="data:image/png;base64,${PNG.toString('base64')}">`));
    const svg = await call(['in.spdx.json', '--icon', 'icon.SVG', '-o', '-']);
    assert.ok(svg.out.includes(`<link rel="icon" href="data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}">`));
    for (const [name, type] of [['a.jpg', 'image/jpeg'], ['a.jpeg', 'image/jpeg'], ['a.ico', 'image/x-icon']] as const) assert.ok((await call(['in.spdx.json', '--icon', name, '-o', '-'])).out.includes(`<link rel="icon" href="data:${type};base64,${PNG.toString('base64')}">`), name);
    assert.match(svg.out, /Content-Security-Policy" content="[^"]*img-src data:/);
    assert.equal((await call(['in.spdx.json', '-o', '-'])).out.includes('rel="icon"'), false);
  });

  it('refuses a file of another type and a file that cannot be read', async () => {
    const gif = await call(['in.spdx.json', '--icon', 'icon.gif']);
    assert.deepEqual([gif.code, gif.err], [2, 'The icon is not a png, svg, jpg or ico file\n']);
    const missing = await call(['in.spdx.json', '--icon', 'missing.png']);
    assert.deepEqual([missing.code, missing.err], [2, 'Cannot read the icon\n']);
    await assert.rejects(stat(join(missing.cwd, 'in.spdx.html')));
  });

  it('shows the icon beside the title in the header, and no image without one', () => {
    const icon = `data:image/png;base64,${PNG.toString('base64')}`;
    const image = mounted({ title: 'spdx3tohtml', icon }).querySelector('header h1 img[data-role="app-icon"]');
    assert.equal(image?.getAttribute('src'), icon);
    assert.equal(image?.getAttribute('alt'), '');
    assert.equal(mounted({ title: 'spdx3tohtml' }).querySelector('[data-role="app-icon"]'), null);
  });
});

describe('--title', () => {
  it('is the title of the page and the title that the header shows', async () => {
    const result = await call(['in.spdx.json', '--title', 'Firmware <7>', '-o', '-']);
    assert.match(result.out, /<title>Firmware &lt;7&gt;<\/title>/);
    assert.equal(mounted({ title: 'Firmware <7>' }).querySelector('header h1')?.textContent, 'Firmware <7>');
  });

  it('is the name of the input file without its suffix when the option is missing', async () => {
    assert.match((await call(['in.spdx.json', '-o', '-'])).out, /<title>in\.spdx<\/title>/);
    assert.match((await call(['firmware.jsonld', '-o', '-'])).out, /<title>firmware<\/title>/);
  });
});
