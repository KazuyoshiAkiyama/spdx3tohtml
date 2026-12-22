// Compares the page speed of this checkout with a base checkout, such as main, on small and real documents.
// Usage: node scripts/speed-gate.mjs --base <checkout> [--runs <n>] [--samples <file.jsonl>] [document.json]...
// Both checkouts must be built. Each run converts and opens every document once with each build, in alternating order,
// with scripts/measure.mjs of this checkout, so both builds meet the same load.
// A metric fails when the median of this checkout is above the median of the base by more than 5 %
// and by more than the larger interquartile range of the two. The exit code is 1 when one fails.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { values, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: 'string' }, runs: { type: 'string', default: '9' }, samples: { type: 'string' } } });
const runs = Number(values.runs);
if (values.base === undefined || !(Number.isInteger(runs) && runs >= 1)) {
  console.error('usage: node scripts/speed-gate.mjs --base <checkout> [--runs <n>] [--samples <file.jsonl>] [document.json]...');
  process.exit(2);
}

const METRICS = ['rows', 'usable', 'validated', 'heap', 'html'];
const scratch = mkdtempSync(join(tmpdir(), 'spdx3tohtml-gate-'));
const external = (path) => join(root, 'fixtures', 'external', path);
const large = join(scratch, 'large-10000.json');
const documents = positionals.length > 0 ? positionals.map((path) => resolve(path)) : [
  external('sbom-tool/manifest.spdx.json'),
  external('windows/windows-11.spdx3.json'),
  external('yocto/core-image-minimal-qemux86-64.rootfs-20261115011236.spdx.json'),
  external('syft/ubuntu-24.04-linux-amd64.spdx3.jsonld'),
  external('agl/agl-ivi-demo-flutter-qemux86-64-20261213034422.spdx.json'),
  join(root, 'fixtures', 'rich-sample.spdx.json'),
  large,
];
const builds = { base: join(resolve(values.base), 'dist', 'cli.js'), branch: join(root, 'dist', 'cli.js') };
const samples = values.samples ? resolve(values.samples) : join(scratch, 'samples.jsonl');

function node(...args) {
  const { status } = spawnSync(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  if (status !== 0) throw new Error(`node ${args.join(' ')} exited with ${status}`);
}

const load = () => loadavg().map((value) => value.toFixed(1)).join(' ');
try {
  if (documents.includes(large)) node(join(root, 'scripts', 'gen-large-fixture.mjs'), large, '10000');
  const missing = documents.find((path) => !existsSync(path));
  if (missing !== undefined) throw new Error(`${missing} is missing: run node scripts/fetch-samples.mjs`);
  console.log(`load average before: ${load()}`);
  for (let run = 0; run < runs; run += 1) {
    for (const document of documents) {
      const order = run % 2 === 0 ? ['base', 'branch'] : ['branch', 'base'];
      for (const side of order) node(join(root, 'scripts', 'measure.mjs'), '--runs', '1', '--samples', samples, '--cli', builds[side], document);
    }
    console.log(`run ${run + 1}/${runs} done, load average ${load()}`);
  }
  const rows = readFileSync(samples, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const quartiles = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q) => {
      const position = (sorted.length - 1) * q;
      const low = Math.floor(position);
      return sorted[low] + (sorted[Math.ceil(position)] - sorted[low]) * (position - low);
    };
    return { median: at(0.5), iqr: at(0.75) - at(0.25) };
  };
  let failed = 0;
  console.log(['document', 'metric', 'base median', 'branch median', 'change', 'larger IQR', 'verdict'].join('\t'));
  for (const document of documents.map((path) => basename(path))) {
    for (const metric of METRICS) {
      const of = (side) => quartiles(rows.filter((row) => row.document === document && row.cli === builds[side]).map((row) => row[metric]));
      const base = of('base');
      const branch = of('branch');
      const slower = branch.median > base.median * 1.05 && branch.median - base.median > Math.max(base.iqr, branch.iqr);
      if (slower) failed += 1;
      console.log([document, metric, base.median.toFixed(1), branch.median.toFixed(1), `${((branch.median / base.median - 1) * 100).toFixed(1)} %`, Math.max(base.iqr, branch.iqr).toFixed(1), slower ? 'FAIL' : 'pass'].join('\t'));
    }
  }
  console.log(`load average after: ${load()}`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
