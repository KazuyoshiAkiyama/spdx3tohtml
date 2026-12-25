// Opens the pages of build-pages.mjs in headless Chromium, one browser for each run, the sides in turn.
// The side `old` is <name>-old.html, a page that was kept from an earlier build.
// usage: node bench.mjs <name> <runs> <side,side,...> [open|search|all|profile]   Writes one JSON line for each run to dist/trial/runs.jsonl.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadavg } from 'node:os';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(new URL('../scripts/browser/package.json', import.meta.url))('playwright');
const [name, runs, sides, what = 'all'] = process.argv.slice(2);
const out = fileURLToPath(new URL('../dist/trial/', import.meta.url));
mkdirSync(out, { recursive: true });
const FORM = { today: 'today', raw: 'raw', old: 'old' };
const NEEDLES = ['libabsl', 'zzqx', 'e'];

const mib = (bytes) => Math.round(bytes / 2 ** 17) / 8;

async function run(side) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage(), errors = [];
    page.setDefaultTimeout(600_000);
    page.on('pageerror', (error) => errors.push(String(error)));
    const session = await page.context().newCDPSession(page), top = await browser.newBrowserCDPSession();
    await page.goto(`file://${out}pages/${name}-${FORM[side] ?? 'packed'}.html`);
    const renderer = (await top.send('SystemInfo.getProcessInfo')).processInfo.filter(({ type }) => type === 'renderer').map(({ id }) => id);
    const status = (key) => Math.max(...renderer.map((id) => Number(new RegExp(`${key}:\\s+(\\d+)`).exec(readFileSync(`/proc/${id}/status`, 'utf8'))[1]) / 1024));
    const memory = async () => {
      await session.send('HeapProfiler.collectGarbage');
      const heap = await session.send('Runtime.getHeapUsage');
      return { resident: status('VmRSS'), peak: status('VmHWM'), heap: mib(heap.usedSize), buffers: mib(heap.backingStorageSize), wasm: mib((await page.evaluate(() => trial.facts())).wasm) };
    };
    const profiled = async (label, work) => {
      if (what !== 'profile') return work();
      await session.send('Profiler.start');
      const result = await work();
      const { profile } = await session.send('Profiler.stop');
      const names = new Map(profile.nodes.map((node) => [node.id, `${node.callFrame.functionName || '(anonymous)'}:${node.callFrame.lineNumber}`])), spent = {};
      profile.samples.forEach((id, i) => { spent[names.get(id)] = (spent[names.get(id)] ?? 0) + profile.timeDeltas[i] / 1000; });
      console.log(label, Object.entries(spent).sort((a, b) => b[1] - a[1]).slice(0, 9).map(([of, ms]) => `${of} ${ms.toFixed(1)}`).join(' | '));
      return result;
    };
    if (what === 'profile') { await session.send('Profiler.enable'); await session.send('Profiler.setSamplingInterval', { interval: 200 }); }

    const record = { name, side, what, load: loadavg()[0], at: new Date().toISOString() };
    record.open = await profiled('open', () => page.evaluate((side) => trial.open(side === 'old' ? 'kernel' : side), side));
    record.afterOpen = await memory();
    if (what === 'search') {
      record.allFirst = await page.evaluate((needle) => trial.run('all', needle), NEEDLES[0]);
      for (let i = 0; i < 4; i++) record.allAgain = await page.evaluate((needle) => trial.run('all', needle), NEEDLES[0]);
    }
    // The code of today has no search, relations or export over a stored document that answer the same questions.
    const stored = await page.evaluate(() => document.body.dataset.form === 'stored');
    if (!['open', 'search'].includes(what) && !(stored && side === 'today')) {
      const operation = (of, argument) => profiled(`${of} ${argument ?? ''}`, () => page.evaluate(([of, argument]) => trial.run(of, argument), [of, argument]));
      const files = [await operation('files', NEEDLES[0])];
      for (let i = 0; i < 4; i++) files.push(await operation('files', NEEDLES[0]));
      record.filesFirst = files[0];
      record.filesAgain = files[2];
      if (side !== 'worker') {
        record.filesNone = await operation('files', NEEDLES[1]);
        await operation('all', NEEDLES[1]);
        record.all = await operation('all', NEEDLES[0]);
        record.allDense = await operation('all', NEEDLES[2]);
        record.filesDense = await operation('files', NEEDLES[2]);
        for (const of of ['counts', 'dependencies', 'scope', 'neighbors', 'users']) record[of] = await operation(of);
        if (!stored) {
          record.export = await operation('export');
          record.exportAgain = await operation('export');
        }
        record.crossed = (await page.evaluate(() => trial.facts())).crossed;
      }
      record.end = await memory();
    }
    if (errors.length > 0) throw new Error(errors.join('\n'));
    appendFileSync(`${out}runs.jsonl`, `${JSON.stringify(record)}\n`);
    console.log(side, Math.round(record.open.ms * 10) / 10, JSON.stringify(record.open.laps, (_, value) => (typeof value === 'number' ? Math.round(value * 10) / 10 : value)), `rss ${record.afterOpen.resident.toFixed(0)}`);
  } finally {
    await browser.close();
  }
}

const order = sides.split(',');
for (let i = 0; i < Number(runs); i++) for (const side of [...order.slice(i % order.length), ...order.slice(0, i % order.length)]) await run(side);
