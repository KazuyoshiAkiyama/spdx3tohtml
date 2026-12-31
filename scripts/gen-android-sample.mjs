import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ANDROID } from './gen-examples.mjs';

// Writes the pages of the Android sample to examples/, from the latest build of AOSP. It needs npm run build, and bomsmith on the PATH.
const context = process.argv[2];
if (context === undefined) {
  console.error('usage: node scripts/gen-android-sample.mjs SPDX-CONTEXT.jsonld');
  process.exit(1);
}

async function answer(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}

// The server redirects the address of the latest build to the address with its number.
const latest = await answer(`https://ci.android.com/builds/latest/branches/${ANDROID.branch}/targets/${ANDROID.target}/view/BUILD_INFO`);
const build = /\/submitted\/(\d+)\//.exec(latest.url)?.[1];
if (build === undefined) throw new Error(`No build number in ${latest.url}`);
const text = await (await answer(`https://ci.android.com/builds/submitted/${build}/${ANDROID.target}/latest/raw/sbom/sbom.spdx.json`)).text();
const { spdxVersion, dataLicense } = JSON.parse(text);
if (spdxVersion !== 'SPDX-2.3' || dataLicense !== 'CC0-1.0') throw new Error(`Build ${build} has ${spdxVersion} under ${dataLicense}, and docs/sample-sources.md states SPDX-2.3 under CC0-1.0`);

const dir = mkdtempSync(join(tmpdir(), 'spdx3-android-'));
try {
  const [input, output, report, losses] = ['sbom.spdx.json', 'android.spdx3.json', 'report.json', 'losses.json'].map((name) => join(dir, name));
  writeFileSync(input, text);
  execFileSync('bomsmith', ['convert', 'json', context, input, output, report, '--verify', '--loss-list', losses], { stdio: 'inherit' });
  if (!JSON.parse(readFileSync(losses, 'utf8')).givesInputBack) throw new Error(`The conversion of build ${build} lost data that its loss list does not hold`);
  const day = new Date().toISOString().slice(0, 10);
  const titles = {
    en: `SBOM of Android, AOSP build ${build}, fetched on ${day}`,
    ja: `Android の SBOM、AOSP ビルド ${build}、${day} 取得`,
  };
  for (const { file, lang } of ANDROID.pages) execFileSync(process.execPath, ['dist/cli.js', output, '--lang', lang, '--title', titles[lang], '-o', join('examples', file)], { stdio: 'inherit' });
  console.log(`wrote the pages of Android build ${build}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
