import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { primaryType } from '../src/model/classify.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { validateDocument } from '../src/model/validate.ts';
import { fixture, repoPath } from './fixture.ts';

describe('rich sample', () => {
  const doc = parseDocument(fixture('rich-sample.spdx.json'));
  const graph = graphOf(doc);

  it('is what the generator writes', () => {
    const result = spawnSync(process.execPath, [repoPath('scripts', 'gen-rich-sample.mjs'), '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, fixture('rich-sample.spdx.json'));
  });

  it('validates and stays diverse and moderate in size', () => {
    assert.deepEqual(validateDocument(doc), []);
    const classes = new Set(graph.map((obj) => primaryType(obj)));
    const relationshipTypes = new Set(graph.map((obj) => obj['relationshipType']).filter((type) => typeof type === 'string'));
    assert.ok(classes.size >= 12, `${classes.size} classes`);
    assert.ok(relationshipTypes.size >= 15, `${relationshipTypes.size} relationship types`);
    assert.ok(graph.length >= 400 && graph.length <= 900, `${graph.length} objects`);
  });

  it('matches the committed English and Japanese examples, each under 8 MB', async () => {
    for (const lang of ['en', 'ja']) {
      const cwd = await mkdtemp(join(tmpdir(), 'spdx3-rich-'));
      const output = join(cwd, 'out.html');
      const result = spawnSync(process.execPath, [repoPath('dist', 'cli.js'), repoPath('fixtures', 'rich-sample.spdx.json'), '--lang', lang, '-o', output], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      assert.ok((await stat(output)).size < 8 * 1024 * 1024);
      const fresh = await readFile(output, 'utf8');
      const committed = await readFile(repoPath('examples', `rich-sample.${lang}.html`), 'utf8');
      assert.equal(fresh === committed, true, `examples/rich-sample.${lang}.html is stale`);
    }
  });
});
