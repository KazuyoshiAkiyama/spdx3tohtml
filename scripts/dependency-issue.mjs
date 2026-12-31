import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The texts of advisories and of the model must not call people, open links or make markup.
const plain = (text) => String(text ?? '').replace(/[`<>@[\]|*_#\\]/g, ' ').replace(/:\/\//g, ' ').replace(/\s+/g, ' ').trim();
const packageOf = ({ file, name, from, to }) => `\`${plain(name)}\` ${plain(from)}${to === undefined ? '' : ` to ${plain(to)}`} in \`${file}\``;

function section(title, lines) {
  return lines.length === 0 ? [] : [`## ${title}`, '', ...lines.map((line) => `- ${line}`), ''];
}

// The text of the issue, or an empty text when the owner has nothing to do.
export function issueText({ plan, verdict = {}, needs }) {
  const failed = Object.entries(needs).filter(([, { result }]) => result === 'failure' || result === 'cancelled').map(([job]) => job);
  const judged = (finding) => verdict.findings?.find((entry) => entry.id === finding.id && entry.name === finding.name);
  const needsRelease = needs.publish?.outputs?.published === 'true' ? (plan?.updates ?? []).filter((update) => update.shipped && update.fixes.length > 0) : [];
  const lines = [
    ...section('A job failed', failed.map((job) => `The job \`${job}\` failed. ${job === 'publish' ? 'If CI failed on main, the job took the update back with a revert commit. Its log says so.' : 'Nothing went to main.'}`)),
    ...section('The model stopped the update', plan && verdict.proceed === false ? [plain(verdict.reason)] : []),
    ...section('No verdict of the model', verdict.unavailable ? [`${plain(verdict.unavailable)}. A run that fixes a vulnerability pushes nothing until the model answers.`] : []),
    ...section('A release is needed', needsRelease.map((update) => `${packageOf(update)} fixes ${update.fixes.map(plain).join(', ')} in a shipped package. The fix is on main, and not on npm.`)),
    ...section('Vulnerabilities without an update', (plan?.findings ?? []).filter((finding) => finding.isLeft).map((finding) => {
      const answer = judged(finding);
      const draft = answer?.justification ? ` Draft of a judgment, which nobody has approved: not affected, \`${plain(answer.justification)}\`.` : '';
      return `${plain(finding.id)} (${plain(finding.severity)}) in \`${plain(finding.name)}\` ${plain(finding.version)}, ${finding.shipped ? 'shipped' : 'not shipped'}: ${plain(finding.title)}.${answer ? ` Model: ${plain(answer.reach)}. ${plain(answer.explanation)}` : ''}${draft}`;
    })),
    ...section('Updates that wait for you', (plan?.held ?? []).map((update) => `${packageOf(update)}, ${update.shipped ? 'shipped' : 'not shipped'}: ${plain(update.reason)}.`)),
  ];
  return lines.length === 0 ? '' : ['The workflow **Dependency update** writes this issue, and replaces the text when the state changes.', '', ...lines].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder] = process.argv.slice(2);
  const read = (name) => (existsSync(`${folder}/${name}`) ? JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')) : undefined);
  process.stdout.write(issueText({ plan: read('plan.json'), verdict: read('verdict.json'), needs: JSON.parse(process.env.NEEDS) }));
}
