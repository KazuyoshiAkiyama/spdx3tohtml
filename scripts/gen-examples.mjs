// Writes the examples under examples/ and the front page that links them.
//
//   npm run build && node scripts/gen-examples.mjs
//
// SAMPLES is the one list of the examples. The command lines, the front
// page and test/examples.test.ts all come from it, so a sample cannot be in
// one of them and not in another. A theme adds its sample by being a theme.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { THEME_NAMES, themeSummary } from '../src/html/themes.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = 'https://github.com/KazuyoshiAkiyama/spdx3tohtml/blob/main/docs';

export const FRONT_PAGE = 'index.html';

export const GROUPS = [
  { id: 'samples', title: 'Samples', note: 'Each document in the default theme, with the interface in English and in Japanese. The language can be switched in the page.' },
  { id: 'themes', title: 'Themes', note: `The rich sample in each theme of --theme. ${DOCS}/themes.md describes the themes and gives their sources and licenses.` },
  { id: 'custom', title: 'Customization', note: `A page with a title and an icon of its own. ${DOCS}/cli.md describes the options.` },
];

const DOCUMENTS = [
  { fixture: 'rich-sample', text: 'A synthetic firmware product of about 650 objects, with an element of every class that the page creates' },
  { fixture: 'agl-base-files', text: 'A real build document of one package, base-files of Automotive Grade Linux' },
  { fixture: 'incomplete-sample', text: 'A synthetic document of 22 objects that fails validation, to show how the page reports problems' },
];

const LANGUAGES = [
  { lang: 'en', name: 'English' },
  { lang: 'ja', name: 'Japanese' },
];

// Each sample: the file under examples/, the fixture it is made from, the
// options of the command after the input, its group, and one line about it.
export const SAMPLES = [
  ...DOCUMENTS.flatMap((document) => LANGUAGES.map(({ lang, name }) => ({
    file: `${document.fixture}.${lang}.html`,
    fixture: document.fixture,
    options: ['--lang', lang],
    group: 'samples',
    text: `${document.text}. ${name} interface.`,
  }))),
  ...THEME_NAMES.filter((name) => name !== 'default').map((name) => ({
    file: `rich-sample.theme-${name}.en.html`,
    fixture: 'rich-sample',
    options: ['--lang', 'en', '--theme', name],
    group: 'themes',
    text: themeSummary(name),
  })),
  {
    file: 's-bomb-sample.en.html',
    fixture: 'rich-sample',
    options: ['--lang', 'en', '--title', 'S-BOMB', '--icon', join('examples', 's-bomb-icon.png')],
    group: 'custom',
    text: 'The rich sample with --title "S-BOMB" and --icon: the title and the icon are in the browser tab and in the header.',
  },
];

// The arguments of dist/cli.js that write a sample to `output`. The paths
// are relative to the root of the repository, which is the working directory.
export function sampleArguments(sample, output) {
  return [join('dist', 'cli.js'), join('fixtures', `${sample.fixture}.spdx.json`), ...sample.options, '-o', output];
}

// Runs the command for a sample and returns the result of the process.
export function writeSample(sample, output) {
  return spawnSync(process.execPath, sampleArguments(sample, output), { cwd: ROOT, encoding: 'utf8' });
}

function escape(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

// Text with each URL of the documentation as a link.
function linked(text) {
  return escape(text).replace(/https:\/\/github\.com\/\S+?\/docs\/([a-z-]+\.md)/g, (url, name) => `<a href="${url}">docs/${name}</a>`);
}

// The front page: every sample by group, each with its line.
export function frontPage() {
  const sections = GROUPS.map((group) => {
    const items = SAMPLES.filter((sample) => sample.group === group.id)
      .map((sample) => `    <li><a href="${escape(sample.file)}">${escape(sample.file)}</a><span>${escape(sample.text)}</span></li>`);
    return `<section>\n  <h2>${escape(group.title)}</h2>\n  <p>${linked(group.note)}</p>\n  <ul>\n${items.join('\n')}\n  </ul>\n</section>`;
  });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>spdx3tohtml examples</title>
<style>
:root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; line-height: 1.5; }
body { max-width: 52rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
h1 { font-size: 1.5rem; margin: 0 0 0.25rem; }
h2 { font-size: 1.1rem; margin: 2rem 0 0.25rem; }
p { margin: 0 0 0.75rem; }
ul { list-style: none; margin: 0; padding: 0; }
li { padding: 0.5rem 0; border-top: 1px solid color-mix(in srgb, currentColor 20%, transparent); }
li a { display: block; font-weight: 600; overflow-wrap: anywhere; }
li span { display: block; opacity: 0.8; }
</style>
</head>
<body>
<h1>spdx3tohtml examples</h1>
<p>Pages that <a href="https://github.com/KazuyoshiAkiyama/spdx3tohtml">spdx3tohtml</a> wrote from SPDX 3 JSON-LD documents. Each one is a single HTML file of about 2 MB that holds the document and the viewer, and it loads nothing else.</p>
${sections.join('\n')}
</body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const sample of SAMPLES) {
    const result = writeSample(sample, join('examples', sample.file));
    if (result.status !== 0) {
      console.error(`${sample.file}: ${result.stderr}`);
      process.exit(1);
    }
  }
  writeFileSync(join(ROOT, 'examples', FRONT_PAGE), frontPage());
  console.log(`wrote ${SAMPLES.length} samples and ${FRONT_PAGE} to examples/`);
}
