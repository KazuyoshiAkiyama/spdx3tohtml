import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import { validateDocument } from '../src/model/validate.ts';
import { readFileSync } from 'node:fs';

describe('the issues of a document', () => {
  it('do not depend on the documents validated before', { todo: 'the second validation of this document in one process gives 736 issues, the first 739; cause unknown' }, () => {
    const text = readFileSync(new URL('./validate-history.json', import.meta.url), 'utf8');
    const first = validateDocument(parseDocument(text));
    const second = validateDocument(parseDocument(text));
    assert.deepEqual(second, first);
  });
});
