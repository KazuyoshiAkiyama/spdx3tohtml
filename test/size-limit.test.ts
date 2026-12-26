import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { brotliDecompressSync } from 'node:zlib';
import { bundle } from '../scripts/bundle.ts';
import { pageTail } from '../src/html/page.ts';
import { repoPath } from './fixture.ts';

const LONG_TASK = { ns: 50_000_000, why: 'cited: the Long Tasks API, a task "whose duration exceeds 50ms"' };
const REFERENCE_PROBE_NS = 31_000_000; // measured: the fixed script of scripts/size-cost.mjs in the reference state
const COST = {
  js: { file: 'app.js', ratio: 0.8737, measuredBytes: 816_363, measuredAt: 'a0cb142', why: 'measured with the graph code and the validator out of app.js: the median ratio of seven runs of 21' },
  css: { file: 'app.css', ratio: 0.0526, measuredBytes: 61_395, measuredAt: '662f03a with the vite.config.ts change of 3ed1528', why: 'measured in a run of 21' },
  graph: { file: 'graph.js', ratio: 0.0893, measuredBytes: 564_760, measuredAt: 'b883ebc', why: 'measured in a run of 21; the parser reads the text at load and does not run it' },
  validator: { file: 'validator.js', ratio: 0.1359, measuredBytes: 516_562, measuredAt: 'bb2527cc', why: 'the cost of one more copy of the text: the median ratio of seven runs of 21' },
};
const nsPerByte = ({ ratio, measuredBytes }: typeof COST.js): number => (ratio * REFERENCE_PROBE_NS) / measuredBytes;
const FIXED_NS = 0.1751 * REFERENCE_PROBE_NS; // measured: the time of the scripts at load that does not grow with the text of the validator
const STRING_LENGTH = { chars: 2 ** 29 - 24, why: 'cited: String::kMaxLength of v8 include/v8-primitive.h on 64-bit' };

describe('the size of the files that the page embeds', () => {
  it('keeps app.js, app.css and the texts of graph.js and validator.js within one long task on the reference machine', () => {
    const time = (cost: typeof COST.js): number => nsPerByte(cost) * statSync(repoPath('dist', cost.file)).size;
    const [js, css, graph, validator] = [time(COST.js), time(COST.css), time(COST.graph), time(COST.validator)];
    const over = js + css + graph + validator + FIXED_NS - LONG_TASK.ns;
    const cut = Math.ceil(over / nsPerByte(COST.js));
    assert.ok(over <= 0, `app.js (${(js / 1e6).toFixed(2)} ms), app.css (${(css / 1e6).toFixed(2)} ms) and the texts of graph.js (${(graph / 1e6).toFixed(2)} ms) and validator.js (${(validator / 1e6).toFixed(2)} ms), with the fixed ${(FIXED_NS / 1e6).toFixed(2)} ms, are ${(over / 1e6).toFixed(2)} ms over the long task of 50 ms, about ${cut} bytes of app.js. Cut code; the limit does not move (docs/size-limits.md).`);
  });

  for (const file of [COST.js.file, COST.graph.file, COST.validator.file]) {
    it(`keeps ${file} ASCII, the text that its cost was measured on`, () => {
      const wide = readFileSync(repoPath('dist', file), 'latin1').search(/[^\x00-\x7f]/);
      assert.equal(wide, -1, `dist/${file} has a byte above 0x7f at ${wide}: one character above U+00FF makes V8 hold the whole script as two-byte text. Keep charset 'ascii' in vite.config.ts.`);
    });
  }

  it('fits the page tail with every license text in one string', () => {
    const tail = pageTail({
      title: '',
      css: '',
      js: readFileSync(repoPath('dist', 'app.js'), 'utf8'),
      graph: readFileSync(repoPath('dist', COST.graph.file), 'utf8'),
      validator: readFileSync(repoPath('dist', COST.validator.file), 'utf8'),
      notices: readFileSync(repoPath('dist', 'notices.json'), 'utf8'),
      licenseTexts: brotliDecompressSync(readFileSync(repoPath('dist', 'license-texts.json.br'))).toString(),
    });
    assert.ok(tail.length <= STRING_LENGTH.chars, `the page tail has ${tail.length} characters, over ${STRING_LENGTH.chars} (${STRING_LENGTH.why}); docs/size-limits.md`);
  });
});

describe('the bundle of the part workers', () => {
  it('leaves out the table, catalog and validator modules', () => {
    const { metafile } = bundle({ entryPoints: [repoPath('src', 'app', 'worker-entry.ts')], bundle: true, write: false, metafile: true, format: 'iife', logLevel: 'silent' });
    assert.deepEqual(Object.keys(metafile.inputs).filter((input) => /^src\/model\/(tables|catalog|validate)/.test(input)), []);
  });
});
