import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { escapeEmbeddedSource } from '../src/html/escape.ts';
import { PART_WORKER_FILE } from '../src/app/part-worker-asset.ts';
import { repoPath } from './fixture.ts';

describe('app bundle', () => {
  it('contains no runtime code generation, which the page CSP forbids', async () => {
    const bundle = await readFile(repoPath('dist/app.js'), 'utf8');
    assert.equal(bundle.includes('new Function('), false);
    assert.equal(bundle.includes('compileToFunction'), false);
    assert.equal(bundle.includes('eval('), false);
    // The HTML parser rewrites a NUL and a CR, so neither may reach the page.
    const embedded = escapeEmbeddedSource(bundle);
    assert.equal(embedded.includes('\0'), false);
    assert.equal(embedded.includes('\r'), false);
    assert.equal(bundle.includes('import.meta'), false);
    assert.equal(/^\s*import\s/m.test(bundle), false);
    assert.equal(bundle.includes('tabulator-row'), true);
    const css = await readFile(repoPath('dist/app.css'), 'utf8');
    assert.match(css, /\.tabulator-row\b/);
    const names = (await readdir(repoPath('dist'))).sort((left, right) => left.localeCompare(right, 'en'));
    assert.deepEqual(names, ['app.css', 'app.js', 'cli.js', 'command-notices.json', 'default-columns.yaml', 'license-texts.json.br', 'notices.json', PART_WORKER_FILE]);
  });
});
