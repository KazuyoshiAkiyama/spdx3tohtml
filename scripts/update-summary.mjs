import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The texts of advisories and of the model must not call people, open links or make markup.
const plain = (text) => String(text ?? '').replace(/[`<>@&[\]|*_#\\]/g, ' ').replace(/:\/\/|www\.|\bGH-/gi, ' ').replace(/\s+/g, ' ').trim();
const packageOf = ({ file, name, from, to }) => `\`${plain(name)}\` ${plain(from)}${to === undefined ? '' : ` to ${plain(to)}`} in \`${plain(file)}\``;

const textOf = ([title, lines]) => [`## ${title}`, '', ...lines.map((line) => `- ${line}`), ''].join('\n');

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

// The title names each kind of problem that waits for the owner, and is empty without one. It holds no text of other people, because it becomes the name of a job.
export function summaryOf({ plan, verdict = {}, needs, pulls = [] }) {
  const { watch, release } = needs;
  const isRed = watch && !['success', 'skipped'].includes(watch.result);
  const needsRelease = watch?.outputs?.passed === 'true' && release?.result !== 'success';
  const failed = Object.entries(needs).filter(([job, { result }]) => job !== 'watch' && (result === 'failure' || result === 'cancelled')).map(([job]) => job);
  const isStopped = ['test', 'rescan', 'publish'].some((job) => failed.includes(job)) || watch?.outputs?.reverted === 'true';
  const judged = (finding) => verdict.findings?.find((entry) => entry.id === finding.id && entry.name === finding.name);
  const findings = plan?.findings ?? [];
  const describe = (finding) => {
    const answer = judged(finding);
    const draft = answer?.justification ? ` Draft of a judgment, which nobody has approved: not affected, \`${plain(answer.justification)}\`.` : '';
    return `${plain(finding.id)} (${plain(finding.severity)}) in \`${plain(finding.name)}\` ${plain(finding.version)}, ${finding.shipped ? 'shipped' : 'not shipped'}: ${plain(finding.title)}.${answer ? ` Model: ${plain(answer.reach)}. ${plain(answer.explanation)}` : ''}${draft}`;
  };
  const held = plan?.held ?? [];
  const open = pulls.filter(({ state }) => state === 'OPEN');
  const waiting = [
    ['An update failed on main', !isRed ? [] : [watch.outputs?.reverted === 'true'
      ? 'CI did not pass on main, and a revert commit took the update back. The scheduled runs push nothing until you start the workflow by hand with dry-run off.'
      : 'The update is on main without a passed CI, and it was not taken back. Look at main now. If package.json has a version without a tag, no later fix makes a release until you tag that version or take it back.']],
    [`Failed job: ${failed.join(' and ')}`, failed.map((job) => `The job \`${job}\` failed. ${['publish', 'release', 'triage'].includes(job) ? 'Its log says why.' : 'Nothing went to main.'}`)],
    ['No draft of the model', verdict.unavailable ? [`${plain(verdict.unavailable)}. Only the drafts for the vulnerabilities below are missing. No update waits for the model.`] : []],
    ['Vulnerabilities without an update', findings.filter((finding) => finding.isLeft).map(describe)],
    ['Vulnerabilities whose update was stopped', isStopped ? findings.filter((finding) => !finding.isLeft).map(describe) : []],
    ['A fix needs a release', !needsRelease ? [] : (plan?.updates ?? []).filter((update) => update.shipped && update.fixes.length > 0)
      .map((update) => `${packageOf(update)} fixes ${update.fixes.map(plain).join(', ')} in a shipped package. The fix is on main, and the workflow did not release it.`)],
    ['Updates without a pull request yet', held.filter((update) => !update.isNew && !pullOf(update, pulls)).map((update) => `${packageOf(update)}, ${update.shipped ? 'shipped' : 'not shipped'}: ${plain(update.reason)}.`)],
  ].filter(([, lines]) => lines.length > 0);
  const linked = held.flatMap((update) => {
    const pull = pullOf(update, open);
    return pull ? [`#${pull.number}: ${packageOf(update)}.`] : [];
  });
  const title = waiting.length === 0 ? '' : `Action needed: ${waiting.map(([kind]) => kind).join('; ')}`;
  return { title, text: [...(title ? [`# ${title}\n`] : []), ...[...waiting, ...(linked.length > 0 ? [['Pull requests', linked]] : [])].map(textOf)].join('\n') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const read = (name) => (existsSync(`${process.argv[2]}/${name}`) ? JSON.parse(readFileSync(`${process.argv[2]}/${name}`, 'utf8')) : undefined);
  const { title, text } = summaryOf({ plan: read('plan.json'), verdict: read('verdict.json'), needs: JSON.parse(process.env.NEEDS), pulls: JSON.parse(process.env.PULLS) });
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  appendFileSync(process.env.GITHUB_OUTPUT, `title=${title}\n`);
}
