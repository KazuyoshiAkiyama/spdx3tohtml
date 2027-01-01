// Prints the SHA-256 of what the command writes, for a comparison between operating systems and Node.js versions. Run it in the folder of the input files.
// Usage: node same-pages.mjs <cli.js>
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const RUNS = [
  ['yocto-like-sample.spdx.json'],
  ['yocto-like-sample.spdx.json', '--title', 'A title', '--icon', 's-bomb-icon.png', '--theme', 'nord', '--lang', 'ja', '--view', 'table', '--edit', 'off', '--config', 'licence-review.yaml', '--vex', 'vendor.openvex.json'],
  ['after.spdx.json', '--diff', 'before.spdx.json'],
  ['--adapter', 'adapter-sample.js', '--adapter-connect', 'self'],
  ['rehash', 'yocto-like-sample.spdx.json'],
];
for (const argv of RUNS) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [process.argv[2], ...argv, '-o', '-'], { maxBuffer: 1 << 28 });
  if (status !== 0 || stdout.length === 0) throw new Error(`${argv.join(' ')}: exit ${status}\n${stderr}`);
  console.log(createHash('sha256').update(stdout).digest('hex'), argv.join(' '));
}
