import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { ANDROID, CHECKED, CHECKSUMS, checksumLine, frontPage, GROUPS, LICENCE_REVIEW, ORIGINALS, originalsList, OWN_SBOM, SAMPLES, writeSample } from '../scripts/gen-examples.mjs';
import { olderEdition } from '../scripts/gen-yocto-like-sample-old.mjs';
import { THEME_NAMES } from '../src/html/themes.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { NO_VEX } from '../src/model/vex.ts';
import { fixture, repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';
import { diffDocuments } from './today/diff.ts';

describe('examples', () => {
  it('holds a sample of each document in both languages, of each theme, and of a title with an icon', () => {
    const files = SAMPLES.map((sample) => sample.file);
    assert.equal(new Set(files).size, files.length);
    for (const fixture of ['yocto-like-sample', 'incomplete-sample', 'yocto-like-large-sample']) {
      for (const lang of ['en', 'ja']) assert.ok(files.includes(`${fixture}.${lang}.html`), `${fixture}.${lang}.html`);
    }
    for (const name of THEME_NAMES.filter((theme) => theme !== 'default')) {
      const sample = SAMPLES.find((item) => item.file === `yocto-like-sample.theme-${name}.en.html`);
      assert.deepEqual(sample?.options.slice(-2), ['--theme', name]);
      assert.equal(sample?.group, 'themes');
    }
    const custom = SAMPLES.filter((sample) => sample.group === 'custom');
    assert.deepEqual(custom.map((sample) => sample.file), ['s-bomb-sample.en.html', 'yocto-like-sample.licence-review.en.html']);
    assert.deepEqual(custom[0]?.options.slice(2), ['--title', 'S-BOMB', '--icon', join('examples', 's-bomb-icon.png')]);
    assert.deepEqual(custom[1]?.options.slice(2), ['--config', join('examples', LICENCE_REVIEW)]);
  });

  it('holds a comparison of the Yocto-like sample with an older edition, in both languages', () => {
    const diff = SAMPLES.filter((sample) => sample.group === 'diff');
    assert.deepEqual(diff.map((sample) => sample.file), ['diff-sample.en.html', 'diff-sample.ja.html']);
    assert.deepEqual(diff.map((sample) => sample.options), [['--lang', 'en'], ['--lang', 'ja']]);
    assert.ok(diff.every((sample) => sample.fixture === 'yocto-like-sample' && sample.older));
  });

  it('differs from the older edition of the Yocto-like sample by three components and their recipes and sources, and by the contains of the firmware', () => {
    const text = fixture('yocto-like-sample.spdx.json');
    const now = parseDocument(text);
    const old = parseDocument(JSON.stringify(olderEdition(JSON.parse(text))));
    const { before, after } = diffDocuments(old, now, NO_VEX);
    const packages = (doc: typeof now, side: typeof after) => [...side.elements]
      .flatMap(([at, change]) => (graphOf(doc)[at]?.['type'] === 'software_Package' && change.kind !== 'same' ? [`${graphOf(doc)[at]?.['name']}: ${change.kind}`] : []))
      .sort();
    assert.deepEqual(packages(now, after), [
      'Aurora Edge Gateway Firmware: changed',
      'aurora-gateway-image: changed',
      'aurora-telemetry-0.8.6.tar.gz: added',
      'aurora-telemetry: added',
      'aurora-telemetry: added',
      'libaurora-mqtt-1.11.0.tar.gz: changed',
      'libaurora-mqtt: changed',
      'libaurora-tls-1.6.0.tar.gz: changed',
      'libaurora-tls-dbg: changed',
      'libaurora-tls-dev: changed',
      'libaurora-tls: changed',
      'libaurora-tls: changed',
    ]);
    assert.deepEqual(packages(old, before), ['libaurora-xml: removed']);
    const details = (name: string) => [...after.elements].flatMap(([at, change]) => (graphOf(now)[at]?.['name'] === name && change.kind === 'changed' ? change.details.map((detail) => JSON.stringify(detail)) : [])).join('\n');
    assert.match(details('libaurora-tls'), /software_packageVersion/);
    assert.match(details('libaurora-mqtt'), /MPL-2\.0/);
    assert.match(details('Aurora Edge Gateway Firmware'), /contains/);
  });

  it('holds the configuration file of the licence review page and links it from the front page', async () => {
    assert.ok((await readFile(repoPath('examples', LICENCE_REVIEW), 'utf8')).startsWith('# Columns for a licence review'));
    assert.ok(frontPage().includes(`<a href="${LICENCE_REVIEW}">${LICENCE_REVIEW}</a>`));
  });

  it('writes the page of the large sample from its own generator, under 8 MB', async (t) => {
    const dir = tempDir('spdx3-example-');
    t.after(() => rm(dir, { recursive: true, force: true }));
    const output = join(dir, 'out.html');
    const sample = SAMPLES.find((item) => item.file === 'yocto-like-large-sample.en.html');
    assert.ok(sample);
    assert.equal(writeSample(sample, output).status, 0);
    const page = await readFile(output);
    assert.ok(page.length < 8 * 1024 * 1024);
    assert.match(page.toString(), /<title>[^<]*yocto-like-large-sample/);
  });

  it(`writes ${CHECKED.file} with the committed checksum, under 8 MB`, async (t) => {
    const dir = tempDir('spdx3-example-');
    t.after(() => rm(dir, { recursive: true, force: true }));
    const output = join(dir, 'out.html');
    const result = writeSample(CHECKED, output);
    assert.equal(result.status, 0, result.stderr);
    const page = await readFile(output);
    assert.ok(page.length < 8 * 1024 * 1024);
    assert.equal(await readFile(CHECKSUMS, 'utf8'), `${checksumLine(CHECKED.file, page)}\n`, `the checksum of ${CHECKED.file} is stale: run node scripts/gen-examples.mjs`);
  });

  it('links every sample from the front page, by group, with one line for each', () => {
    const page = frontPage();
    assert.deepEqual(GROUPS.map((group) => group.title), ['Samples', 'Themes', 'Customization', 'Comparison', 'Adapter']);
    assert.deepEqual([...page.matchAll(/<h2>([^<]+)<\/h2>/g)].map((match) => match[1]), [...GROUPS, ORIGINALS, ANDROID, OWN_SBOM].map((group) => group.title));
    const links = [...page.matchAll(/<li><a href="([^"]+)">[^<]+<\/a><span>([^<]+)<\/span><\/li>/g)];
    assert.deepEqual(links.map((match) => match[1]), [...SAMPLES.filter((sample) => sample.group), ...ORIGINALS.pages, ...ANDROID.pages, ...OWN_SBOM.pages, OWN_SBOM].map((sample) => sample.file));
    for (const match of links) assert.ok((match[2] ?? '').length > 20, match[1]);
    assert.deepEqual([...page.matchAll(/<(?:img|script|link)\b[^>]*?(?:(?:src|href)="([^"]*)"|>)/g)].map((match) => match[1]), ['logo.svg', 'logo.svg']);
  });

  it('lets the page of the original documents reach each publisher, and says the license of each document', () => {
    const pages = SAMPLES.filter((sample) => sample.file.startsWith('originals.'));
    assert.deepEqual(pages.map((page) => page.file), ['originals.en.html', 'originals.ja.html']);
    for (const { id, url, license } of ORIGINALS.documents) {
      for (const page of pages) assert.ok(page.options.includes(new URL(url).origin), id);
      const text = ORIGINALS.pages.find((page) => page.file.split('#')[0] === `originals.en.html?sample=${id}`)?.text ?? '';
      assert.match(text, /Published at (github\.com\/[\w.-]+\/[\w.-]+|dl\.k8s\.io)\. /, id);
      assert.match(text, license === 'NOASSERTION' ? /states no license/ : new RegExp(`License of the data: ${license}`), id);
    }
  });

  it('loads the original document that the address names, and lists the names for an address without one', async () => {
    const [first, second] = ORIGINALS.documents;
    assert.ok(first && second);
    const source = await readFile(repoPath('examples', 'originals.js'), 'utf8');
    const load = async (search: string) => {
      const page: { spdx3tohtmlAdapter?: { load(given: object): Promise<unknown> } } = {};
      const fetched = async (url: string) => ({ ok: true, url, json: async () => JSON.parse(originalsList()), text: async () => `the text of ${url}` });
      runInNewContext(source, Object.assign(page, { fetch: fetched, location: { search }, URL, URLSearchParams }));
      return { ...await page.spdx3tohtmlAdapter!.load({}) as object };
    };
    assert.deepEqual(await load(`?sample=${second.id}`), { text: `the text of ${second.url}`, title: second.title });
    for (const search of ['', '?sample=constructor']) await assert.rejects(load(search), (error: Error) => error.message.includes(`${first.id}, ${second.id}`));
  });

  it('offers the Android sample in both languages, and says where it comes from and under which license', () => {
    assert.deepEqual(ANDROID.pages.map((page) => page.lang), ['en', 'ja']);
    for (const word of ['https://ci.android.com/', ANDROID.branch, ANDROID.target, 'SPDX 2.3', 'bomsmith', 'CC0-1.0']) assert.ok(ANDROID.note.includes(word), word);
  });

  it('offers the SBOM of spdx3tohtml in both languages and as a file, and says what wrote it and what it leaves out', () => {
    assert.deepEqual(OWN_SBOM.pages.map((page) => page.lang), ['en', 'ja']);
    for (const word of ['Trivy', 'cargo-sbom', 'bomsmith', 'the commit', 'CC0-1.0', 'leaves out', 'ships']) assert.ok(OWN_SBOM.note.includes(word), word);
  });

  it('states the license of the pages on the front page', () => {
    const page = frontPage();
    assert.ok(page.includes('<a href="../LICENSE">MIT License</a>'));
  });
});
