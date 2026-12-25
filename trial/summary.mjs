// Median (range) of each number in dist/trial/runs.jsonl, and a mark when the sides gave different answers.
// usage: node summary.mjs <name> [what]
import { readFileSync } from 'node:fs';

const [name, what = 'all'] = process.argv.slice(2);
const runs = readFileSync(new URL('../dist/trial/runs.jsonl', import.meta.url), 'utf8').trim().split('\n').map(JSON.parse).filter((run) => run.name === name && run.what === what);
const sides = [...new Set(runs.map(({ side }) => side))];
const round = (value) => (value >= 100 ? value.toFixed(0) : value.toFixed(1));
const flat = (value, path = '') => (typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([key, inner]) => flat(inner, path === '' ? key : `${path} ${key}`)) : [[path, value]]);
const table = new Map(), digests = new Map();
for (const run of runs) for (const [path, value] of flat(run)) {
  if (path.endsWith('digest')) digests.set(path, (digests.get(path) ?? new Set()).add(value));
  else if (typeof value === 'number') { if (!table.has(path)) table.set(path, {}); (table.get(path)[run.side] ??= []).push(value); }
}
console.log(['', ...sides.map((side) => `${side} (${runs.filter((run) => run.side === side).length})`)].join(' | '));
for (const [path, of] of table) {
  console.log([path, ...sides.map((side) => {
    const values = of[side]?.toSorted((a, b) => a - b);
    return values ? `${round(values[values.length >> 1])} (${round(values[0])} to ${round(values.at(-1))})` : '-';
  })].join(' | '));
}
for (const [path, found] of digests) if (found.size > 1) console.log(`DIFFERENT ANSWERS: ${path}`, [...found]);
