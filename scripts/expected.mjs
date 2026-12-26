// usage: node scripts/expected.mjs --write                       writes test/expected/ again, with the edits that it holds
//        node scripts/expected.mjs '<document>' <question>       prints one answer as text, except the edits of the AGL image, which are hashes
import { parseArgs } from 'node:util';
import { aglDocument, answerText, documents, questionsOf, writeExpected } from '../test/support/expected.ts';
import { chooseRun, openToday } from '../test/support/today.ts';

const { values: { write }, positionals: [name, question = ''] } = parseArgs({ allowPositionals: true, options: { write: { type: 'boolean', default: false } } });
const agl = aglDocument();
const all = [...documents(), ...(agl ? [agl] : [])];
const document = all.find((entry) => entry.name === name);

function unknown(what, names) {
  console.error(`Give --write, or a document and a question. The ${what}:\n${names.map((entry) => `  ${entry}`).join('\n')}`);
  process.exitCode = 2;
}

if (write) {
  await writeExpected(openToday, chooseRun, all);
  if (!agl) console.log('The AGL image is not in fixtures/external/agl, so the two files of its answers stay as they are.');
} else if (!document) unknown('documents', all.map((entry) => entry.name));
else if (!questionsOf(document).includes(question)) unknown(`questions about ${name}`, questionsOf(document));
else process.stdout.write(await answerText(openToday, document, question));
