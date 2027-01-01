import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';

const FIXED_WAIT = /waitForTimeout|timers\/promises|\bsetTimeout\s*\(/;

describe('the scripts that drive a browser', () => {
  const scripts = readdirSync(repoPath('scripts'))
    .filter((name) => name.endsWith('.mjs'))
    .map((name) => join('scripts', name))
    .filter((path) => readFileSync(repoPath(path), 'utf8').includes('wait-for-render.mjs') || readFileSync(repoPath(path), 'utf8').includes('chromium'));

  it('hold no fixed-time wait', () => {
    assert.ok(scripts.includes(join('scripts', 'browser-smoke.mjs')), 'the search for browser scripts missed scripts/browser-smoke.mjs');
    const waits = scripts.flatMap((path) => readFileSync(repoPath(path), 'utf8').split('\n')
      .flatMap((line, at) => (FIXED_WAIT.test(line) ? [`${path}:${at + 1}: ${line.trim()}`] : [])));
    assert.deepEqual(waits, [], 'a fixed wait is too short on a loaded machine; call waitForRender(page) of scripts/wait-for-render.mjs instead');
  });
});
