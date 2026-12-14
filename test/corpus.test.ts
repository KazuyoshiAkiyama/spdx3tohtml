import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it, type TestContext } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import { checkModelConformance } from '../src/model/conformance.ts';
import { validateDocument } from '../src/model/validate.ts';
import { mount } from '../src/app/mount.ts';
import { noticesJson, repoPath } from './fixture.ts';
import { SAMPLES, SOURCES, isFetched, isValid, sampleText, type Sample, type Source } from './corpus.ts';
import { assertSameMeaning } from './meaning.ts';

const CLI = repoPath('dist', 'cli.js');
const COMMAND_TIMEOUT_MS = 120_000;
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

function sha(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function presentOrSkip(sample: Sample, t: TestContext): boolean {
  if (existsSync(repoPath(sample.file))) return true;
  if (process.env['CORPUS'] === 'all') assert.fail(`${sample.file} is missing and CORPUS=all. Run: node scripts/fetch-samples.mjs`);
  t.skip(`${sample.file} is not fetched. Run: node scripts/fetch-samples.mjs`);
  return false;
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

  for (const sample of SAMPLES.filter((item) => item.url !== undefined)) {
    it(`match the sha256 of ${sample.file}`, (t) => {
      if (!presentOrSkip(sample, t)) return;
      assert.equal(sha(readFileSync(repoPath(sample.file))), sample.sha256);
    });
  }
});

describe('the documents of the corpus', () => {
  let dir = '';
  before(() => { dir = mkdtempSync(join(tmpdir(), 'corpus-')); });
  after(() => { rmSync(dir, { recursive: true, force: true }); });

  const generated = new Map<string, string>();
  const generate = (sample: Sample, index: number): { code: number | null; stderr: string; out: string } => {
    const out = join(dir, `${index}.html`);
    const run = spawnSync(process.execPath, [CLI, repoPath(sample.file), '--lang', 'en', '-o', out], { encoding: 'utf8', timeout: COMMAND_TIMEOUT_MS });
    return { code: run.status, stderr: run.stderr, out };
  };
  const embedded = (sample: Sample, index: number): string => {
    let text = generated.get(sample.file);
    if (text === undefined) {
      const run = generate(sample, index);
      assert.equal(run.code, 0, run.stderr);
      assert.doesNotMatch(run.stderr, /cannot be carried exactly|invalid UTF-8/);
      const found = /<script [^>]*id="spdx-data"[^>]*>([\s\S]*?)<\/script>/.exec(readFileSync(run.out, 'utf8'));
      assert.ok(found?.[1]);
      text = found[1];
      generated.set(sample.file, text);
    }
    return text;
  };

  function open(text: string, view: 'table' | 'graph') {
    const document = globalThis.document;
    document.documentElement.lang = 'en';
    document.body.replaceChildren();
    const root = document.createElement('div');
    document.body.append(root);
    let attached = 0;
    mount({
      root,
      document: parseDocument(text),
      parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson(), view },
      searchDelay: 0,
      confirm: () => false,
      attachGraph: () => {
        attached += 1;
        return { update() {}, show() {}, setBoxSelect() {}, destroy() {} };
      },
    });
    return { root, attached: () => attached };
  }

  function saveJson(text: string): Promise<string> {
    const { root } = open(text, 'table');
    const blobs: Blob[] = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob: Blob): string => {
      blobs.push(blob);
      return 'blob:test';
    };
    try {
      const button = root.querySelector('header button[data-role="save-json"]');
      assert.ok(button);
      button.dispatchEvent(new globalThis.Event('click', { bubbles: true, cancelable: true }));
    } finally {
      URL.createObjectURL = create;
    }
    assert.equal(blobs.length, 1);
    return blobs[0]?.text() ?? Promise.reject(new Error('Nothing was saved'));
  }

  SAMPLES.forEach((sample, index) => {
    const expected = sample.expect;
    describe(sample.file, () => {
      it('ends as the manifest says', (t) => {
        if (!presentOrSkip(sample, t)) return;
        if (expected.exit === 2) {
          const run = generate(sample, index);
          assert.equal(run.code, 2);
          assert.equal(run.stderr.trimEnd().split('\n').length, 1, run.stderr);
          assert.equal(existsSync(run.out), false);
          return;
        }
        const doc = parseDocument(embedded(sample, index));
        assert.equal(validateDocument(doc).length, expected.schema, 'schema issues');
        assert.equal(checkModelConformance(doc).length, expected.model, 'model issues');
      });

      if (expected.exit !== 0) return;

      it('comes up in the table and in the graph without a console error or warning', (t) => {
        if (!presentOrSkip(sample, t)) return;
        const text = embedded(sample, index);
        const seen: unknown[][] = [];
        const { error, warn } = console;
        console.error = (...args: unknown[]) => { seen.push(args); };
        console.warn = (...args: unknown[]) => { seen.push(args); };
        try {
          const table = open(text, 'table');
          assert.doesNotMatch(table.root.textContent ?? '', /Cannot read the input/);
          assert.ok(table.root.querySelector('table'));
          const rows = table.root.querySelectorAll<HTMLElement>('tbody tr');
          if (isValid(sample) && rows.length > 0) {
            assert.match(table.root.querySelector('#inspector')?.textContent ?? '', /No object is selected/);
            rows[0]?.dispatchEvent(new globalThis.Event('click', { bubbles: true }));
            assert.doesNotMatch(table.root.querySelector('#inspector')?.textContent ?? '', /No object is selected/);
          }
          const graph = open(text, 'graph');
          assert.doesNotMatch(graph.root.textContent ?? '', /Cannot read the input/);
          assert.equal(graph.attached(), 1);
        } finally {
          console.error = error;
          console.warn = warn;
        }
        assert.deepEqual(seen, []);
      });

      it('is saved as JSON-LD with the same meaning, again after it is read again', async (t) => {
        if (!presentOrSkip(sample, t)) return;
        const read = sampleText(sample);
        const first = await saveJson(embedded(sample, index));
        assertSameMeaning(first, read);
        assertSameMeaning(await saveJson(first), read);
      });
    });
  });
});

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
  const differs = (other: string): void => assert.throws(() => assertSameMeaning(other, base), /does not mean the same/);

  it('ignores the order of the keys and of @graph', () => {
    const value = JSON.parse(base) as { '@context': string; '@graph': Record<string, unknown>[] };
    const [relationship, person] = value['@graph'];
    assertSameMeaning(JSON.stringify({ '@graph': [{ ...person }, Object.fromEntries(Object.entries(relationship ?? {}).reverse())], '@context': 'c' }), base);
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
    assertSameMeaning(twins('p', 'q'), twins('q', 'p'));
    assert.throws(() => assertSameMeaning(twins('p', 'r'), twins('p', 'q')), /does not mean the same/);
  });

  it('sees a number too large for JSON that became null', () => {
    assert.throws(() => assertSameMeaning('{"@graph":[{"a":null}]}', '{"@graph":[{"a":1e400}]}'), /does not mean the same/);
  });

  it('counts an own __proto__ key', () => {
    assert.throws(() => assertSameMeaning('{"@graph":[],"__proto__":{"a":1}}', '{"@graph":[]}'), /does not mean the same/);
  });
});
