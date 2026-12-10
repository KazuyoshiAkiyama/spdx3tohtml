// Takes the screenshot of each theme that docs/themes.md shows.
//
//   npm run build && node scripts/gen-examples.mjs && node scripts/shoot-themes.mjs
//
// Every picture is the same page of the same sample at the same viewport:
// the Packages table of the rich sample under examples/, 1200 by 750 CSS
// pixels at a device scale of 1. Run it again when the interface changes.
// Playwright is found as scripts/browser-smoke.mjs finds it.
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { THEME_NAMES } from '../src/html/themes.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs', 'images', 'themes');
const VIEWPORT = { width: 1200, height: 750 };

const candidates = [
  process.env.PLAYWRIGHT_PATH,
  join(homedir(), 'workspace/tools/browser-test/node_modules/playwright'),
  '/tmp/bt/node_modules/playwright',
].filter(Boolean);
let chromium;
for (const candidate of candidates) {
  if (!existsSync(candidate)) continue;
  const require = createRequire(join(candidate, 'noop.js'));
  ({ chromium } = require(candidate));
  break;
}
if (!chromium) {
  console.error('playwright not found; set PLAYWRIGHT_PATH or install it in ~/workspace/tools/browser-test');
  process.exit(2);
}

// The sample of a theme, as scripts/gen-examples.mjs names it.
function sampleOf(theme) {
  return join(ROOT, 'examples', theme === 'default' ? 'rich-sample.en.html' : `rich-sample.theme-${theme}.en.html`);
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  for (const theme of THEME_NAMES) {
    // The light scheme, so that the default theme is the same picture on every machine.
    const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1, colorScheme: 'light' });
    await page.goto(pathToFileURL(sampleOf(theme)).href);
    await page.waitForSelector('.tabulator-row');
    await page.screenshot({ path: join(OUT, `${theme}.png`) });
    await page.close();
    console.log(`docs/images/themes/${theme}.png`);
  }
} finally {
  await browser.close();
}
