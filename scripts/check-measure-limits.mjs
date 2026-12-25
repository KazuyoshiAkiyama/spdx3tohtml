import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function readRows(text) {
  const [header, ...lines] = text.trimEnd().split('\n').map((line) => line.split('\t'));
  return lines.map((fields) => Object.fromEntries(header.map((name, i) => [name, fields[i]])));
}

function overLimits(rows, limits) {
  return limits.flatMap(({ document, metric, unit, baseline, limit }) => {
    const row = rows.find((r) => r.document === document && r.metric === metric);
    const what = `${document}, ${metric}`;
    if (row === undefined) return [`${what}: not measured, so it cannot be judged against its ceiling of ${limit} ${unit}.`];
    if (Number(row.median) <= limit) return [];
    return [`${what}: measured ${row.median} ${unit}, over the ceiling of ${limit} ${unit} (2 x the CI baseline of ${baseline} ${unit}). Make it faster, or ask the owner to raise the ceiling (open question 36 of docs/roadmap-v1.md).`];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) {
    console.error('usage: node scripts/check-measure-limits.mjs <measurements.tsv>');
    process.exit(2);
  }
  const limits = JSON.parse(readFileSync(new URL('./measure-limits.json', import.meta.url), 'utf8'));
  const messages = overLimits(readRows(readFileSync(process.argv[2], 'utf8')), limits);
  for (const message of messages) console.error(process.env.GITHUB_ACTIONS ? `::error title=ceiling::${message}` : message);
  process.exit(messages.length > 0 ? 1 : 0);
}
