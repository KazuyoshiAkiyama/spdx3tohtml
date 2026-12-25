// Writes a document of <copies> copies of the @graph of <input.json> to standard output, for pages larger than any real sample.
// Usage: node scripts/gen-repeated-document.mjs <input.json> <copies> | node dist/cli.js -o <page.html>
// Copy 0 is the input. Copy k > 0 appends -copy<k> to every spdxId and @id and to every string equal to one of them.
// Each CreationInfo and the agents and tools that it names stay single and shared, as one producer writes them.
import { readFileSync } from 'node:fs';

const [input, count] = process.argv.slice(2);
const copies = Number(count);
if (input === undefined || !(Number.isInteger(copies) && copies >= 1)) {
  console.error('usage: node scripts/gen-repeated-document.mjs <input.json> <copies>');
  process.exit(2);
}

const ID_END = '\uE000';
const text = readFileSync(input, 'utf8').replace(/^\uFEFF/, '');
if (text.includes(ID_END) || text.includes('\\ue000') || text.includes('\\uE000')) throw new Error(`the input holds ${JSON.stringify(ID_END)}, which marks an id here`);
const root = JSON.parse(text);
const graph = root['@graph'];
const idOf = (obj) => obj.spdxId ?? obj['@id'];
const shared = new Set();
for (const obj of graph) {
  if (obj.type !== 'CreationInfo') continue;
  shared.add(obj);
  for (const id of [obj['@id'], ...(obj.createdBy ?? []), ...(obj.createdUsing ?? [])]) shared.add(id);
}
const renamed = new Set(graph.map(idOf).filter((id) => typeof id === 'string' && !shared.has(id)));

const partsAroundIds = graph.map((obj) => {
  const text = JSON.stringify(obj, (_key, value) => (typeof value === 'string' && renamed.has(value) ? `${value}${ID_END}` : value));
  return { parts: text.split(ID_END), shared: shared.has(obj) || shared.has(idOf(obj)) };
});

const GRAPH = '"@graph-mark"';
const [head, tail] = JSON.stringify({ ...root, '@graph': '@graph-mark' }).split(GRAPH);

const write = (text) => (process.stdout.write(text) ? Promise.resolve() : new Promise((resolve) => process.stdout.once('drain', resolve)));
process.stdout.on('error', () => process.exit(1));

let batch = `${head}[`;
let first = true;
for (let copy = 0; copy < copies; copy += 1) {
  const suffix = copy === 0 ? '' : `-copy${copy}`;
  for (const { parts, shared: single } of partsAroundIds) {
    if (single && copy > 0) continue;
    batch += `${first ? '' : ','}${parts.join(suffix)}`;
    first = false;
    if (batch.length >= 1 << 20) {
      await write(batch);
      batch = '';
    }
  }
}
await write(`${batch}]${tail}`);
