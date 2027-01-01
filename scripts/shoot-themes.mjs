import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { THEME_NAMES } from '../src/html/themes.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs', 'command', 'images', 'themes');
const VIEWPORT = { width: 1200, height: 750 };

let chromium;
try {
  ({ chromium } = createRequire(join(ROOT, 'scripts', 'browser', 'package.json'))('./node_modules/playwright'));
} catch {
  console.error('playwright is not installed: run npm ci --prefix scripts/browser');
  process.exit(2);
}

function sampleOf(theme) {
  return join(ROOT, 'examples', theme === 'default' ? 'yocto-like-sample.en.html' : `yocto-like-sample.theme-${theme}.en.html`);
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  for (const theme of THEME_NAMES) {
    const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1, colorScheme: 'light' });
    await page.goto(pathToFileURL(sampleOf(theme)).href);
    await page.waitForSelector('.tabulator-row');
    await page.screenshot({ path: join(OUT, `${theme}.png`) });
    await page.close();
    console.log(`docs/command/images/themes/${theme}.png`);
  }
} finally {
  await browser.close();
}
