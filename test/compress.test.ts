import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { run } from '../src/cli/run.ts';
import { mount } from '../src/app/mount.ts';
import { escapeJsonForScript } from '../src/html/escape.ts';
import { packText, unpackText } from '../src/html/packed.ts';
import { DocumentError, parseDocument, serializeDocument } from '../src/model/document.ts';
import { fixture, licenseTexts, noticesJson, repoPath } from './fixture.ts';

const dist = (name: string): string => readFileSync(repoPath('dist', name), 'utf8');
const assets = { css: dist('app.css'), js: dist('app.js'), notices: dist('notices.json'), defaultConfig: dist('default-columns.yaml'), licenseTexts };
const RICH = fixture('rich-sample.spdx.json');
const BEFORE = fixture('diff/before.spdx.json');
const AFTER = fixture('diff/after.spdx.json');
const BLOCK = /<script type="application\/octet-stream" (id="(?:spdx-data|diff-base)"[^>]*) data-encoding="gzip\+base64">([^<]*)<\/script>/g;

let cwd = '';
before(() => {
  cwd = mkdtempSync(join(tmpdir(), 'spdx3-compress-'));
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

// The page as the command writes it without --compress: each packed block back to JSON-LD text.
function unpacked(html: string): string {
  return html.replace(BLOCK, (_, attributes: string, data: string) => `<script type="application/ld+json" ${attributes}>${escapeJsonForScript(gunzipSync(Buffer.from(data, 'base64')).toString())}</script>`);
}

describe('--compress', () => {
  it('writes the document as gzip in base64, and the page is otherwise the one without the option', async () => {
    const plain = await convert(['rich.json']);
    const packed = await convert(['rich.json', '--compress']);
    assert.equal([...packed.matchAll(BLOCK)].length, 1);
    assert.equal(packed.includes('"@graph"'), false);
    assert.ok(packed.length < plain.length);
    assert.equal(unpacked(packed), plain);
  });

  it('compresses the older document of --diff too', async () => {
    const plain = await convert(['new.json', '--diff', 'old.json']);
    const packed = await convert(['new.json', '--diff', 'old.json', '--compress']);
    assert.deepEqual([...packed.matchAll(BLOCK)].map((match) => match[1]), ['id="spdx-data"', 'id="diff-base" data-name="old.json"']);
    assert.equal(unpacked(packed), plain);
  });

  it('is off by default', async () => {
    const data = parseHTML(await convert(['rich.json'])).document.querySelector('#spdx-data');
    assert.deepEqual([data?.getAttribute('type'), data?.getAttribute('data-encoding')], ['application/ld+json', null]);
  });
});

describe('the data of a compressed page', () => {
  it('reads back as the text that was packed', async () => {
    assert.equal(await unpackText('gzip+base64', await packText(RICH)), RICH);
  });

  it('is refused with a message when it is damaged or has another encoding', async () => {
    await assert.rejects(unpackText('gzip+base64', 'not gzip'), new DocumentError('The embedded data is not valid gzip+base64'));
    await assert.rejects(unpackText('gzip+base64', (await packText(RICH)).slice(0, 200)), new DocumentError('The embedded data is not valid gzip+base64'));
    await assert.rejects(unpackText('br', ''), new DocumentError('The embedded data has an unknown encoding: br'));
  });
});

describe('Save HTML on a compressed page', () => {
  function open(): { click(role: string): void; root: HTMLElement; picks: string[] } {
    const document = globalThis.document;
    document.body.replaceChildren();
    const root = document.createElement('div');
    document.body.append(root);
    const picks: string[] = [];
    mount({
      root,
      document: parseDocument(RICH),
      parts: { title: 'rich', css: '', js: '', notices: noticesJson(), packed: true },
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

  async function downloads(act: () => void, count: number): Promise<string[]> {
    const blobs: Blob[] = [];
    const create = URL.createObjectURL;
    const proto: { click(this: HTMLAnchorElement): void } = Object.getPrototypeOf(document.createElement('a'));
    const original = proto.click;
    URL.createObjectURL = (blob: Blob): string => `blob:${blobs.push(blob)}`;
    proto.click = () => undefined;
    try {
      act();
      for (let turn = 0; turn < 1000 && blobs.length < count; turn += 1) await new Promise((resolve) => setImmediate(resolve));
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

  it('writes a compressed page that holds the document that Save JSON-LD writes', async () => {
    const page = open();
    const [json, html] = await downloads(() => {
      page.click('save-json');
      page.click('save-html');
    }, 2);
    assert.equal(json, serializeDocument(parseDocument(RICH)));
    assert.equal(await documentOf(html ?? ''), json);
  });

  it('writes a compressed page from Save as', async () => {
    const page = open();
    page.click('save-as');
    for (let turn = 0; turn < 1000 && page.picks.length === 0; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(await documentOf(page.picks[0] ?? ''), serializeDocument(parseDocument(RICH)));
  });
});
