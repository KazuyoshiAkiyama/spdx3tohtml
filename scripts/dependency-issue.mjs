import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The texts of advisories and of the model must not call people, open links or make markup.
const plain = (text) => String(text ?? '').replace(/[`<>@&[\]|*_#\\]/g, ' ').replace(/:\/\/|www\.|\bGH-/gi, ' ').replace(/\s+/g, ' ').trim();
const packageOf = ({ file, name, from, to }) => `\`${plain(name)}\` ${plain(from)}${to === undefined ? '' : ` to ${plain(to)}`} in \`${plain(file)}\``;

function section(title, lines) {
  return lines.length === 0 ? [] : [`## ${title}`, '', ...lines.map((line) => `- ${line}`), ''];
}

// The text of the issue, or an empty text when the owner has nothing to do.
export function issueText({ plan, verdict = {}, needs }) {
  const failed = Object.entries(needs).filter(([job, { result }]) => job !== 'watch' && ( result === 'failure' || result === 'cancelled')).map(([job]) => job);
  const judged = (finding) => verdict.findings?.find((entry) => entry.id === finding.id && entry.name === finding.name);
  const lines = [
    ...section('A job failed', failed.map((job) => `The job \`${job}\` failed. ${job === 'publish' ? 'Its log says why.' : 'Nothing went to main.'}`)),
    ...section('The model stopped the update', plan && verdict.proceed === false ? [plain(verdict.reason)] : []),
    ...section('No verdict of the model', verdict.unavailable ? [`${plain(verdict.unavailable)}. A run that fixes a vulnerability pushes nothing until the model answers.`] : []),
    ...section('Vulnerabilities without an update', (plan?.findings ?? []).filter((finding) => finding.isLeft).map((finding) => {
      const answer = judged(finding);
      const draft = answer?.justification ? ` Draft of a judgment, which nobody has approved: not affected, \`${plain(answer.justification)}\`.` : '';
      return `${plain(finding.id)} (${plain(finding.severity)}) in \`${plain(finding.name)}\` ${plain(finding.version)}, ${finding.shipped ? 'shipped' : 'not shipped'}: ${plain(finding.title)}.${answer ? ` Model: ${plain(answer.reach)}. ${plain(answer.explanation)}` : ''}${draft}`;
    })),
    ...section('Updates that wait for you', (plan?.held ?? []).map((update) => `${packageOf(update)}, ${update.shipped ? 'shipped' : 'not shipped'}: ${plain(update.reason)}.`)),
  ];
  return lines.length === 0 ? '' : ['The workflow **Dependency update** writes this issue, and replaces the text when the state changes.', '', ...lines].join('\n');
}

// These two have issues of their own, which only the owner closes, because the next run no longer sees their reason.
export function releaseText({ plan, needs }) {
  if (needs.watch?.outputs?.passed !== 'true') return '';
  return plan.updates.filter((update) => update.shipped && update.fixes.length > 0).map((update) => `- ${packageOf(update)} fixes ${update.fixes.map(plain).join(', ')} in a shipped package. The fix is on main, and not on npm. Close this issue after the release.`).map((line) => `${line}\n`).join('');
}

export function redMainText({ needs }) {
  if (!needs.watch || ['success', 'skipped'].includes(needs.watch.result)) return '';
  return needs.watch.outputs?.reverted === 'true'
    ? 'CI did not pass on main, and a revert commit took the update back. The scheduled runs push nothing until you start the workflow by hand with dry-run off.\n'
    : 'The update is on main without a passed CI, and it was not taken back. Look at main now.\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [kind, folder] = process.argv.slice(2);
  const read = (name) => (existsSync(`${folder}/${name}`) ? JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')) : undefined);
  const state = { plan: read('plan.json'), verdict: read('verdict.json'), needs: JSON.parse(process.env.NEEDS) };
  process.stdout.write({ state: issueText, release: releaseText, 'red-main': redMainText }[kind](state));
}
