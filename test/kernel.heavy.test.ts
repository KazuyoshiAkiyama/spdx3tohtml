import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { encoding, removeNode } from '../src/kernel/index.ts';
import { newInstance, openText } from '../src/kernel/node.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { indented } from './fixture.ts';
import { aglDocument, documents } from './support/expected.ts';
import { answersOf as answersOfKernel } from './support/kernel-answers.ts';
import { DOCUMENTS, HEAVY, LONG_LISTS, NESTED } from './support/kernel-documents.ts';
import { compareEdits, tangled, tangledVex } from './support/kernel-edits.ts';
import { compareGraphs } from './support/kernel-graphs.ts';
import { compareDocument, compareViews } from './support/kernel-views.ts';
import { openToday } from './support/today.ts';
import { removeElementCascade } from './today/edit.ts';
import { cpuTime } from './support/cpu-time.ts';

// The runner goes from case to case in microtasks, and until those end each table behind a WeakRef of test/today/table-cells.ts stays in the memory, with its document.
afterEach(() => setImmediate());

describe('the kernel gives what the code of today gives', () => {
  for (const name of HEAVY) it(`for ${name}`, () => compareDocument(name, DOCUMENTS[name]!));

  // One text to search for, because these documents are large.
  for (const [name, text] of Object.entries({ ...NESTED, ...LONG_LISTS })) it(`for ${name}`, () => compareViews(name, parseDocument(text), answersOfKernel(openText(text)), ['e']));

  const fixtures = documents().filter(({ before }) => !before);
  for (const { name, text, vex } of fixtures) {
    it(`for ${name}, and after random edits`, async () => {
      if (!await openToday(text)) return;
      const extra = { vex };
      compareDocument(name, text, extra);
      for (const seed of [1, 2]) compareEdits(name, text, { steps: 100, every: 25, seed, ...extra });
    });
  }

  it('after random edits of small documents whose elements refer to each other in every way', () => {
    for (let seed = 1000; seed < 2000; seed++) compareEdits(`tangled ${seed}`, tangled(seed), { steps: 25, every: 25, seed, ...(seed % 2 === 0 && { vex: tangledVex(seed) }) });
  });

  const agl = aglDocument(), skip = agl ? false : 'fixtures/external/agl holds no image. scripts/measure-samples.json says where it comes from';
  it('for the AGL image', { skip }, () => compareDocument(agl!.name, agl!.text));

  it('for random questions about the graph of the AGL image', { skip }, () => {
    const doc = parseDocument(agl!.text);
    compareGraphs(agl!.name, doc, openText(agl!.text), graphOf(doc).map((_, at) => at), { asks: 6, seed: 1 });
  });

  it('after random edits of the AGL image', { skip }, () => compareEdits(agl!.name, agl!.text, { steps: 3, every: 3, seed: 1 }));

  it('reads an element with more text than a string of JavaScript holds, and refuses one whose identifiers alone have more', () => {
    const text = `"${'x'.repeat(4 << 20)}",`.repeat(8), piece = Buffer.from(text), last = Buffer.from('""]}]}');
    const elements = (start: string, properties: readonly string[]): unknown[] => {
      const reading = encoding(newInstance());
      for (const bytes of [Buffer.from(start), ...Array<Buffer>(17).fill(piece), last]) reading.add(bytes);
      [...reading.end()];
      return [...reading.elements('software_Package', properties)].flatMap(({ elements }) => elements);
    };
    const start = '{"@graph":[{"type":"software_Package","externalIdentifier":[';
    assert.deepEqual(elements(start, ['type']), [{ type: 'software_Package' }]);
    assert.throws(() => elements(start, ['externalIdentifier']), /^Error: The input is refused: the properties of one element have more than 512 MB\. /);
  });

  it('for the removal of a package with 8,000 relationships, in less than half a second', () => {
    const files = Array.from({ length: 8000 }, (_, i) => `f/${i}`);
    const graph = [{ type: 'software_Package', spdxId: 'p' }, ...files.flatMap((spdxId) => [{ type: 'software_File', spdxId }, { type: 'Relationship', spdxId: `r/${spdxId}`, from: 'p', to: [spdxId], relationshipType: 'contains' }])];
    const text = JSON.stringify({ '@graph': [...graph, { type: 'software_Sbom', spdxId: 's', element: graph.map(({ spdxId }) => spdxId) }] });
    const side = openText(text), start = cpuTime();
    removeNode(side, 0);
    assert.ok(cpuTime() - start < 500);
    assert.equal(answersOfKernel(side).exported(), indented(removeElementCascade(parseDocument(text), 0).document));
  });
});
