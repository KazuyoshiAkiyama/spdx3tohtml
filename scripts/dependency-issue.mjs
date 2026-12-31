import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The texts of advisories and of the model must not call people, open links or make markup.
const plain = (text) => String(text ?? '').replace(/[`<>@&[\]|*_#\\]/g, ' ').replace(/:\/\/|www\.|\bGH-/gi, ' ').replace(/\s+/g, ' ').trim();
const packageOf = ({ file, name, from, to }) => `\`${plain(name)}\` ${plain(from)}${to === undefined ? '' : ` to ${plain(to)}`} in \`${plain(file)}\``;

function section(title, lines) {
  return lines.length === 0 ? [] : [`## ${title}`, '', ...lines.map((line) => `- ${line}`), ''];
}

// The pull request of Dependabot for a held update. Its title names the packages, and the folder unless that is the root.
// A closed one is the answer of the owner for its version only.
function pullOf({ file, name, to }, pulls) {
  const isFor = (versions) => versions.some((line) => line.replace(/\W+$/, '').endsWith(` to ${to}`));
  const folder = `/${file.split('/').slice(0, -1).join('/')}`;
  return pulls.find(({ title, state, versions }) => {
    const words = title.split(/[ ,]+/);
    return words.includes(name) && (state === 'OPEN' || isFor(versions)) && (folder === '/' ? !words.at(-1).startsWith('/') : words.at(-1) === folder);
  });
}

export function pullsText({ plan, pulls = [] }) {
  return (plan?.held ?? []).flatMap((update) => {
    const pull = pullOf(update, pulls.filter(({ state }) => state === 'OPEN'));
    return pull ? [`- #${pull.number}: ${packageOf(update)}.\n`] : [];
  }).join('');
}

// The text of the issue, or an empty text when the owner has nothing to do.
export function issueText({ plan, verdict = {}, needs, pulls = [], isOpen = false }) {
  const failed = Object.entries(needs).filter(([job, { result }]) => job !== 'watch' && ( result === 'failure' || result === 'cancelled')).map(([job]) => job);
  const judged = (finding) => verdict.findings?.find((entry) => entry.id === finding.id && entry.name === finding.name);
  const lines = [
    ...section('A job failed', failed.map((job) => `The job \`${job}\` failed. ${['publish', 'release'].includes(job) ? 'Its log says why.' : 'Nothing went to main.'}`)),
    ...section('The model stopped the update', plan && verdict.proceed === false ? [plain(verdict.reason)] : []),
    ...section('No verdict of the model', verdict.unavailable ? [`${plain(verdict.unavailable)}. A run that fixes a vulnerability pushes nothing until the model answers.`] : []),
    ...section('Vulnerabilities without an update', (plan?.findings ?? []).filter((finding) => finding.isLeft).map((finding) => {
      const answer = judged(finding);
      const draft = answer?.justification ? ` Draft of a judgment, which nobody has approved: not affected, \`${plain(answer.justification)}\`.` : '';
      return `${plain(finding.id)} (${plain(finding.severity)}) in \`${plain(finding.name)}\` ${plain(finding.version)}, ${finding.shipped ? 'shipped' : 'not shipped'}: ${plain(finding.title)}.${answer ? ` Model: ${plain(answer.reach)}. ${plain(answer.explanation)}` : ''}${draft}`;
    })),
    ...section('Updates without a pull request yet', (plan?.held ?? []).filter((update) => (isOpen || !update.isNew) && !pullOf(update, pulls)).map((update) => `${packageOf(update)}, ${update.shipped ? 'shipped' : 'not shipped'}: ${plain(update.reason)}.`)),
  ];
  if (lines.length === 0) return '';
  const open = pullsText({ plan, pulls });
  return ['The workflow **Dependency update** writes this issue, and replaces the text when the state changes.', '', ...lines, ...(open ? ['## Pull requests', '', open] : [])].join('\n');
}

// These two have issues of their own, which only the owner closes, because the next run no longer sees their reason.
export function releaseText({ plan, needs }) {
  if (needs.watch?.outputs?.passed !== 'true' || needs.release?.result === 'success') return '';
  return plan.updates.filter((update) => update.shipped && update.fixes.length > 0).map((update) => `- ${packageOf(update)} fixes ${update.fixes.map(plain).join(', ')} in a shipped package. The fix is on main, and not on npm. Close this issue after the release.`).map((line) => `${line}\n`).join('');
}

export function redMainText({ needs }) {
  if (!needs.watch || ['success', 'skipped'].includes(needs.watch.result)) return '';
  return needs.watch.outputs?.reverted === 'true'
    ? 'CI did not pass on main, and a revert commit took the update back. The scheduled runs push nothing until you start the workflow by hand with dry-run off.\n'
    : 'The update is on main without a passed CI, and it was not taken back. Look at main now. If package.json has a version without a tag, no later fix makes a release until you tag that version or take it back.\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [kind, folder] = process.argv.slice(2);
  const read = (name) => (existsSync(`${folder}/${name}`) ? JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')) : undefined);
  const state = { plan: read('plan.json'), verdict: read('verdict.json'), needs: JSON.parse(process.env.NEEDS), pulls: JSON.parse(process.env.PULLS ?? '[]'), isOpen: Boolean(process.env.ISSUE) };
  process.stdout.write({ state: issueText, pulls: pullsText, release: releaseText, 'red-main': redMainText }[kind](state));
}
