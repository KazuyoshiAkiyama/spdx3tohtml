// usage: node scripts/expected.mjs --write                    writes test/expected/ again, with the edits that it holds
//        node scripts/expected.mjs <document> <question>      prints one answer as text
import { parseArgs } from 'node:util';
import { aglDocument, answerText, documents, writeExpected } from '../test/support/expected.ts';
import { openToday } from '../test/support/today.ts';

const { values: { write }, positionals: [name, question] } = parseArgs({ allowPositionals: true, options: { write: { type: 'boolean', default: false } } });
const agl = aglDocument();
const all = [...documents(), ...(agl ? [agl] : [])];
const document = all.find((entry) => entry.name === name);
if (write) {
  writeExpected(openToday, all);
  if (!agl) console.log('The AGL image is not in fixtures/external/agl, so the two files of its answers stay as they are.');
} else if (document && question) {
  for (const line of answerText(openToday, document, question)) process.stdout.write(line);
} else {
  console.error(`Give --write, or a document and a question. The documents:\n${all.map((entry) => `  ${entry.name}`).join('\n')}`);
  process.exitCode = 2;
}
