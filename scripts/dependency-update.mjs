import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The files that an automated commit may change: the lock files, and what a build derives from the versions.
export const LOCK_FILES = ['package-lock.json', 'scripts/browser/package-lock.json', 'kernel/Cargo.lock'];
export const DERIVED_FILES = ['THIRD-PARTY.md', 'test/golden/examples.sha256'];
export const RELEASE_FILES = ['package.json', 'src/model/version.ts', 'CHANGELOG.md'];
const DAYS_BEFORE_USE = 3;
// Dependabot opens a pull request for a held version before this age.
const DAYS_BEFORE_NOTICE = 7;
const TOO_YOUNG = `is younger than ${DAYS_BEFORE_USE} days`;
const OLDER = 'goes back to an older version';

export function kindOf(from, to) {
  const [old, next] = [from, to].map((version) => /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number));
  if (!old || !next) return 'major';
  const at = old.findIndex((part, index) => part !== next[index]);
  if (at < 0 || next[at] < old[at]) return 'older';
  // Below 1.0.0, the second number says that something breaks.
  return at === 0 || (at === 1 && old[0] === 0) ? 'major' : at === 1 ? 'minor' : 'patch';
}

// Why a change waits for the owner, or undefined when it may go to main without one.
export function whyHeld({ from, to, shipped, fixes }) {
  if (from === undefined) return 'adds a package';
  if (to === undefined) return undefined;
  const kind = kindOf(from, to);
  if (kind === 'older') return OLDER;
  if (kind === 'major') return 'is a major update';
  if (kind === 'minor' && shipped && fixes.length === 0) return 'is a minor update of a shipped package, and fixes no vulnerability';
  return undefined;
}

export function shippedNames(thirdParty) {
  return new Set([...thirdParty.split('\n## Licenses of the dependencies\n')[0].matchAll(/^### (.+) \S+$/gm)].map((match) => match[1]));
}

// Cargo locks one version of a crate for each compatible range, so the range is a part of the key.
export function versionsOf(file, text) {
  if (file.endsWith('Cargo.lock')) return new Map([...text.matchAll(/name = "(.+)"\nversion = "(.+)"\nsource/g)].map(([, name, version]) => [`${name} ${/^0\.\d+|^\d+/.exec(version)[0]}`, { name, version }]));
  return new Map(Object.entries(JSON.parse(text).packages).filter(([path]) => path !== '').map(([path, { version }]) => [path, { name: path.split('node_modules/').at(-1), version }]));
}

export function changesOf(file, before, after) {
  const [old, next] = [versionsOf(file, before), versionsOf(file, after)];
  return [...new Set([...old.keys(), ...next.keys()])].map((path) => ({ file, name: (next.get(path) ?? old.get(path)).name, from: old.get(path)?.version, to: next.get(path)?.version })).filter(({ from, to }) => from !== to);
}

export const notAllowed = (files, isRelease = false) => files.filter((file) => ![...LOCK_FILES, ...DERIVED_FILES, ...(isRelease ? RELEASE_FILES : [])].includes(file));

export function withRelease(changelog, version, date, updates) {
  const [intro, ...entries] = changelog.split(/^(?=## )/m);
  const waiting = entries[0]?.startsWith('## Unreleased\n') ? entries.shift().slice('## Unreleased\n'.length).trim() : '';
  const lines = updates.map(({ name, from, to, fixes }) => `- \`${name}\` ${from}, which is a part of the package, ${to === undefined ? 'is removed' : `is updated to ${to}`}. This fixes ${fixes.join(', ')}.\n`).join('');
  const title = waiting.split(/^### /m).at(-1).startsWith('Security\n') ? '\n' : `${waiting && '\n\n'}### Security\n\n`;
  return [intro, `## ${version} - ${date}\n\n${waiting}${title}${lines}\n`, ...entries].join('');
}

const run = (command, args, cwd = '.') => execFileSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });

function scan(shipped) {
  const report = JSON.parse(run('trivy', ['fs', '--scanners', 'vuln', '--include-dev-deps', '--quiet', '--format', 'json', '--skip-dirs', '**/node_modules', '--skip-dirs', 'kernel/target', '--skip-dirs', 'fixtures', '.']));
  const seen = (report.Results ?? []).map((result) => result.Target);
  const missing = LOCK_FILES.filter((file) => !seen.includes(file));
  if (missing.length > 0) throw new Error(`Trivy did not read ${missing.join(', ')}`);
  return report.Results.flatMap((result) => (result.Vulnerabilities ?? []).map((entry) => ({
    file: result.Target, id: entry.VulnerabilityID, name: entry.PkgName, version: entry.InstalledVersion, fixed: entry.FixedVersion ?? '', severity: entry.Severity,
    title: entry.Title ?? '', description: entry.Description ?? '', shipped: result.Target !== 'scripts/browser/package-lock.json' && shipped.has(entry.PkgName),
  })));
}

const isSame = (a) => (b) => a.file === b.file && a.id === b.id && a.name === b.name;

async function isOldEnough({ file, name, to }, limit) {
  if (!file.endsWith('Cargo.lock')) return JSON.parse(run('npm', ['view', name, 'time', '--json']))[to] <= limit;
  const response = await fetch(`https://crates.io/api/v1/crates/${name}/${to}`, { headers: { 'user-agent': 'dependency-update' } });
  if (!response.ok) throw new Error(`crates.io answered ${response.status} for ${name} ${to}`);
  return (await response.json()).version.created_at <= limit;
}

// Updates one package of a lock file, or all when it gets no name.
function update(file, limit, name) {
  const folder = join(file, '..');
  const names = name === undefined ? [] : [name];
  if (file.endsWith('Cargo.lock')) run('cargo', ['update', '--quiet', ...names], folder);
  else run('npm', ['update', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund', ...(limit === undefined ? [] : [`--before=${limit}`]), ...names], folder);
}

const countOf = (findings, finding) => findings.filter(isSame(finding)).length;

// The result of one update, with the reasons why it must wait. The lock file stays as it was.
async function attempt(file, shipped, known, limit, name, before) {
  const first = readFileSync(file, 'utf8');
  update(file, before, name);
  const text = readFileSync(file, 'utf8');
  const left = scan(shipped);
  writeFileSync(file, first);
  const changes = changesOf(file, first, text).map((change) => ({
    ...change,
    shipped: file !== 'scripts/browser/package-lock.json' && shipped.has(change.name),
    fixes: known.filter((finding) => finding.file === file && finding.name === change.name && finding.version === change.from && !left.some(isSame(finding))).map((finding) => finding.id),
  }));
  const reasons = changes.flatMap((change) => whyHeld(change) ?? []);
  for (const finding of left) if (countOf(left, finding) > countOf(known, finding)) reasons.push(`brings ${finding.id} in ${finding.name} ${finding.version}`);
  for (const change of changes) if (change.to !== undefined && change.fixes.length === 0 && !(await isOldEnough(change, limit))) reasons.push(TOO_YOUNG);
  return { text, left, changes, reasons };
}

async function updateFile(file, shipped, limit, findings) {
  const first = readFileSync(file, 'utf8');
  update(file, limit);
  const moved = changesOf(file, first, readFileSync(file, 'utf8')).filter(({ from, to }) => from !== undefined && to !== undefined).map(({ name, from }) => ({ name, version: from }));
  writeFileSync(file, first);
  // Cargo needs the version when it locks two versions of one crate.
  const targets = new Map([...findings.filter((finding) => finding.file === file), ...moved].map(({ name, version }) => [file.endsWith('Cargo.lock') ? `${name}@${version}` : name, { name, version }]));
  const updates = [];
  const held = [];
  let known = findings;
  // One package at a time, so that one that must wait does not hold the others.
  for (const [target, { name, version }] of targets) {
    if (![...versionsOf(file, readFileSync(file, 'utf8')).values()].some((entry) => entry.name === name && (entry.version === version || target === name))) continue;
    const isVulnerable = ({ left }) => left.some((finding) => finding.file === file && finding.name === name);
    const tried = [await attempt(file, shipped, known, limit, target, limit)];
    // A young version is worth a try only for a vulnerability that no older version fixes.
    if (isVulnerable(tried[0])) tried.push(await attempt(file, shipped, known, limit, target));
    const [best] = tried.filter(({ reasons }) => reasons.length === 0).sort((a, b) => a.left.length - b.left.length);
    if (best) {
      writeFileSync(file, best.text);
      updates.push(...best.changes);
      known = best.left;
    }
    const { changes, reasons } = tried.at(-1);
    if (!best?.changes.length && (tried.length > 1 ? reasons.length > 0 : reasons.some((reason) => reason !== OLDER && reason !== TOO_YOUNG))) {
      held.push({ ...(changes.find((change) => change.name === name) ?? { file, name, from: version }), reason: [...new Set(reasons)].join(', ') });
    }
  }
  return { updates, held, known };
}

// The newest versions that package.json does not allow.
async function outsideRange(file, shipped, limit) {
  const locked = versionsOf(file, readFileSync(file, 'utf8'));
  const { dependencies = {}, devDependencies = {} } = JSON.parse(readFileSync(join(file, '..', 'package.json'), 'utf8'));
  const outside = Object.keys({ ...dependencies, ...devDependencies }).flatMap((name) => {
    const from = locked.get(`node_modules/${name}`).version;
    const to = run('npm', ['view', name, 'version']).trim();
    return kindOf(from, to) === 'major' || (from !== to && file.startsWith('scripts/browser/')) ? [{ file, name, from, to, shipped: shipped.has(name), reason: 'is outside the range of package.json' }] : [];
  });
  const isOld = await Promise.all(outside.map((change) => isOldEnough(change, limit)));
  return outside.filter((_, index) => isOld[index]);
}

function prepareRelease(updates, left) {
  const fixes = updates.filter((update) => update.shipped && update.fixes.length > 0);
  if (fixes.length === 0 || left.some((finding) => finding.shipped)) return undefined;
  const old = JSON.parse(readFileSync('package.json', 'utf8')).version;
  try {
    // The workflow Release runs the same audit, but only after main and the tag have the version.
    run('npm', ['audit', '--package-lock-only', '--audit-level=high']);
  } catch {
    return undefined;
  }
  // Somebody prepares another release.
  if (run('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*']).trim() !== `v${old}`) return undefined;
  const version = old.replace(/\d+$/, (patch) => Number(patch) + 1);
  const edit = (file, change) => writeFileSync(file, change(readFileSync(file, 'utf8')));
  edit('package.json', (text) => text.replace(`"version": "${old}"`, `"version": "${version}"`));
  edit('src/model/version.ts', (text) => text.replace(`'${old}'`, `'${version}'`));
  edit('package-lock.json', (text) => {
    const lock = JSON.parse(text);
    lock.version = lock.packages[''].version = version;
    return `${JSON.stringify(lock, null, 2)}\n`;
  });
  edit('CHANGELOG.md', (text) => withRelease(text, version, new Date().toISOString().slice(0, 10), fixes));
  return version;
}

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

async function plan(output) {
  const shipped = shippedNames(readFileSync('THIRD-PARTY.md', 'utf8'));
  const limit = daysAgo(DAYS_BEFORE_USE);
  const findings = scan(shipped);
  const parts = [];
  for (const file of LOCK_FILES) parts.push(await updateFile(file, shipped, limit, parts.at(-1)?.known ?? findings));
  const updates = parts.flatMap((part) => part.updates);
  const held = [...parts.flatMap((part) => part.held), ...await outsideRange('package-lock.json', shipped, limit), ...await outsideRange('scripts/browser/package-lock.json', shipped, limit)];
  for (const change of held) change.isNew = change.to !== undefined && !(await isOldEnough(change, daysAgo(DAYS_BEFORE_NOTICE)));
  const left = parts.at(-1).known;
  const release = prepareRelease(updates, left);
  writeFileSync(output, JSON.stringify({ release, findings: findings.map((finding) => ({ ...finding, isLeft: left.some(isSame(finding)) })), updates, held }, null, 1));
  console.log(`${findings.length} vulnerabilities, ${updates.length} updates, ${held.length} held, ${release ? `release ${release}` : 'no release'}`);
}

// Stops an update that does not fix what its plan says.
function rescan(input) {
  const fixed = JSON.parse(readFileSync(input, 'utf8')).findings.filter((finding) => !finding.isLeft);
  const found = scan(new Set());
  const still = fixed.filter((finding) => found.some(isSame(finding)));
  if (still.length > 0) {
    console.error(`The update does not fix ${still.map(({ id, name, file }) => `${id} in ${name} of ${file}`).join(', ')}`);
    process.exit(1);
  }
  console.log(`${fixed.length} vulnerabilities are gone`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === 'plan' && rest.length === 1) await plan(rest[0]);
  else if (mode === 'rescan' && rest.length === 1) rescan(rest[0]);
  else if (mode === 'check' && (rest.length === 0 || rest.join() === 'release')) {
    const files = run('git', ['status', '--porcelain', '--untracked-files=all']).split('\n').filter(Boolean).map((line) => line.slice(3));
    const wrong = notAllowed(files, rest.length > 0);
    if (wrong.length > 0) {
      console.error(`An automated commit must not change ${wrong.join(', ')}`);
      process.exit(1);
    }
    // This list decides which updates wait for the owner.
    const [before, after] = [run('git', ['show', 'HEAD:THIRD-PARTY.md']), readFileSync('THIRD-PARTY.md', 'utf8')].map((text) => [...shippedNames(text)].join('\n'));
    if (before !== after) {
      console.error('An automated commit must not change which packages THIRD-PARTY.md lists as shipped');
      process.exit(1);
    }
    console.log(`changed: ${files.join(', ')}`);
  } else {
    console.error('usage: node scripts/dependency-update.mjs plan OUTPUT.json | rescan PLAN.json | check [release]');
    process.exit(2);
  }
}
