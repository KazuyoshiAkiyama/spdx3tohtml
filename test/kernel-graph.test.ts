import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { change, scopeMembers } from '../src/kernel/index.ts';
import { openText } from '../src/kernel/node.ts';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { setProperty } from '../src/model/edit.ts';
import { scopeMembers as membersToday } from '../src/model/scope.ts';
import { documents } from './support/expected.ts';
import { DOCUMENTS, HALVES, HEAVY, ONE_ELEMENT } from './support/kernel-documents.ts';
import { openToday } from './support/today.ts';

const ascending = (nodes: Iterable<number>): number[] => [...nodes].sort((a, b) => a - b);
const element = (type: string, spdxId: string, more: object = {}): object => ({ type, spdxId, name: spdxId, ...more });
const relation = (spdxId: string, from: string | string[], to: string | string[], relationshipType: string): object => ({ type: 'Relationship', spdxId, from, to, relationshipType });
const document = (graph: readonly object[]): string => JSON.stringify({ '@context': 'c', '@graph': graph });
const list = <T>(length: number, item: (at: number) => T): T[] => Array.from({ length }, (_, at) => item(at));

function compareScopes(name: string, today: SpdxDocument, side: ReturnType<typeof openText>, scopes: readonly number[] = graphOf(today).map((_, at) => at)): void {
  for (const scope of scopes) assert.deepEqual([...scopeMembers(side, scope)], ascending(membersToday(today, scope)), `${name}: members of ${scope}`);
}

describe('the members of a scope in the kernel are those of today', () => {
  for (const { name, text } of documents().filter(({ name }) => !ONE_ELEMENT.includes(name) && name !== HALVES && !HEAVY.includes(name))) {
    it(`for each element of ${name}`, async () => {
      if (await openToday(text)) compareScopes(name, parseDocument(text), openText(text));
    });
  }

  it('for dependencies in a cycle, in a chain of 50,000, and in one relationship that joins 3,000 elements to all of them', () => {
    const ring = list(5, (at) => `c${at}`), chain = list(50_000, (at) => `d${at}`), all = list(3000, (at) => `a${at}`);
    const text = document([
      ...[...ring, ...chain, ...all].map((id) => element('software_Package', id)),
      ...ring.map((id, at) => relation(`rc${at}`, id, ring[(at + 1) % ring.length]!, 'dependsOn')),
      ...chain.slice(1).map((id, at) => relation(`rd${at}`, chain[at]!, id, 'dependsOn')),
      relation('ra', all, all, 'dependsOn'),
    ]);
    const side = openText(text), start = performance.now();
    const counts = [0, ring.length, ring.length + chain.length].map((scope) => scopeMembers(side, scope).length);
    assert.ok(performance.now() - start < 1000);
    assert.deepEqual(counts, [ring.length, chain.length, all.length]);
  });

  it('after an edit and its undo', () => {
    const text = DOCUMENTS['cells of Files']!, side = openText(text), before = parseDocument(text);
    const at = graphOf(before).findIndex(({ spdxId }) => spdxId === 'd1');
    change(side, [{ do: 'set', node: at, key: 'to', text: '["f3"]' }]);
    compareScopes('edited', setProperty(before, at, 'to', ['f3']), side);
    side.step(false);
    compareScopes('undone', before, side);
  });
});
