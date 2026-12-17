import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import { validateDocument } from '../src/model/validate.ts';
import { fixture } from './fixture.ts';

const HISTORY = readFileSync(new URL('./validate-history.json', import.meta.url), 'utf8');
const OTHERS = ['rich-sample.spdx.json', 'incomplete-sample.spdx.json'].map(fixture);
const ROOT = JSON.parse(HISTORY);
const GRAPH: unknown[] = ROOT['@graph'];

const issuesOf = (graph: unknown[]) => validateDocument(parseDocument(JSON.stringify({ ...ROOT, '@graph': graph })));

describe('the issues of a document', () => {
  it('do not depend on the documents validated before', () => {
    const first = validateDocument(parseDocument(HISTORY));
    for (const text of [...OTHERS, HISTORY, ...OTHERS]) validateDocument(parseDocument(text));
    assert.deepEqual(validateDocument(parseDocument(HISTORY)), first);
  });

  it('of a member do not depend on the members before it', () => {
    const issues = issuesOf([...GRAPH, ...GRAPH]);
    const half = (from: number) => issues
      .filter(({ graphIndex }) => graphIndex !== null && graphIndex >= from && graphIndex < from + GRAPH.length)
      .map(({ instancePath, message }) => `${instancePath.replace(/\d+/, (at) => String(Number(at) - from))} ${message}`);
    assert.deepEqual(half(GRAPH.length), half(0));
  });

  it('name the unevaluated properties of a member that follows another member of its class', () => {
    const messages = issuesOf([GRAPH[14], GRAPH[7], GRAPH[10]]).filter(({ graphIndex }) => graphIndex === 2).map(({ message }) => message);
    for (const property of ['security_score', 'security_severity', 'security_vectorString']) {
      assert.ok(messages.includes(`must NOT have unevaluated properties: ${property}`), `${property} in ${JSON.stringify(messages)}`);
    }
  });
});
