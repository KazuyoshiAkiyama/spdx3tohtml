import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';

export function smokeSteps(workflow) {
  const steps = load(workflow).jobs['browser-smoke'].steps.filter((step) => step.run !== undefined);
  const build = steps.findIndex((step) => step.run.trim() === 'npm run build');
  if (build < 0) throw new Error('the job browser-smoke of .github/workflows/ci.yml has no step "npm run build"');
  return steps.slice(build).map((step) => ({ name: step.name ?? step.run.trim(), run: step.run }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const temp = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'ci-smoke-'));
  console.log(`RUNNER_TEMP=${temp}`);
  for (const step of smokeSteps(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'))) {
    console.log(`== ${step.name}`);
    const { status } = spawnSync('bash', ['-eo', 'pipefail', '-c', step.run], { cwd: root, stdio: 'inherit', env: { ...process.env, RUNNER_TEMP: temp } });
    if (status !== 0) {
      console.error(`CI SMOKE FAIL: ${step.name}`);
      process.exit(1);
    }
  }
  console.log('CI SMOKE OK');
}
