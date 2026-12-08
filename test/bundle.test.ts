import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';

describe('app bundle', () => {
  it('contains no runtime code generation, which the page CSP forbids', async () => {
    const bundle = await readFile(repoPath('dist/app.js'), 'utf8');
    assert.equal(bundle.includes('new Function('), false);
    assert.equal(bundle.includes('eval('), false);
  });
});
