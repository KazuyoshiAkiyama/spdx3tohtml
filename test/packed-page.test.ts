import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { run } from '../src/cli/run.ts';
import { mount } from '../src/app/mount.ts';
import { packText, tooLarge, unpackText } from '../src/html/packed.ts';
import { DocumentError, parseDocument, serializeDocument } from '../src/model/document.ts';
import { embeddedJson, fixture, licenseTexts, noticesJson, repoPath } from './fixture.ts';

const dist = (name: string): string => readFileSync(repoPath('dist', name), 'utf8');
const assets = { css: dist('app.css'), js: dist('app.js'), notices: dist('notices.json'), defaultConfig: dist('default-columns.yaml'), licenseTexts };
const RICH = fixture('rich-sample.spdx.json');
const BEFORE = fixture('diff/before.spdx.json');
const AFTER = fixture('diff/after.spdx.json');
const BLOCK = /<script type="application\/octet-stream" (id="(?:spdx-data|diff-base)"[^>]*) data-encoding="gzip\+base64">([^<]*)<\/script>/g;

let cwd = '';
before(() => {
  cwd = mkdtempSync(join(tmpdir(), 'spdx3-packed-'));
  writeFileSync(join(cwd, 'rich.json'), RICH);
  writeFileSync(join(cwd, 'new.json'), AFTER);
  writeFileSync(join(cwd, 'old.json'), BEFORE);
});
after(() => rmSync(cwd, { recursive: true, force: true }));

async function convert(argv: string[]): Promise<string> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run([...argv, '-o', '-'], { stdin: [], stdout, stderr, cwd, stdinIsTTY: false }, assets);
  assert.deepEqual([code, err], [0, '']);
  return out;
}

describe('the page', () => {
  it('holds the document as gzip in base64', async () => {
    const page = await convert(['rich.json']);
    assert.deepEqual([...page.matchAll(BLOCK)].map((match) => match[1]), ['id="spdx-data"']);
    assert.equal(embeddedJson(page), serializeDocument(parseDocument(RICH)));
  });

  it('holds the bytes that the page writes for the same document', async () => {
    const page = await convert(['rich.json']);
    const block = /id="spdx-data" data-encoding="gzip\+base64">([^<]*)</.exec(page)?.[1];
    assert.equal(block, await packText(serializeDocument(parseDocument(RICH))));
  });

  it('holds the older document of --diff as gzip in base64 too', async () => {
    const page = await convert(['new.json', '--diff', 'old.json']);
    assert.deepEqual([...page.matchAll(BLOCK)].map((match) => match[1]), ['id="spdx-data"', 'id="diff-base" data-name="old.json"']);
    assert.deepEqual([embeddedJson(page), embeddedJson(page, 'diff-base')], [serializeDocument(parseDocument(AFTER)), serializeDocument(parseDocument(BEFORE))]);
  });

  it('says on the page that a browser without DecompressionStream cannot open it', async () => {
    const page = parseHTML(await convert(['rich.json'])).document;
    const removed = Object.getOwnPropertyDescriptor(globalThis, 'DecompressionStream');
    delete (globalThis as { DecompressionStream?: unknown }).DecompressionStream;
    document.title = page.title;
    document.body.innerHTML = page.body.innerHTML.replace(/<script id="app-script">[\s\S]*?<\/script>/, '');
    // main.ts imports the graph, whose library reads WebGL constants when it loads.
    Object.assign(globalThis, { WebGL2RenderingContext: {} });
    try {
      await import('../src/app/main.ts');
      const app = document.getElementById('app');
      const end = Date.now() + 5_000;
      while (app?.textContent === '' && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 5));
      assert.equal(app?.textContent, 'Cannot read the input: This browser cannot decompress the embedded data. Open the page in a newer browser');
    } finally {
      if (removed) Object.defineProperty(globalThis, 'DecompressionStream', removed);
    }
  });

  it('says on the page that its data is damaged or has an encoding that it cannot read', async () => {
    const truncated = (await packText(RICH)).slice(0, 200);
    const pages: [string, string, string][] = [
      ['damaged', 'gzip+base64', 'not*base64'],
      ['truncated', 'gzip+base64', truncated],
      ['brotli', 'br', ''],
    ];
    Object.assign(globalThis, { WebGL2RenderingContext: {} });
    const shown: string[] = [];
    for (const [name, encoding, data] of pages) {
      document.body.innerHTML = `<div id="app"></div><script type="application/octet-stream" id="spdx-data" data-encoding="${encoding}">${data}</script>`;
      await import(`../src/app/main.ts?${name}`);
      const app = document.getElementById('app');
      const end = Date.now() + 5_000;
      while (app?.textContent === '' && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 5));
      shown.push(app?.textContent ?? '');
    }
    assert.deepEqual(shown, [
      'Cannot read the input: The embedded data is not valid gzip+base64',
      'Cannot read the input: The embedded data is not valid gzip+base64',
      'Cannot read the input: The embedded data has an unknown encoding: br',
    ]);
  });
});

describe('the data of a page', () => {
  it('reads back as the text that was packed', async () => {
    assert.equal(await unpackText('gzip+base64', await packText(RICH)), RICH);
  });

  it('is refused with a message when it is damaged or has another encoding', async () => {
    await assert.rejects(unpackText('gzip+base64', 'not gzip'), new DocumentError('The embedded data is not valid gzip+base64'));
    await assert.rejects(unpackText('gzip+base64', (await packText(RICH)).slice(0, 200)), new DocumentError('The embedded data is not valid gzip+base64'));
    await assert.rejects(unpackText('br', ''), new DocumentError('The embedded data has an unknown encoding: br'));
  });

  it('counts the rest of a document that one string cannot hold, and names where the browser stopped', async () => {
    const reader = new ReadableStream<string>({ start(controller) { controller.enqueue('abc'); controller.enqueue('de'); controller.close(); } }).getReader();
    assert.deepEqual(await tooLarge(reader, 7, 10), new DocumentError('The document is too large to open. It has 15 characters, and this browser stopped after 7 characters'));
  });
});

describe('Save HTML', () => {
  function open(): { click(role: string): void; root: HTMLElement; picks: string[] } {
    const document = globalThis.document;
    document.body.replaceChildren();
    const root = document.createElement('div');
    document.body.append(root);
    const picks: string[] = [];
    mount({
      root,
      document: parseDocument(RICH),
      parts: { title: 'rich', css: '', js: '', notices: noticesJson() },
      searchDelay: 0,
      host: {
        location: { protocol: 'file:', pathname: '/work/rich.html', reload() {} },
        open() {},
        pick: async () => ({ name: 'rich.html', write: async (content: string) => void picks.push(content) }),
      },
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, setConnect() {}, destroy() {} }),
    });
    const dialog = root.querySelector<HTMLDialogElement>('dialog[data-role="saved-dialog"]');
    if (dialog) {
      dialog.showModal = () => dialog.setAttribute('open', '');
      dialog.close = () => dialog.removeAttribute('open');
    }
    const view = document.defaultView as Window & typeof globalThis;
    return { root, picks, click: (role) => void root.querySelector(`header button[data-role="${role}"]`)?.dispatchEvent(new view.Event('click', { bubbles: true, cancelable: true })) };
  }

  async function until(done: () => boolean): Promise<void> {
    const end = Date.now() + 20_000;
    while (!done() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 5));
  }

  async function downloads(act: () => void, count: number): Promise<string[]> {
    const blobs: Blob[] = [];
    const create = URL.createObjectURL;
    const proto: { click(this: HTMLAnchorElement): void } = Object.getPrototypeOf(document.createElement('a'));
    const original = proto.click;
    URL.createObjectURL = (blob: Blob): string => `blob:${blobs.push(blob)}`;
    proto.click = () => undefined;
    try {
      act();
      await until(() => blobs.length >= count);
    } finally {
      URL.createObjectURL = create;
      proto.click = original;
    }
    assert.equal(blobs.length, count);
    return Promise.all(blobs.map((blob) => blob.text()));
  }

  async function documentOf(html: string): Promise<string> {
    const script = parseHTML(html).document.querySelector('#spdx-data');
    assert.equal(script?.getAttribute('data-encoding'), 'gzip+base64');
    return unpackText('gzip+base64', script?.textContent ?? '');
  }

  it('writes a page that holds the document that Save JSON-LD writes', async () => {
    const page = open();
    const [json, html] = await downloads(() => {
      page.click('save-json');
      page.click('save-html');
    }, 2);
    assert.equal(json, serializeDocument(parseDocument(RICH)));
    assert.equal(await documentOf(html ?? ''), json);
  });

  it('writes the page of Save as', async () => {
    const page = open();
    page.click('save-as');
    await until(() => page.picks.length > 0);
    assert.equal(await documentOf(page.picks[0] ?? ''), serializeDocument(parseDocument(RICH)));
  });
});
