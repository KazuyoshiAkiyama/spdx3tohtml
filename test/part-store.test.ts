import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { ROOT_ID } from '../src/html/documents.ts';
import { spdxWriter } from '../src/html/page.ts';
import { gzipBase64Pack, openStore, partPool, PartsError, takePartsFromDocument, WorkerError, type JsonObject } from '../src/parts/index.ts';
import { PART_WORKER_FILE } from '../src/app/part-worker-asset.ts';
import { repoPath } from './fixture.ts';
import { InProcessBlobWorker } from './support/in-process-blob-worker.ts';

const workerSource = readFileSync(repoPath('dist', PART_WORKER_FILE), 'utf8');
const ELEMENTS: JsonObject[] = Array.from({ length: 6 }, (_, at) => ({ type: 'software_Package', spdxId: `https://example.org/p-${at}`, name: `p${at}` }));
let page = '';

before(async () => {
  Object.assign(globalThis, { Worker: InProcessBlobWorker });
  const scripts: string[] = [];
  const writer = spdxWriter('main', gzipBase64Pack, (text) => scripts.push(text), 1);
  for (const element of ELEMENTS) await writer.add(element);
  await writer.end({ '@graph': ELEMENTS });
  page = scripts.join('');
});
after(() => {
  Reflect.deleteProperty(globalThis, 'Worker');
});

const partsOf = (html: string) => takePartsFromDocument(parseHTML(html).document, 'main', ROOT_ID.main);
const PART_JSON = (): number => Number(/class="jsonld-part"[^>]*data-json="(\d+)"/.exec(page)?.[1]);
const stored = (html: string, cacheCharacters: number, pool = partPool(workerSource, 2)) => openStore({ found: partsOf(html), pool, task: { kind: 'digest' }, asElement: (value) => value, onPart: () => {}, cacheCharacters });

describe('the store of the parts', () => {
  it('keeps a held part, and lets parts that no hold keeps go, least recently used first', async () => {
    const pool = partPool(workerSource, 2);
    after(() => pool.close());
    const { store } = await stored(page, Math.floor(PART_JSON() * 2.5), pool);
    const resident = (): number[] => ELEMENTS.flatMap((_, part) => (store.parsed(part) ? [part] : []));
    const first = await store.hold([0, 1, 2, 3]);
    assert.deepEqual(resident(), [0, 1, 2, 3]);
    first.release();
    assert.deepEqual(resident(), [2, 3]);
    store.parsed(2);
    (await store.hold([4])).release();
    assert.deepEqual(resident(), [2, 4]);
  });

  it('refuses a part that fails its check after others are in flight, and leaves no rejection unhandled', async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown): void => void unhandled.push(reason);
    process.on('unhandledRejection', record);
    try {
      let seen = 0;
      const damaged = page.replace(/data-encoding="gzip\+base64"/g, (found) => (++seen === 5 ? 'data-encoding="x"' : found));
      await assert.rejects(stored(damaged, 1), (error) => error instanceof PartsError && /unknown encoding/.test(error.message));
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      process.off('unhandledRejection', record);
    }
    assert.deepEqual(unhandled, []);
  });
});

describe('the pool of the part workers', () => {
  const partOf = (html: string): string => /class="jsonld-part"[^>]*>([^<]*)</.exec(html)?.[1] ?? '';

  it('fails its work with a WorkerError that tells whether a worker has answered, when one cannot start, fails, or sends a reply that cannot be read', async () => {
    class Unstartable {
      constructor() {
        throw new Error('Refused to create a worker');
      }
    }
    class Failing extends InProcessBlobWorker {
      override postMessage(): void {
        setTimeout(() => this.onerror?.({ message: 'Script error', preventDefault() {} }));
      }
    }
    class Unreadable extends InProcessBlobWorker {
      override postMessage(): void {
        setTimeout(() => this.onmessageerror?.());
      }
    }
    for (const [Stand, message, answered] of [[Unstartable, 'Refused to create a worker', false], [Failing, 'Script error', false], [Unreadable, 'A worker sent a reply that the page cannot read', true]] as const) {
      Object.assign(globalThis, { Worker: Stand });
      const broken = partPool(workerSource, 1);
      await assert.rejects(broken.run(partOf(page), 1, { kind: 'digest' }), (error) => error instanceof WorkerError && error.message === message && error.answered === answered, Stand.name);
      broken.close();
    }
    Object.assign(globalThis, { Worker: InProcessBlobWorker });
  });

  it('stops its workers when it closes, and refuses later work', async () => {
    const started: InProcessBlobWorker[] = [];
    class Counted extends InProcessBlobWorker {
      constructor(url: string) {
        super(url);
        started.push(this);
      }
    }
    Object.assign(globalThis, { Worker: Counted });
    try {
      const closing = partPool(workerSource, 2);
      await closing.run(partOf(page), 1, { kind: 'digest' });
      closing.close();
      assert.ok(started.length > 0 && started.every((worker) => worker.terminated));
      await assert.rejects(closing.run(partOf(page), 1, { kind: 'digest' }), WorkerError);
    } finally {
      Object.assign(globalThis, { Worker: InProcessBlobWorker });
    }
  });
});
