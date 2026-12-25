import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { repoPath } from './fixture.ts';
import { SAMPLES, SOURCES, isFetched, presentOrSkip, type Sample, type Source } from './corpus.ts';
import { assertSameNormalized } from './normalized.ts';
import { describeDocuments, sha } from './support/corpus-documents.ts';

const COMMITTED_BEFORE_LICENSE_RULE = ['fixtures/agl-base-files.spdx.json'];

function recordProblems(sources: readonly Source[]): string[] {
  const problems: string[] = [];
  const files = new Set<string>();
  for (const source of sources) {
    for (const field of ['id', 'origin', 'license', 'licenseBasis'] as const) {
      if (!source[field]?.trim()) problems.push(`source ${source.id || '(no id)'} has no ${field}`);
    }
    for (const sample of source.samples) {
      if (files.has(sample.file)) problems.push(`${sample.file} appears twice`);
      files.add(sample.file);
      if (sample.url === undefined) {
        if (source.id !== 'spdx3tohtml') problems.push(`${sample.file} has no url and does not belong to the source spdx3tohtml`);
        continue;
      }
      if (!sample.sha256) problems.push(`${sample.file} has a url and no sha256`);
      if (/github/.test(new URL(sample.url).hostname) && !/\/[0-9a-f]{40}\//.test(sample.url)) problems.push(`${sample.file} has a url of GitHub without a commit`);
      if (source.revision && !sample.url.includes(source.revision)) problems.push(`${sample.file} has a url without the revision ${source.revision}`);
      if (!isFetched(sample) && source.license === 'NOASSERTION' && !COMMITTED_BEFORE_LICENSE_RULE.includes(sample.file)) {
        problems.push(`${sample.file} is committed and its source ${source.id} states no license`);
      }
    }
  }
  return problems;
}

function filesUnder(dir: string): string[] {
  return readdirSync(repoPath(dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'manifest.json')
    .map((entry) => join(dir, entry.parentPath.slice(repoPath(dir).length), entry.name).split('\\').join('/'));
}

describe('the records of the corpus', () => {
  const sources = (over: Partial<Source>): Source[] => [{ id: 'x', origin: 'o', license: 'MIT', licenseBasis: 'b', samples: [], ...over }];

  it('are complete', () => {
    assert.deepEqual(recordProblems(SOURCES), []);
  });

  it('add up to the number of documents that docs/sample-sources.md gives', () => {
    const corpus = readFileSync(repoPath('docs', 'sample-sources.md'), 'utf8').split('\n## Corpus of test documents\n')[1] ?? '';
    const counts = [...corpus.matchAll(/^\|[^|]+\| (\d+) \|/gm)].map((match) => Number(match[1]));
    assert.equal(counts.reduce((sum, count) => sum + count, 0), SAMPLES.length, 'update the Documents column of docs/sample-sources.md');
    assert.deepEqual(SOURCES.filter(({ revision }) => revision && !corpus.includes(revision.slice(0, 12))).map(({ id }) => id), [], 'add a row with the revision to docs/sample-sources.md');
  });

  it('report a source with an empty license and a source with no origin', () => {
    assert.deepEqual(recordProblems(sources({ license: '' })), ['source x has no license']);
    assert.deepEqual(recordProblems(sources({ origin: ' ' })), ['source x has no origin']);
  });

  it('report a sample with no hash, one outside its revision, one twice, and a committed one with no license', () => {
    const sample = (file: string, over: Partial<Sample> = {}): Sample => ({ file, url: 'https://e/abc/f', sha256: 'a', expect: { exit: 2 }, ...over });
    assert.deepEqual(recordProblems(sources({ revision: 'abc', samples: [sample('fixtures/a.json', { sha256: '' })] })), ['fixtures/a.json has a url and no sha256']);
    assert.deepEqual(recordProblems(sources({ revision: 'zzz', samples: [sample('fixtures/a.json')] })), ['fixtures/a.json has a url without the revision zzz']);
    assert.deepEqual(recordProblems(sources({ samples: [sample('fixtures/a.json'), sample('fixtures/a.json')] })), ['fixtures/a.json appears twice']);
    assert.deepEqual(recordProblems(sources({ license: 'NOASSERTION', samples: [sample('fixtures/a.json')] })), ['fixtures/a.json is committed and its source x states no license']);
    assert.deepEqual(recordProblems(sources({ samples: [sample('fixtures/a.json', { url: undefined })] })), ['fixtures/a.json has no url and does not belong to the source spdx3tohtml']);
  });

  it('name every file under fixtures, apart from the fetched ones', () => {
    const named = new Set(SAMPLES.map((sample) => sample.file));
    assert.deepEqual(filesUnder('fixtures').filter((file) => !named.has(file) && !file.startsWith('fixtures/external/')), []);
  });

  for (const sample of SAMPLES.filter((item) => item.url !== undefined && !isFetched(item))) {
    it(`match the sha256 of ${sample.file}`, (t) => {
      if (!presentOrSkip(sample, t)) return;
      assert.equal(sha(readFileSync(repoPath(sample.file))), sample.sha256);
    });
  }
});

describeDocuments(SAMPLES.filter((sample) => !isFetched(sample)));

describe('the meaning of a document', () => {
  const base = JSON.stringify({
    '@context': 'c',
    '@graph': [
      { type: 'Relationship', spdxId: 'urn:r', from: 'urn:a', to: ['urn:b', 'urn:c'], relationshipType: 'contains' },
      { type: 'Person', spdxId: 'urn:a', name: 'A' },
    ],
  });
  const change = (edit: (graph: Record<string, unknown>[]) => void): string => {
    const value = JSON.parse(base) as { '@graph': Record<string, unknown>[] };
    edit(value['@graph']);
    return JSON.stringify(value);
  };
  const differs = (other: string): void => assert.throws(() => assertSameNormalized(other, base), /does not mean the same/);

  it('ignores the order of the keys and of @graph', () => {
    const value = JSON.parse(base) as { '@context': string; '@graph': Record<string, unknown>[] };
    const [relationship, person] = value['@graph'];
    assertSameNormalized(JSON.stringify({ '@graph': [{ ...person }, Object.fromEntries(Object.entries(relationship ?? {}).reverse())], '@context': 'c' }), base);
  });

  it('keeps the order of every other array', () => {
    differs(change((graph) => { (graph[0]?.['to'] as string[]).reverse(); }));
  });

  it('sees a changed value and a dropped element', () => {
    differs(change((graph) => { if (graph[1]) graph[1]['name'] = 'B'; }));
    differs(change((graph) => { graph.pop(); }));
  });

  it('sees a change in one of two elements that share an id, whatever their order', () => {
    const twins = (a: string, b: string): string => JSON.stringify({ '@graph': [{ spdxId: 'urn:x', name: a }, { spdxId: 'urn:x', name: b }] });
    assertSameNormalized(twins('p', 'q'), twins('q', 'p'));
    assert.throws(() => assertSameNormalized(twins('p', 'r'), twins('p', 'q')), /does not mean the same/);
  });

  it('sees a number too large for JSON that became null', () => {
    assert.throws(() => assertSameNormalized('{"@graph":[{"a":null}]}', '{"@graph":[{"a":1e400}]}'), /does not mean the same/);
  });

  it('counts an own __proto__ key', () => {
    assert.throws(() => assertSameNormalized('{"@graph":[],"__proto__":{"a":1}}', '{"@graph":[]}'), /does not mean the same/);
  });
});
