import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { escapeEmbeddedSource } from '../src/html/escape.ts';
import { GRAPH_SCRIPT, VALIDATOR_SCRIPT } from '../src/html/page.ts';
import { PART_WORKER_FILE } from '../src/app/part-worker-asset.ts';
import { repoPath } from './fixture.ts';

describe('app bundle', () => {
  for (const file of ['app.js', GRAPH_SCRIPT.file, VALIDATOR_SCRIPT.file]) {
    it(`keeps ${file} free of runtime code generation, which the page CSP forbids`, async () => {
      const bundle = await readFile(repoPath('dist', file), 'utf8');
      assert.equal(bundle.includes('new Function('), false);
      assert.equal(bundle.includes('compileToFunction'), false);
      assert.equal(bundle.includes('eval('), false);
      // The HTML parser rewrites a NUL and a CR, so neither may reach the page.
      const embedded = escapeEmbeddedSource(bundle);
      assert.equal(embedded.includes('\0'), false);
      assert.equal(embedded.includes('\r'), false);
      assert.equal(bundle.includes('import.meta'), false);
      assert.equal(/^\s*import\s/m.test(bundle), false);
    });
  }

  for (const { script, name } of [{ script: GRAPH_SCRIPT, name: 'attachSigma' }, { script: VALIDATOR_SCRIPT, name: 'default' }]) {
    it(`defines the global ${script.global} in ${script.file}, which the page reads after it runs the text`, async () => {
      // sigma reads WebGL2RenderingContext when its module runs
      const context = createContext({ WebGL2RenderingContext: {} });
      runInContext(await readFile(repoPath('dist', script.file), 'utf8'), context);
      assert.equal(typeof context[script.global]?.[name], 'function');
    });
  }

  it('leaves the validator out of the start-up script', async () => {
    const holds = async (file: string): Promise<boolean> => (await readFile(repoPath('dist', file), 'utf8')).includes('must match pattern');
    assert.deepEqual([await holds(VALIDATOR_SCRIPT.file), await holds('app.js')], [true, false]);
  });

  it('builds the table into app.js and lists every file of dist', async () => {
    const bundle = await readFile(repoPath('dist/app.js'), 'utf8');
    assert.equal(bundle.includes('tabulator-row'), true);
    const css = await readFile(repoPath('dist/app.css'), 'utf8');
    assert.match(css, /\.tabulator-row\b/);
    const names = (await readdir(repoPath('dist'))).sort((left, right) => left.localeCompare(right, 'en'));
    assert.deepEqual(names, ['app.css', 'app.js', 'cli.js', 'command-notices.json', 'default-columns.yaml', GRAPH_SCRIPT.file, 'index.d.ts', 'index.js', 'kernel.wasm', 'kernel.wasm.gz', 'license-texts.json.br', 'notices.json', PART_WORKER_FILE, VALIDATOR_SCRIPT.file]);
  });

  it('loads esbuild only in scripts/bundle.ts, which leaves no esbuild process behind', () => {
    const files = ['vite.config.ts', ...['scripts', 'test'].flatMap((dir) => readdirSync(repoPath(dir)).filter((name) => /\.m?[jt]s$/.test(name)).map((name) => `${dir}/${name}`))];
    assert.deepEqual(files.filter((file) => /['"]esbuild['"]/.test(readFileSync(repoPath(file), 'utf8'))), ['scripts/bundle.ts']);
  });
});
