import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { brotliDecompressSync } from 'node:zlib';
import { bundle } from '../scripts/bundle.ts';
import { pageTail } from '../src/html/page.ts';
import { repoPath } from './fixture.ts';

const LONG_TASK = { ns: 50_000_000, why: 'cited: the Long Tasks API, a task "whose duration exceeds 50ms"' };
const COST = {
  js: { file: 'app.js', ns: 1.316 * 31_000_000, bytes: 1_309_726, why: 'measured with the graph code out of app.js: 1.316 probes, the median ratio of seven runs of 21, times the probe of 31.0 ms in the reference state' },
  css: { file: 'app.css', ns: 0.0526 * 31_000_000, bytes: 61_395, why: 'measured at fb3ee5d: 0.0526 probes in a run of 21, times the probe of 31.0 ms in the reference state' },
  graph: { file: 'graph.js', ns: 0.0893 * 31_000_000, bytes: 564_760, why: 'measured with the graph code out of app.js: 0.0893 probes in a run of 21, times the probe of 31.0 ms in the reference state; the parser reads the text at load and does not run it' },
};
const STRING_LENGTH = { chars: 2 ** 29 - 24, why: 'cited: String::kMaxLength of v8 include/v8-primitive.h on 64-bit' };

describe('the size of the files that the page embeds', () => {
  it('keeps app.js, app.css and the text of graph.js within one long task on the reference machine', () => {
    const time = ({ file, ns, bytes }: typeof COST.js): number => (ns / bytes) * statSync(repoPath('dist', file)).size;
    const [js, css, graph] = [time(COST.js), time(COST.css), time(COST.graph)];
    const over = js + css + graph - LONG_TASK.ns;
    const cut = Math.ceil(over / (COST.js.ns / COST.js.bytes));
    assert.ok(over <= 0, `app.js (${(js / 1e6).toFixed(2)} ms), app.css (${(css / 1e6).toFixed(2)} ms) and the text of graph.js (${(graph / 1e6).toFixed(2)} ms) are ${(over / 1e6).toFixed(2)} ms over the long task of 50 ms, about ${cut} bytes of app.js. Cut code; the limit does not move (docs/size-limits.md).`);
  });

  for (const file of [COST.js.file, COST.graph.file]) {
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
