import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { readManifest, smokeSelected } from './tests.mjs';

export function smokeSteps(workflow) {
  const steps = load(workflow).jobs['browser-smoke'].steps.filter((step) => step.run !== undefined);
  const build = steps.findIndex((step) => step.run.trim() === 'npm run build');
  if (build < 0) throw new Error('the job browser-smoke of .github/workflows/ci.yml has no step "npm run build"');
  return steps.slice(build).map((step) => {
    if (!step.name) throw new Error(`the step "${step.run.trim()}" of the job browser-smoke has no name, which test/manifest.json needs as its key`);
    return { name: step.name, run: step.run };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const args = process.argv.slice(2);
  const at = args.indexOf('--only');
  const only = at < 0 ? undefined : args.slice(at + 1);
  const manifest = readManifest();
  const unknown = (only ?? []).filter((category) => !(category in manifest.categories));
  if (only?.length === 0 || unknown.length > 0) {
    console.error(`--only takes one or more categories of test/manifest.json: ${Object.keys(manifest.categories).join(' ')}. Unknown: ${unknown.join(' ') || 'none'}`);
    process.exit(2);
  }
  const chosen = only && smokeSelected(manifest, only);
  const given = (at < 0 ? args : args.slice(0, at))[0];
  const temp = given ?? mkdtempSync(join(tmpdir(), 'ci-smoke-'));
  console.log(`RUNNER_TEMP=${temp}`);
  for (const step of smokeSteps(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'))) {
    if (chosen && !chosen.includes(step.name)) {
      console.log(`== skipped, not in ${only.join(' ')}: ${step.name}`);
      continue;
    }
    console.log(`== ${step.name}`);
    const { status } = spawnSync('bash', ['-eo', 'pipefail', '-c', step.run], { cwd: root, stdio: 'inherit', env: { ...process.env, RUNNER_TEMP: temp } });
    if (status !== 0) {
      console.error(`CI SMOKE FAIL: ${step.name}`);
      process.exit(1);
    }
  }
  // A failed run keeps the folder, whose pages and screenshots show the failure.
  if (given === undefined) rmSync(temp, { recursive: true, force: true });
  console.log('CI SMOKE OK');
}
