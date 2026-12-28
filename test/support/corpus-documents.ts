import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { parseDocument } from '../../src/model/document.ts';
import { findingsInChunks } from '../../src/model/validate.ts';
import { mount } from './mount.ts';
import { embeddedJson, repoPath } from '../fixture.ts';
import { isValid, presentOrSkip, sampleText, type Sample } from '../corpus.ts';
import { assertSameNormalized } from '../normalized.ts';
import { tempDir } from './temp.ts';
import { fakeGraph } from './fake-graph.ts';
import { checkModelConformance, drain, loadValidator, validateDocument } from './validation.ts';
import { freshRoot, pageParts } from './page.ts';
import { mountPlainGrid } from './plain-grid.ts';
import { ROW } from './table-page.ts';
import { sourceOf } from '../today/validate.ts';

const CLI = repoPath('dist', 'cli.js');
const COMMAND_TIMEOUT_MS = 120_000;

export function sha(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function describeDocuments(samples: readonly Sample[]): void {
  describe('the documents of the corpus', () => {
    let dir = '';
    before(() => { dir = tempDir('corpus-'); });
    after(() => { rmSync(dir, { recursive: true, force: true }); });

    const generated = new Map<string, string>();
    const generate = (sample: Sample, index: number): { code: number | null; stderr: string; out: string } => {
      const out = join(dir, `${index}.html`);
      const run = spawnSync(process.execPath, [CLI, repoPath(sample.file), '--lang', 'en', '-o', out], { encoding: 'utf8', timeout: COMMAND_TIMEOUT_MS });
      return { code: run.status, stderr: run.stderr, out };
    };
    const embedded = async (sample: Sample, index: number): Promise<string> => {
      let text = generated.get(sample.file);
      if (text === undefined) {
        const run = generate(sample, index);
        assert.equal(run.code, 0, run.stderr);
        assert.doesNotMatch(run.stderr, /cannot be stored exactly|invalid UTF-8/);
        text = await embeddedJson(readFileSync(run.out, 'utf8'));
        generated.set(sample.file, text);
      }
      return text;
    };

    function open(text: string, view: 'table' | 'graph') {
      const root = freshRoot();
      let attached = 0;
      mount({
        root,
        document: parseDocument(text),
        parts: pageParts({ view }),
        searchDelay: 0,
        grid: mountPlainGrid,
        loadValidator,
        attachGraph: () => {
          attached += 1;
          return fakeGraph();
        },
      });
      return { root, attached: () => attached };
    }

    function exportJson(text: string): Promise<string> {
      const { root } = open(text, 'table');
      const blobs: Blob[] = [];
      const create = URL.createObjectURL;
      URL.createObjectURL = (blob: Blob): string => {
        blobs.push(blob);
        return 'blob:test';
      };
      try {
        const button = root.querySelector('header button[data-role="export-json"]');
        assert.ok(button);
        button.dispatchEvent(new globalThis.Event('click', { bubbles: true, cancelable: true }));
      } finally {
        URL.createObjectURL = create;
      }
      assert.equal(blobs.length, 1);
      return blobs[0]?.text() ?? Promise.reject(new Error('Nothing was exported'));
    }

    samples.forEach((sample, index) => {
      const expected = sample.expect;
      describe(sample.file, () => {
        it('ends as the manifest says', async (t) => {
          if (!presentOrSkip(sample, t)) return;
          if (expected.exit === 2) {
            const run = generate(sample, index);
            assert.equal(run.code, 2);
            assert.equal(run.stderr.trimEnd().split('\n').length, 1, run.stderr);
            assert.equal(existsSync(run.out), false);
            return;
          }
          const doc = parseDocument(await embedded(sample, index));
          assert.equal(validateDocument(doc).length, expected.schema, 'schema issues');
          assert.equal(checkModelConformance(doc).length, expected.model, 'model issues');
        });

        if (expected.exit !== 0) return;

        it('gives the issues of the whole when it is validated in parts', async (t) => {
          if (!presentOrSkip(sample, t)) return;
          const text = await embedded(sample, index);
          const whole = validateDocument(parseDocument(text));
          for (const chunk of [1, 2, 64]) assert.deepEqual(drain(findingsInChunks(sourceOf(parseDocument(text)), chunk, loadValidator)).issues, whole, `in parts of ${chunk}`);
        });

        it('comes up in the table and in the graph without a console error or warning', async (t) => {
          if (!presentOrSkip(sample, t)) return;
          const text = await embedded(sample, index);
          const seen: unknown[][] = [];
          const { error, warn } = console;
          console.error = (...args: unknown[]) => { seen.push(args); };
          console.warn = (...args: unknown[]) => { seen.push(args); };
          try {
            const table = open(text, 'table');
            assert.doesNotMatch(table.root.textContent ?? '', /Cannot read the input/);
            assert.ok(table.root.querySelector('.tabulator-tableholder'));
            const rows = table.root.querySelectorAll<HTMLElement>(ROW);
            if (isValid(sample) && rows.length > 0) {
              assert.match(table.root.querySelector('#details-panel')?.textContent ?? '', /No object is selected/);
              rows[0]?.dispatchEvent(new globalThis.Event('click', { bubbles: true }));
              assert.doesNotMatch(table.root.querySelector('#details-panel')?.textContent ?? '', /No object is selected/);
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

        it('is exported as JSON-LD with the same normalized document, again after it is read again', async (t) => {
          if (!presentOrSkip(sample, t)) return;
          // The kernel writes U+FFFD for a half of a character, with a warning.
          const read = sampleText(sample).replace(/\\ud800(?!\\u)/g, '\\ufffd');
          const first = await exportJson(await embedded(sample, index));
          assertSameNormalized(first, read);
          assertSameNormalized(await exportJson(first), read);
        });
      });
    });
  });
}
