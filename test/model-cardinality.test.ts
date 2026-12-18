import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readdirSync } from 'node:fs';
import { MODEL_TAG } from '../scripts/model-cardinality.mjs';
import { DATA_CREDITS } from '../src/notice/declared.ts';
import { repoPath } from './fixture.ts';

describe('the SPDX version', () => {
  it('is the same in the schema, the model source, and the credit', () => {
    assert.deepEqual(readdirSync(repoPath('schema')).filter((name) => name.startsWith('spdx-')), [`spdx-json-schema-${MODEL_TAG}.json`]);
    assert.ok(DATA_CREDITS.some((credit) => credit.name.startsWith(`SPDX ${MODEL_TAG} JSON Schema`) && credit.source.includes(`/${MODEL_TAG}/`)));
  });
});
