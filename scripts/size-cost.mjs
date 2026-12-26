// Measures the main-thread cost of the page bundles and the size sweeps behind docs/size-limits.md.
// Usage: node scripts/size-cost.mjs <mode> [runs]
//   app | app4x             the inline app script of a page of fixtures/minimum-elements.spdx.json (4x: CPU throttled)
//   style                   the style element of the same page
//   graph                   the element that contains the graph code as text, which the page does not run at load
//   validator               from before the graph element to after the app script, with 0, 1 and 2 copies of the validator text
//   lcp | fcp               largest contentful paint; whether the app script ends before first contentful paint
//   inline-pad1 | inline-pad2 | inline-code | worker   sweeps across memory and cache boundaries
//   split                   a script near 1 MiB placed before and after the 1 MiB offset of the file
// WDENSE=1 sweeps the worker around 256,000 and 2 MiB.
// app, app4x, style, graph and validator also time a fixed 1 MiB synthetic script after each run: compare it with docs/size-limits.md
// before trusting a cost. Run `npm run build` first. Prints one JSON line per point to stdout. Not part of the test suite.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GRAPH_SCRIPT, VALIDATOR_SCRIPT } from '../src/html/page.ts';

const { chromium } = createRequire(new URL('./browser/package.json', import.meta.url))('./node_modules/playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [mode, runsArg] = process.argv.slice(2);
const RUNS = Number(runsArg ?? 21);
const dir = mkdtempSync(join(tmpdir(), 'spdx3tohtml-size-cost-'));

const KiB = 1024, MiB = 1024 * KiB;
const boundaries = [4 * KiB, 16 * KiB, 64 * KiB, 128 * KiB, 256 * KiB, 1.25 * MiB, 2 * MiB];
const grid = new Set();
for (let s = 16 * KiB; s <= 8 * MiB; s *= Math.SQRT2) grid.add(Math.round(s));
for (const b of boundaries) for (const d of [-2 * KiB, -64, 64, 2 * KiB]) grid.add(Math.round(b + d));
const sizes = [...grid].sort((a, b) => a - b);

const head = '<!DOCTYPE html><meta charset="utf-8"><body><script>window.t0=performance.now()</script>';
const tail = '<script>window.t1=performance.now()</script>';
function inlineBody(size, kind) {
  if (kind === 'code') {
    // functions V8 pre-parses lazily, then one call so the script runs
    let s = 'var r=0;', i = 0;
    while (s.length < size) s += `function f${i}(x){var y=x*${i}+1;return y>2?y-1:y+${i}}`, i++;
    return s + 'r=f0(1);';
  }
  // pad2 adds one U+3042, which makes the whole source two-byte
  const pad = size - 12 - (kind === 'pad2' ? 1 : 0);
  return 'var r=1;/*' + (kind === 'pad2' ? '\u3042' : '') + 'x'.repeat(Math.max(0, pad)) + '*/';
}
function workerPage(size) {
  const code = 'postMessage(0);/*' + 'x'.repeat(Math.max(0, size - 19)) + '*/';
  return `<!DOCTYPE html><meta charset="utf-8"><body><script>
const code=${JSON.stringify(code)};
window.go=()=>new Promise(r=>{const t=performance.now();const b=new Blob([code],{type:'text/javascript'});const u=URL.createObjectURL(b);const w=new Worker(u);w.onmessage=()=>{r(performance.now()-t);w.terminate();URL.revokeObjectURL(u)}});
</script>`;
}
const sorted = (a) => [...a].sort((x, y) => x - y);
const median = (a) => { const s = sorted(a); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const q = (a, p) => { const s = sorted(a); return s[Math.floor(p * (s.length - 1))]; };
const stats = (ts) => ({ median: median(ts), q1: q(ts, 0.25), q3: q(ts, 0.75), min: Math.min(...ts), max: Math.max(...ts), runs: ts.length });

const browser = await chromium.launch({ headless: true });
const print = (row) => console.log(JSON.stringify({ chromium: browser.version(), node: process.version, mode, ...row }));
async function timed(file, throttle) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  if (throttle) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
  const t = await page.evaluate(() => window.t1 - window.t0);
  await ctx.close();
  return t;
}
async function sweep(name, sizesToRun, html) {
  for (const size of sizesToRun) {
    const file = join(dir, `${name}-${size}.html`);
    writeFileSync(file, html(size));
    const ts = [];
    for (let i = 0; i < RUNS; i++) ts.push(await timed(file));
    print({ size, ...stats(ts) });
  }
}
function tinyPage() {
  const file = join(dir, 'tiny.html');
  execFileSync(process.execPath, [join(root, 'dist', 'cli.js'), join(root, 'fixtures', 'minimum-elements.spdx.json'), '-o', file]);
  return readFileSync(file, 'utf8');
}
function probePage() {
  const file = join(dir, 'probe.html');
  writeFileSync(file, head + '<script>' + inlineBody(MiB, 'code') + '</script>' + tail);
  return file;
}
const textScript = ({ id, file }) => [`<script type="text/plain" id="${id}">`, '</script>', file];

try {
  if (mode?.startsWith('inline-')) {
    await sweep(mode, sizes, (size) => head + '<script>' + inlineBody(size, mode.slice(7)) + '</script>' + tail);
  } else if (mode === 'worker') {
    const wsizes = process.env.WDENSE
      ? [...Array.from({ length: 17 }, (_, i) => 240000 + i * 2000), ...Array.from({ length: 17 }, (_, i) => 2080768 + i * 2048)]
      : sorted([...sizes.filter((s) => s <= 4 * MiB), 1 * KiB, 2 * KiB, 4 * KiB, 8 * KiB]);
    for (const size of wsizes) {
      const file = join(dir, `worker-${size}.html`);
      writeFileSync(file, workerPage(size));
      const ctx = await browser.newContext(); const page = await ctx.newPage();
      await page.goto(pathToFileURL(file).href);
      await page.evaluate(() => window.go());
      const ts = [];
      for (let i = 0; i < RUNS; i++) ts.push(await page.evaluate(() => window.go()));
      await ctx.close();
      print({ size, ...stats(ts) });
    }
  } else if (mode === 'split') {
    const script = (size) => 'var r=1;/*' + 'x'.repeat(size - 12) + '*/';
    // script length, length of an HTML comment before the timed script
    for (const [size, prefix] of [[1015808, 0], [1015808, 65536], [1015808, 1048576], [1048576, 0], [1081344, 0]]) {
      const html = '<!DOCTYPE html><meta charset="utf-8"><body>' + (prefix ? '<!--' + 'y'.repeat(prefix - 7) + '-->' : '') + '<script>window.t0=performance.now()</script><script>' + script(size) + '</script>' + tail;
      const file = join(dir, `split-${size}-${prefix}.html`);
      writeFileSync(file, html);
      const ts = [];
      for (let i = 0; i < RUNS; i++) ts.push(await timed(file));
      print({ size, fileBytes: html.length, ...stats(ts) });
    }
  } else if (mode === 'validator') {
    const html = tinyPage();
    const [open, close, bundle] = textScript(VALIDATOR_SCRIPT);
    const before = html.indexOf(textScript(GRAPH_SCRIPT)[0]);
    const at = html.indexOf(open) + open.length;
    const end = html.indexOf(close, at);
    const after = html.lastIndexOf(close) + close.length;
    const probeFile = probePage();
    const probe = [];
    const points = [0, 1, 2].map((copies) => {
      const file = join(dir, `validator-${copies}.html`);
      writeFileSync(file, html.slice(0, before) + '<script>window.t0=performance.now()</script>' + html.slice(before, at) + html.slice(at, end).repeat(copies) + html.slice(end, after) + tail + html.slice(after));
      return { copies, file, ts: [] };
    });
    for (let i = 0; i < RUNS; i++) {
      for (const { file, ts } of points) ts.push(await timed(file));
      probe.push(await timed(probeFile));
    }
    const bundleBytes = readFileSync(join(root, 'dist', bundle)).length;
    for (const { copies, ts } of points) print({ bundle, bundleBytes, copies, ...stats(ts), probe: stats(probe) });
  } else if (['app', 'app4x', 'style', 'graph', 'fcp'].includes(mode)) {
    const html = tinyPage();
    const [open, close, bundle] = { style: ['<style>', '</style>', 'app.css'], graph: textScript(GRAPH_SCRIPT) }[mode] ?? ['<script id="app-script">', '</script>', 'app.js'];
    const at = html.indexOf(open);
    const end = html.indexOf(close, at) + close.length;
    const element = html.slice(at, end);
    const file = join(dir, `${mode}.html`);
    writeFileSync(file, html.slice(0, at) + '<script>window.t0=performance.now()</script>' + element + tail + html.slice(end));
    const bundleBytes = readFileSync(join(root, 'dist', bundle)).length;
    if (mode === 'fcp') {
      let before = 0;
      for (let i = 0; i < RUNS; i++) {
        const ctx = await browser.newContext(); const page = await ctx.newPage();
        await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
        await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
        const { fcp, end: scriptEnd } = await page.evaluate(() => ({ fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime, end: window.t1 }));
        if (scriptEnd < fcp) before += 1;
        await ctx.close();
      }
      print({ appScriptEndsBeforeFcp: before, runs: RUNS });
    } else {
      const probeFile = probePage();
      const ts = [], probe = [];
      for (let i = 0; i < RUNS; i++) {
        ts.push(await timed(file, mode.endsWith('4x') ? 4 : 0));
        probe.push(await timed(probeFile, mode.endsWith('4x') ? 4 : 0));
      }
      const errors = [];
      const ctx = await browser.newContext(); const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
      await page.locator('.tabulator-row').first().waitFor();
      const rowsVisible = await page.locator('.tabulator-row').count();
      await ctx.close();
      const s = stats(ts);
      print({ bundle, bundleBytes, elementChars: element.length, ...s, nsPerByte: (s.median * 1e6) / bundleBytes, all: ts, probe: stats(probe), rowsVisible, errors });
    }
  } else if (mode === 'lcp') {
    const file = join(dir, 'tiny.html');
    tinyPage();
    const ts = [];
    for (let i = 0; i < RUNS; i++) {
      const ctx = await browser.newContext(); const page = await ctx.newPage();
      await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
      // the table is the largest content of the page
      await page.locator('.tabulator-row').first().waitFor({ timeout: 60000 });
      ts.push(await page.evaluate(() => new Promise((r) => new PerformanceObserver((l) => r(l.getEntries().at(-1)?.startTime ?? null)).observe({ type: 'largest-contentful-paint', buffered: true }))));
      await ctx.close();
    }
    print(stats(ts));
  } else {
    console.error('usage: node scripts/size-cost.mjs <app|app4x|style|graph|validator|lcp|fcp|inline-pad1|inline-pad2|inline-code|worker|split> [runs]');
    process.exitCode = 2;
  }
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
