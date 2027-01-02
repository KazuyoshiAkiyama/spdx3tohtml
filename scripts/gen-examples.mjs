import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { escapeHtmlText } from '../src/html/escape.ts';
import { THEME_NAMES, themeSummary } from '../src/html/themes.ts';
import { olderEdition } from './gen-yocto-like-sample-old.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = 'https://github.com/KazuyoshiAkiyama/spdx3tohtml/blob/main/docs';

const GENERATED = 'yocto-like-large-sample';

export const CHECKSUMS = join(ROOT, 'test', 'golden', 'examples.sha256');
const FRONT_PAGE = 'index.html';
export const LICENCE_REVIEW = 'licence-review.yaml';

export const GROUPS = [
  { id: 'samples', title: 'Samples', note: 'Each document in the default theme, with the interface in English and in Japanese. The language can be switched in the page.' },
  { id: 'themes', title: 'Themes', note: `The firmware sample in each theme of --theme. ${DOCS}/command/themes.md describes the themes and gives their sources and licenses.` },
  { id: 'custom', title: 'Customization', note: `Pages with a title and an icon of their own, and with the columns of a configuration file. ${LICENCE_REVIEW} is the configuration file of the license review page: open it beside the page. ${DOCS}/command/cli.md describes the options.` },
  { id: 'diff', title: 'Comparison', note: `The firmware sample written with --diff, compared with an older version of it. ${DOCS}/command/cli.md describes the comparison.` },
  { id: 'adapter', title: 'Adapter', note: `A page that loads its document from the server that it is on. ${DOCS}/integration/adapter.md describes the option --adapter.` },
];

const android = { branch: 'aosp-android-latest-release', target: 'aosp_cf_x86_64_only_phone-userdebug' };
export const ANDROID = {
  title: 'Android',
  ...android,
  pages: [
    { file: 'android-sample.en.html', lang: 'en', text: 'A phone image of Android. On 2026-12-31 it had 853 packages and 8,588 files in about 79,000 objects, and the page had 5 MB. Without a GPU, its Full graph takes a long time to draw. English interface.' },
    { file: 'android-sample.ja.html', lang: 'ja', text: 'The same document. Japanese interface.' },
  ],
  note: `The SBOM that Google publishes for the target ${android.target} of the branch ${android.branch} on https://ci.android.com/. The site takes the latest build each time it is built, and the title of the page gives the build number and the day. The original is SPDX 2.3, and bomsmith converted it to SPDX 3. Its data license is CC0-1.0, and each license text in it keeps the rights of its author. In the original of build 17174557, two identifiers each name two files, and the validation reports the two elements. ${DOCS}/project/sample-sources.md has the details.`,
};

// scripts/gen-own-sbom.mjs writes these.
export const OWN_SBOM = {
  title: 'SBOM of spdx3tohtml',
  file: 'spdx3tohtml-sbom.spdx.json',
  text: 'The document in SPDX 3.0.1 JSON-LD, for download.',
  pages: [
    { file: 'spdx3tohtml-sbom.en.html', lang: 'en', text: 'The document as a page. English interface.' },
    { file: 'spdx3tohtml-sbom.ja.html', lang: 'ja', text: 'The document as a page. Japanese interface.' },
  ],
  note: 'The npm packages and the Rust crates that spdx3tohtml is built from, at the commit of main that this site shows. The name of the document has the version and the commit. Trivy lists the npm packages, cargo-sbom lists the crates, and bomsmith merges the two lists with the notices of the build. The package spdx3tohtml contains the packages whose code the npm package ships. The other npm packages only build or test it. The source, which is on the same card in the package tree, contains the files that git tracks at that commit, each with its SHA-1 and its SHA-256. The license of a file is the one that REUSE.toml or the file itself states, as the tool reuse reads it. A file that reuse does not read, such as a license text, an SPDX document or an empty file, and a file whose source states no license have NOASSERTION. The document leaves out the tools of scripts/browser as packages. The menu entry Licenses of each page lists what the page contains. Trivy also compares the packages with the known vulnerabilities each time the site is built. The title of the page says the day and the number, and the package spdx3tohtml has an annotation with the details, also when the scan finds nothing. A vulnerability that it finds is under investigation until the owner judges it. The data of the document is under CC0-1.0.',
};

const corpus = JSON.parse(readFileSync(join(ROOT, 'fixtures', 'corpus', 'manifest.json'), 'utf8')).sources;
const original = (id, file, title, objects, about, place = '') => {
  const source = corpus.find((one) => one.samples.some((sample) => sample.file === file));
  return { id, file, url: source.samples.find((sample) => sample.file === file).url, title, objects, license: source.license, about, place };
};

const publisher = (url) => {
  const { host, pathname } = new URL(url);
  return host === 'raw.githubusercontent.com' ? `github.com/${pathname.split('/').slice(1, 3).join('/')}` : host;
};

// examples/originals.js loads each of these from its publisher, so the site holds no copy.
const DOCUMENTS_BY_PUBLISHERS = [
  original('zephyr', 'fixtures/external/zephyr/build.jsonld', 'Zephyr firmware build', 475, 'A firmware build of Zephyr, by the command west spdx of the Zephyr Project. It has the build steps of CMake 4.5.1'),
  original('zephyr-sources', 'fixtures/external/zephyr/zephyr.jsonld', 'Zephyr sources', 2504, 'The source files of Zephyr, LVGL and the Espressif HAL in the same build, by west spdx'),
  original('xen', 'fixtures/external/xen/sbom-build.spdx.json', 'Xen hypervisor build', 3554, 'The build steps of the hypervisor of Xen 4.23-unstable up to prelink.o, by KernelSbom of the Linux kernel with parsers for Xen. A developer wrote the parsers and published the document in a repository of their own, and not the Xen Project. It has builds and files and no package, and the validation reports its @context, which shortens the identifiers', '#tab=files'),
  original('kubernetes', 'fixtures/external/kubernetes/kubernetes-release.spdx3.json', 'Kubernetes 1.38.0', 5671, 'The release 1.38.0 of Kubernetes, by the tool bom of the Kubernetes project'),
  original('bazel', 'fixtures/external/bazel/examples_app_spdx_jsonld.json', 'Bazel example application', 54, 'An example application, by Bazel Supply Chain Tools'),
  original('syft', 'fixtures/external/syft/ubuntu-24.04-linux-amd64.spdx3.jsonld', 'Ubuntu 24.04, by Syft', 9992, 'The scanner Syft on the container image ubuntu:24.04'),
  original('trivy', 'fixtures/external/trivy/trivy-ubuntu-26-bom.spdx3.json', 'Ubuntu 26.04, by Trivy', 553, 'The scanner Trivy on the container image ubuntu:26.04, with the vulnerabilities that it found. Its publisher converted it from CycloneDX'),
  original('fossology', 'fixtures/external/aswf/materialx-2026-09-17-merged.spdx3.json', 'MaterialX, by FOSSology and Trivy', 11762, 'The license scan of the source of MaterialX by the Linux Foundation, with the license scanner FOSSology and with Trivy'),
  original('cdxgen', 'fixtures/external/cdxgen/vuej-demo-sbom.spdx3.jsonld', 'Vue.js application, by cdxgen', 665, 'The generator cdxgen on a Vue.js demo application'),
  original('sbom-tool', 'fixtures/external/sbom-tool/manifest.spdx.json', 'Microsoft sbom-tool', 1346, 'The sample of the generator Microsoft sbom-tool'),
  original('maven', 'fixtures/external/jenkins/jenkins-parent-2.572-SNAPSHOT.spdx3.json', 'Jenkins, by spdx-maven-plugin', 487, 'The plugin spdx-maven-plugin on the parent project of Jenkins'),
  original('ai', 'fixtures/external/sentimentdemo/bom-generated.spdx3.json', 'Sentiment Demo, by Pitloom', 204, 'The generator Pitloom on an application with an AI model and datasets'),
];
export const ORIGINALS = {
  title: 'Original documents of other projects and tools',
  documents: DOCUMENTS_BY_PUBLISHERS,
  pages: DOCUMENTS_BY_PUBLISHERS.flatMap(({ id, url, objects, license, about, place }) => ['en', 'ja'].map((lang) => ({
    file: `originals.${lang}.html?sample=${id}${place}`,
    text: lang === 'en'
      ? `${about}. Published at ${publisher(url)}. ${objects.toLocaleString('en')} objects. ${license === 'NOASSERTION' ? 'The document states no license for its data' : `License of the data: ${license}`}. English interface.`
      : 'The same document. Japanese interface.',
  }))),
  note: `These pages load a document from its publisher when you open them, through the option --adapter. This site holds no copy of the documents, and your browser asks raw.githubusercontent.com or dl.k8s.io for them. The MIT License of spdx3tohtml does not cover them. ${DOCS}/project/sample-sources.md gives the address, the revision, and the license of each one.`,
};

export const originalsList = () => JSON.stringify(ORIGINALS.documents.map(({ id, title, url }) => ({ id, title, url })), null, 2);

const DOCUMENTS = [
  { fixture: 'yocto-like-sample', text: 'A synthetic firmware product of about 1,000 objects, with an element of every class that the page creates' },
  { fixture: 'incomplete-sample', text: 'A synthetic document of 22 objects that fails validation, to show how the page reports problems' },
  { fixture: GENERATED, text: 'Four synthetic products of 400 recipes in about 10,000 objects, which are the roots of the document, with shared and circular dependencies, links, and vulnerabilities, to show how the page handles a large document. The file is about 3 MB. Without a GPU, its Full graph takes a long time to draw' },
];

const LANGUAGES = [
  { lang: 'en', name: 'English' },
  { lang: 'ja', name: 'Japanese' },
];

export const SAMPLES = [
  ...DOCUMENTS.flatMap((document) => LANGUAGES.map(({ lang, name }) => ({
    file: `${document.fixture}.${lang}.html`,
    fixture: document.fixture,
    options: ['--lang', lang],
    group: 'samples',
    text: `${document.text}. ${name} interface.`,
  }))),
  ...THEME_NAMES.filter((name) => name !== 'default').map((name) => ({
    file: `yocto-like-sample.theme-${name}.en.html`,
    fixture: 'yocto-like-sample',
    options: ['--lang', 'en', '--theme', name],
    group: 'themes',
    text: themeSummary(name),
  })),
  {
    file: 's-bomb-sample.en.html',
    fixture: 'yocto-like-sample',
    options: ['--lang', 'en', '--title', 'S-BOMB', '--icon', join('examples', 's-bomb-icon.png')],
    group: 'custom',
    text: 'The firmware sample with --title "S-BOMB" and --icon: the title and the icon are in the browser tab and in the header.',
  },
  {
    file: 'yocto-like-sample.licence-review.en.html',
    fixture: 'yocto-like-sample',
    options: ['--lang', 'en', '--config', join('examples', LICENCE_REVIEW)],
    group: 'custom',
    text: `The firmware sample with --config ${LICENCE_REVIEW}: only the columns of a license review, in the order of the review, with the copyright statement wrapped, and the software_sourceInfo property as a column of its own.`,
  },
  ...LANGUAGES.map(({ lang, name }) => ({
    file: `diff-sample.${lang}.html`,
    fixture: 'yocto-like-sample',
    options: ['--lang', lang],
    older: true,
    group: 'diff',
    text: `The firmware sample compared with an older version of it, in which one package is missing, one is extra, one has an older version, and one has another license. ${name} interface.`,
  })),
  ...LANGUAGES.map(({ lang }) => ({
    file: `originals.${lang}.html`,
    options: ['--lang', lang, '--adapter', join('examples', 'originals.js'), '--adapter-connect', 'self', '--adapter-connect', 'https://raw.githubusercontent.com', '--adapter-connect', 'https://dl.k8s.io'],
  })),
  ...LANGUAGES.map(({ lang, name }) => ({
    file: `adapter-sample.${lang}.html`,
    options: ['--lang', lang, '--adapter', join('examples', 'adapter-sample.js'), '--adapter-connect', 'self'],
    group: 'adapter',
    text: `Loads the SBOM of agl-ivi-demo-flutter, an image of Automotive Grade Linux 22.0.1, with about 109,000 objects. The download has 7 MB, and the document has 84 MB. Automotive Grade Linux publishes the document. Neither the document nor the download server states a license for it, and the MIT License of spdx3tohtml does not cover it. Save writes a download. It needs a web server, because a browser loads no data for a page on a disk. ${name} interface.`,
  })),
];

const checked = SAMPLES.find((sample) => sample.file === 'yocto-like-sample.en.html');
if (!checked) throw new Error('yocto-like-sample.en.html is not in SAMPLES');
export const CHECKED = checked;

export function writeSample(sample, output) {
  const run = (...args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
  if (!sample.fixture) return run(join('dist', 'cli.js'), ...sample.options, '-o', output);
  const name = `${sample.fixture}.spdx.json`;
  const write = (input, ...more) => run(join('dist', 'cli.js'), input, ...sample.options, ...more, '-o', output);
  if (sample.older) {
    const dir = mkdtempSync(join(tmpdir(), 'spdx3-older-'));
    try {
      const older = join(dir, 'older.spdx.json');
      writeFileSync(older, JSON.stringify(olderEdition(JSON.parse(readFileSync(join(ROOT, 'fixtures', name), 'utf8')))));
      return write(join('fixtures', name), '--diff', older);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  if (sample.fixture !== GENERATED) return write(join('fixtures', name));
  const dir = mkdtempSync(join(tmpdir(), 'spdx3-large-'));
  try {
    const made = run(join('scripts', 'gen-yocto-like-large-sample.mjs'), join(dir, name));
    return made.status === 0 ? write(join(dir, name)) : made;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function checksumLine(file, page) {
  return `${createHash('sha256').update(page).digest('hex')}  ${file}`;
}

function linked(text) {
  return escapeHtmlText(text)
    .replace(/https:\/\/github\.com\/\S+?\/docs\/([a-z/-]+\.md)/g, (url, name) => `<a href="${url}">docs/${name}</a>`)
    .replace(/(?<![\w.-])licence-review\.yaml(?![\w.-])(?= is the configuration)/, (name) => `<a href="${name}">${name}</a>`);
}

export function frontPage() {
  const groups = GROUPS.map((group) => ({ ...group, items: SAMPLES.filter((sample) => sample.group === group.id) }));
  const sections = [...groups, { ...ORIGINALS, items: ORIGINALS.pages }, { ...ANDROID, items: ANDROID.pages }, { ...OWN_SBOM, items: [...OWN_SBOM.pages, OWN_SBOM] }].map((group) => {
    const items = group.items
      .map((sample) => `    <li><a href="${escapeHtmlText(sample.file)}">${escapeHtmlText(sample.file)}</a><span>${escapeHtmlText(sample.text)}</span></li>`);
    return `<section>\n  <h2>${escapeHtmlText(group.title)}</h2>\n  <p>${linked(group.note)}</p>\n  <ul>\n${items.join('\n')}\n  </ul>\n</section>`;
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
footer { margin-top: 2rem; }
</style>
</head>
<body>
<h1>spdx3tohtml examples</h1>
<p>Pages that <a href="https://github.com/KazuyoshiAkiyama/spdx3tohtml">spdx3tohtml</a> wrote from SPDX 3 JSON-LD documents. Each one is a single HTML file, most of them of about 2 MB, that contains the document and the viewer, and it loads nothing else. The pages under Adapter and the original documents alone load their document.</p>
${sections.join('\n')}
<footer>
  <p>The viewer, the synthetic documents, and the icon of the s-bomb-sample page: <a href="../LICENSE">MIT License</a>. The entry Licenses in the menu of each page gives the notices of the bundled libraries.</p>
</footer>
</body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const sample of SAMPLES) {
    const result = writeSample(sample, join(ROOT, 'examples', sample.file));
    if (result.status !== 0) {
      console.error(`${sample.file}: ${result.stderr}`);
      process.exit(1);
    }
  }
  writeFileSync(CHECKSUMS, `${checksumLine(CHECKED.file, readFileSync(join(ROOT, 'examples', CHECKED.file)))}\n`);
  writeFileSync(join(ROOT, 'examples', FRONT_PAGE), frontPage());
  writeFileSync(join(ROOT, 'examples', 'originals.json'), originalsList());
  console.log(`wrote ${SAMPLES.length} samples and ${FRONT_PAGE} to examples/`);
}
