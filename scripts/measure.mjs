// Measures the command and the page on documents, and prints one TSV row for each number.
// Usage: node scripts/measure.mjs [--runs <n>] [--record <file.tsv>] [--samples <file.jsonl>] [--cli <cli.js>] [--diff <old.json>] [--option <arg>]... <document.json> [more documents]
//        node scripts/measure.mjs [--runs <n>] [--record <file.tsv>] [--samples <file.jsonl>] --page <page.html>
// With --diff, the command gets the old document too, and the page is the page of a diff.
// Each --option passes its argument to the command (--option --lang --option ja), and the document column records it.
// --cli converts with another build, such as dist/cli.js of a checkout of main. --samples appends each run as one JSON line.
// --page opens a page that exists, such as one too large to convert at each run, and records load, rows, heap and renderer only.
// Each run starts a new process and a new browser, so nothing is warm except the disk cache.
//   command    from the start of the process to its exit, with the read, the write to disk and the start of Node
//   rss        the largest resident memory of that process
//   html       the size of the page
//   load       from the navigation to the load event
//   rows       from the navigation to the frame after the first rows of the Packages table are in the page
//   usable     from the navigation to the answer to a click on the first row, sent as soon as the rows are on the screen
//   validated  from the navigation to the frame after the validation section shows its result (data-state="done")
//   block      the longest time for which the page ran no waiting task, from usable to validated: the input delay that the validation causes.
//              0 when the validation ends before usable.
//   heap       JavaScript memory of the page after a garbage collection, with the table open, without the storage of typed arrays
//   graph      from the click on the Graph button to the first painted frame after the graph has chosen its first labels
//   renderer   the largest resident memory of the process of the page, with the graph included (Linux only)
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gridTabFor } from '../src/model/tabs.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(new URL('./browser/package.json', import.meta.url))('./node_modules/playwright');
// parseArgs refuses a value that starts with a dash unless it is joined with =.
const args = process.argv.slice(2).flatMap((arg, i, all) => (all[i - 1] === '--option' ? [] : arg === '--option' && all[i + 1] !== undefined ? [`--option=${all[i + 1]}`] : [arg]));
const { values, positionals } = parseArgs({
  args,
  allowPositionals: true,
  options: { runs: { type: 'string', default: '5' }, record: { type: 'string' }, samples: { type: 'string' }, cli: { type: 'string' }, page: { type: 'string' }, diff: { type: 'string' }, option: { type: 'string', multiple: true, default: [] } },
});
const runs = Number(values.runs);
if ((positionals.length === 0) === (values.page === undefined) || !(Number.isInteger(runs) && runs >= 1)) {
  console.error('usage: node scripts/measure.mjs [--runs <n>] [--record <file.tsv>] [--samples <file.jsonl>] [--cli <cli.js>] [--diff <old.json>] [--option <arg>]... <document.json> [more documents]\n       node scripts/measure.mjs [--runs <n>] [--record <file.tsv>] [--samples <file.jsonl>] --page <page.html>');
  process.exit(2);
}
const cli = resolve(values.cli ?? join(root, 'dist', 'cli.js'));
const mode = values.page === undefined ? 'convert' : 'page';

const built = statSync(cli).mtimeMs;
const tree = dirname(dirname(cli));
const newer = ['src', 'schema'].flatMap((dir) => readdirSync(join(tree, dir), { recursive: true }).map((name) => join(dir, name))).find((path) => statSync(join(tree, path)).mtimeMs > built);
if (newer !== undefined) {
  console.error(`${newer} is newer than dist: run npm run build`);
  process.exit(2);
}

const DEADLINE = 600_000;
const MIB = 1024 * 1024;
const REPORT_RSS = `data:text/javascript,${encodeURIComponent("import { writeSync } from 'node:fs'; process.on('exit', () => writeSync(3, String(process.resourceUsage().maxRSS)));")}`;

function convert(input, output) {
  return new Promise((done, fail) => {
    const start = performance.now();
    const child = spawn(process.execPath, ['--import', REPORT_RSS, cli, input, '-o', output, ...(values.diff ? ['--diff', resolve(values.diff)] : []), ...values.option], { stdio: ['ignore', 'ignore', 'inherit', 'pipe'] });
    let rss = '';
    child.stdio[3].on('data', (chunk) => { rss += chunk; });
    let command = 0;
    child.on('exit', () => { command = performance.now() - start; });
    child.on('close', (code) => {
      if (code === 0) done({ command, rss: Number(rss) / 1024, html: statSync(output).size / MIB });
      else fail(new Error(`the command failed on ${input} with exit code ${code}`));
    });
  });
}

function watchPage() {
  const marks = {};
  window.marks = marks;
  // A message that is sent in a frame arrives after the frame is painted.
  const afterPaint = (run) => requestAnimationFrame(() => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = run;
    port2.postMessage(null);
  });
  const painted = (name) => afterPaint(() => { marks[name] = performance.now(); });
  const label = () => document.querySelector('[data-role="details-panel-label"]')?.textContent ?? '';
  new MutationObserver(() => {
    if (!marks.validating && document.querySelector('#validation[data-state="done"]')) {
      marks.validating = true;
      painted('validated');
    }
    if (!marks.seen && document.querySelector('.tabulator-row .tabulator-cell')) {
      marks.seen = true;
      marks.label = label();
      painted('rows');
    } else if (marks.seen && !marks.answered && label() !== marks.label) {
      marks.answered = true;
      afterPaint(() => {
        marks.usable = performance.now();
        if (marks.validated !== undefined) return;
        const { port1, port2 } = new MessageChannel();
        let last = marks.usable;
        port1.onmessage = () => {
          const now = performance.now();
          marks.block = Math.max(marks.block ?? 0, now - last);
          last = now;
          if (marks.validated === undefined) port2.postMessage(null);
        };
        port2.postMessage(null);
      });
    }
  }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-state'] });
  addEventListener('click', (event) => {
    if (!event.target.closest('[data-role="graph-view"]')) return;
    const start = event.timeStamp;
    const drawn = () => {
      if (document.querySelector('#graph')?.labelBoxes?.().length > 0) afterPaint(() => { marks.graph = performance.now() - start; });
      else requestAnimationFrame(drawn);
    };
    requestAnimationFrame(drawn);
  }, { capture: true });
}

const kibOf = (file, name) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(readFileSync(file, 'utf8'))?.[1]);

async function renderer(browser) {
  if (platform() !== 'linux') return undefined;
  const processes = (await (await browser.newBrowserCDPSession()).send('SystemInfo.getProcessInfo')).processInfo;
  return Math.max(...processes.filter(({ type }) => type === 'renderer').map(({ id }) => kibOf(`/proc/${id}/status`, 'VmHWM') / 1024));
}

async function open(html, packages) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(DEADLINE);
    const errors = [];
    let stop = () => {};
    const failed = new Promise((_done, fail) => { stop = fail; });
    failed.catch(() => {});
    const note = (message) => {
      errors.push(message);
      stop(new Error(message));
    };
    page.on('pageerror', (error) => note(error.message));
    page.on('crash', () => note('the page crashed'));
    const reached = (mark) => Promise.race([failed, page.waitForFunction((name) => window.marks[name], mark)]);
    await page.addInitScript(watchPage);
    await page.goto(pathToFileURL(html).href);
    const refused = page.waitForFunction(() => document.getElementById('app')?.textContent.startsWith('Cannot read the input') && document.getElementById('app').textContent, null, { polling: 250 }).then(async (text) => { throw new Error(await text.jsonValue()); });
    refused.catch(() => {});
    await Promise.race([reached('rows'), refused]);
    if (mode === 'page') {
      const session = await page.context().newCDPSession(page);
      await session.send('HeapProfiler.collectGarbage');
      const heap = (await session.send('Runtime.getHeapUsage')).usedSize / MIB;
      const marks = await page.evaluate(() => ({ ...window.marks, load: performance.getEntriesByType('navigation')[0].loadEventEnd }));
      return { chromium: browser.version(), result: { load: marks.load, rows: marks.rows, heap, renderer: await renderer(browser) } };
    }
    await page.locator('.tabulator-row').first().locator('.tabulator-cell[tabulator-field="c-type"]').click();
    await reached('usable');
    await reached('validated');
    const shown = await page.locator('[data-role="tab"][data-tab="packages"]').textContent();
    const counted = Number(shown.replace(/\D/g, ''));
    const removed = values.diff ? Number((await page.locator('[data-role="show-removed"]').textContent()).replace(/\D/g, '')) : 0;
    if (counted !== packages + removed) throw new Error(`the Packages tab says ${shown}, and the document has ${packages} packages and ${removed} removed ones`);
    const session = await page.context().newCDPSession(page);
    await session.send('HeapProfiler.collectGarbage');
    const heap = (await session.send('Runtime.getHeapUsage')).usedSize / MIB;
    await page.locator('[data-role="graph-view"]').click();
    await Promise.race([reached('graph'), page.getByText('The graph cannot be drawn').first().waitFor().then(() => { throw new Error('the graph cannot be drawn'); })]);
    const marks = await page.evaluate(() => ({ ...window.marks, load: performance.getEntriesByType('navigation')[0].loadEventEnd }));
    const result = { load: marks.load, rows: marks.rows, usable: marks.usable, validated: marks.validated, block: marks.block ?? 0, heap, graph: marks.graph };
    result.renderer = await renderer(browser);
    if (errors.length > 0) throw new Error(errors.join('; '));
    return { chromium: browser.version(), result };
  } finally {
    await browser.close();
  }
}

const UNIT = { command: 'ms', rss: 'MiB', html: 'MiB', load: 'ms', rows: 'ms', usable: 'ms', validated: 'ms', block: 'ms', heap: 'MiB', graph: 'ms', renderer: 'MiB' };
const HEADER = ['measured', 'version', 'commit', 'machine', 'node', 'chromium', 'document', 'elements', 'metric', 'unit', 'median', 'min', 'max', 'runs'];
const machine = `${process.env.GITHUB_ACTIONS ? `GitHub runner ${process.env.ImageOS} ${process.env.ImageVersion}, ` : ''}${cpus()[0]?.model.trim()}, ${cpus().length} threads, ${Math.round(totalmem() / MIB / 1024)} GiB, ${platform()} ${release()} ${arch()}`;
const git = (...args) => execFileSync('git', args, { cwd: tree, encoding: 'utf8' }).trim();
const commit = `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain', '--', 'src', 'schema', 'package-lock.json') === '' ? '' : '+changes'}`;
const { version } = JSON.parse(readFileSync(join(tree, 'package.json'), 'utf8'));
const shown = (value) => (value >= 100 ? value.toFixed(0) : value.toFixed(1));

const scratch = mkdtempSync(join(tmpdir(), 'spdx3tohtml-measure-'));
const rows = [];
try {
  for (const path of mode === 'page' ? [values.page] : positionals) {
    const input = resolve(path);
    const graph = mode === 'page' ? null : JSON.parse(readFileSync(input, 'utf8'))['@graph'];
    const packages = graph?.filter((obj) => gridTabFor(obj) === 'packages').length ?? null;
    const label = `${basename(path)}${values.diff ? ` --diff ${basename(values.diff)}` : ''}${values.option.map((option) => ` ${option}`).join('')}`;
    const samples = [];
    let browser = '';
    for (let run = 0; run < runs; run += 1) {
      const html = mode === 'page' ? input : join(scratch, `${run}.html`);
      const converted = mode === 'page' ? { html: statSync(input).size / MIB } : await convert(input, html);
      const opened = await open(html, packages);
      if (mode === 'convert') rmSync(html);
      browser = opened.chromium;
      samples.push({ ...converted, ...opened.result });
      if (values.samples) appendFileSync(values.samples, `${JSON.stringify({ document: label, path: input, cli, run, ...samples.at(-1) })}\n`);
      console.error(basename(path), `run ${run + 1}/${runs}`, JSON.stringify(samples.at(-1), (_key, value) => (typeof value === 'number' ? Math.round(value * 10) / 10 : value)));
    }
    for (const [metric, unit] of Object.entries(UNIT)) {
      if (samples[0][metric] === undefined) continue;
      const sorted = samples.map((sample) => sample[metric]).sort((a, b) => a - b);
      const median = (sorted[(runs - 1) >> 1] + sorted[runs >> 1]) / 2;
      rows.push([new Date().toISOString().replace(/\.\d+/, ''), version, commit, machine, process.version, browser, label, graph?.length ?? '', metric, unit, shown(median), shown(sorted[0]), shown(sorted.at(-1)), runs].join('\t'));
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
const text = `${rows.join('\n')}\n`;
if (values.record) appendFileSync(values.record, existsSync(values.record) ? text : `${HEADER.join('\t')}\n${text}`);
process.stdout.write(`${HEADER.join('\t')}\n${text}`);
// Without a login, GitHub serves only the annotations of a run, not its log or its artifacts.
if (process.env.GITHUB_ACTIONS) console.log(`::notice title=measurements::${text.trimEnd().replaceAll('%', '%25').replaceAll('\n', '%0A')}`);
