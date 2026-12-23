import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { streamPage } from '../src/cli/stream.ts';
import { run } from '../src/cli/run.ts';
import { mount } from '../src/app/mount.ts';
import { tabCounts } from '../src/model/tables.ts';
import { savedPage } from '../src/html/page.ts';
import { partsInHtml } from '../src/parts/index.ts';
import { ROOT_ID } from '../src/html/documents.ts';
import { DocumentError, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { createElement, removeElementCascade, setProperty } from '../src/model/edit.ts';
import { stampEdited } from '../src/model/stamp.ts';
import { embeddedJson, fixture, licenseTexts, noticesJson, repoPath, indented } from './fixture.ts';
import { InProcessBlobWorker } from './support/in-process-blob-worker.ts';
import { tempDir } from './support/temp.ts';

const dist = (name: string): string => readFileSync(repoPath('dist', name), 'utf8');
const assets = { css: dist('app.css'), js: dist('app.js'), graph: dist('graph.js'), notices: dist('notices.json'), defaultConfig: dist('default-columns.yaml'), licenseTexts };
const RICH = fixture('rich-sample.spdx.json');
const RICH_PACKAGES = tabCounts(parseDocument(RICH), null).packages;
const BEFORE = fixture('diff/before.spdx.json');
const AFTER = fixture('diff/after.spdx.json');
const partsOf = (html: string): { doc: string; group: string | undefined; data: string }[] =>
  (['main', 'base'] as const).flatMap((doc) => partsInHtml(html, doc, ROOT_ID[doc]).parts.map(({ group, data }) => ({ doc, group, data })));
const decompressed = (html: string): Promise<string[]> => Promise.all(partsOf(html).map(async ({ doc, group, data }) => `${doc} ${group} ${gunzipSync(Buffer.from(data, 'base64')).toString()}`));

let cwd = '';
before(() => {
  cwd = tempDir('spdx3-packed-');
  writeFileSync(join(cwd, 'rich.json'), RICH);
  writeFileSync(join(cwd, 'new.json'), AFTER);
  writeFileSync(join(cwd, 'old &"<>.json'), BEFORE);
});
after(() => rmSync(cwd, { recursive: true, force: true }));

async function command(argv: string[], stdin: string[] = []): Promise<{ code: number; out: string; err: string }> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  stderr.on('data', (chunk: Buffer) => { err += chunk.toString(); });
  const code = await run([...argv, '-o', '-'], { stdin, stdout, stderr, cwd, stdinIsTTY: false }, assets);
  return { code, out, err };
}

async function convert(argv: string[]): Promise<string> {
  const { code, out, err } = await command(argv);
  assert.deepEqual([code, err], [0, '']);
  return out;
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

async function written(json: string, options: { partCharacters?: number; lang?: 'ja' } = {}): Promise<string> {
  const sink = new PassThrough();
  let out = '';
  sink.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  await streamPage({ source: [json], page: { title: 'rich', css: '', js: '', graph: '', notices: noticesJson(), ...(options.lang ? { lang: options.lang } : {}) }, list: null, vex: [], sink, ...(options.partCharacters ? { partCharacters: options.partCharacters } : {}) });
  return out;
}

async function opened(html: string, name: string, worker: unknown = InProcessBlobWorker): Promise<{ app: HTMLElement | null; shown: string[]; status: Element | null }> {
  const parsed = parseHTML(html).document;
  document.documentElement.lang = parsed.documentElement.lang;
  document.body.innerHTML = parsed.body.innerHTML.replace(/<script id="app-script">[\s\S]*?<\/script>/, '');
  const shown: string[] = [];
  const status = document.querySelector('#app [role="status"]');
  if (status) Object.defineProperty(status, 'textContent', { set: (value: string) => void shown.push(value), get: () => shown.at(-1) ?? '' });
  // main.ts imports the graph, whose library reads WebGL constants when it loads.
  Object.assign(globalThis, { WebGL2RenderingContext: {}, Worker: worker });
  await import(`../src/app/main.ts?${name}`);
  const app = document.getElementById('app');
  await until(() => Boolean(app?.querySelector('header')) || !app?.querySelector('[role="status"]'));
  document.documentElement.lang = '';
  return { app, shown, status };
}

describe('the page', () => {
  it('holds the document in parts of gzip in base64, one group of each tab', async () => {
    const page = await convert(['rich.json']);
    assert.deepEqual(new Set(partsOf(page).map((part) => part.doc)), new Set(['main']));
    assert.equal(page.includes('id="spdx-data"'), false);
    assert.equal(await embeddedJson(page), indented(parseDocument(RICH)));
  });

  it('holds the JSON of the parts that the page writes for the same document', async () => {
    const page = await convert(['rich.json']);
    const saved = (await savedPage({ title: 'rich', css: '', js: '', graph: '', notices: '' }, parseDocument(RICH))).join('');
    assert.deepEqual(await decompressed(page), await decompressed(saved));
  });

  it('holds the older document of --diff in parts too, and its file name intact', async () => {
    const page = await convert(['new.json', '--diff', 'old &"<>.json']);
    assert.deepEqual(new Set(partsOf(page).map((part) => part.doc)), new Set(['main', 'base']));
    assert.deepEqual([await embeddedJson(page), await embeddedJson(page, 'base')], [indented(parseDocument(AFTER)), indented(parseDocument(BEFORE))]);
    const { app } = await opened(page, 'diff');
    assert.ok(app?.textContent?.includes('old &"<>.json'), app?.textContent ?? '');
  });

  it('says that it is loading, then which part it reads, until the document is read, in the language of the page', async () => {
    const english = await written(RICH, { partCharacters: 4000 });
    const japanese = await written(RICH, { partCharacters: 4000, lang: 'ja' });
    const status = (html: string): string | undefined => parseHTML(html).document.querySelector('#app [role="status"]')?.textContent;
    assert.deepEqual([status(english), status(japanese)], ['Loading the document…', '文書を読み込んでいます…']);
    const parts = english.match(/class="jsonld-part"/g)?.length ?? 0;
    assert.ok(parts > 10);
    const numbers = Array.from({ length: parts }, (_, at) => at + 1);
    for (const [html, lang, line] of [[english, 'en', (k: number) => `Reading part ${k} of ${parts}…`], [japanese, 'ja', (k: number) => `${parts} 個中 ${k} 個目の部分を読み込んでいます…`]] as const) {
      const { app, shown, status: shownStatus } = await opened(html, `status-${lang}`);
      assert.deepEqual(shown, numbers.map(line));
      assert.ok(app?.querySelector('header'), app?.textContent ?? '');
      assert.equal(shownStatus?.isConnected, false);
    }
  });

  it('reads parts of each tab, removes them, and Save JSON-LD and Save HTML write the document in input order', async () => {
    const html = await written(RICH, { partCharacters: 4000 });
    const groups = partsOf(html).map((part) => part.group);
    assert.ok(groups.length > 10 && new Set(groups).size >= 5, groups.join(' '));
    const { app } = await opened(html, 'order');
    assert.ok(app?.querySelector('header'), app?.textContent ?? '');
    assert.equal(document.querySelectorAll('script.jsonld-part').length, 0);
    const click = (role: string): void => void app?.querySelector(`header button[data-role="${role}"]`)?.dispatchEvent(new Event('click', { bubbles: true }));
    const [json, saved] = await downloads(() => {
      click('save-json');
      click('save-html');
    }, 2);
    assert.equal(json, indented(parseDocument(RICH)));
    assert.match(saved ?? '', /<p role="status">/);
    assert.equal(await embeddedJson(saved ?? ''), json);
  });

  it('says that it cannot read a document that lost a part, as a page saved from the browser after it read its parts', async () => {
    const html = await written(RICH, { partCharacters: 4000 });
    const { app } = await opened(html.replace(/<script type="application\/octet-stream" class="jsonld-part"[^>]*>[^<]*<\/script>\n/, ''), 'lost');
    assert.equal(app?.textContent, 'Cannot read the input: The parts of the document are incomplete or damaged');
  });

  it('says that it cannot read parts of another version', async () => {
    const { app } = await opened((await written(RICH)).replace('data-version="1"', 'data-version="2"'), 'version');
    assert.equal(app?.textContent, 'Cannot read the input: The document has parts of version 2, and this reader reads version 1');
  });

  it('says that a part is damaged or has an encoding that it cannot read', async () => {
    const page = await convert(['rich.json']);
    const first = /(<script type="application\/octet-stream" class="jsonld-part"[^>]*) data-encoding="gzip\+base64">([^<]*)</.exec(page);
    const replaced = (encoding: string, data: string): string => page.replace(first?.[0] ?? '', `${first?.[1]} data-encoding="${encoding}">${data}<`);
    const shown: string[] = [];
    for (const [name, encoding, data] of [['damaged', 'gzip+base64', 'not*base64'], ['truncated', 'gzip+base64', (first?.[2] ?? '').slice(0, 200)], ['brotli', 'br', '']] as const) {
      shown.push((await opened(replaced(encoding, data), name)).app?.textContent ?? '');
    }
    assert.deepEqual(shown, [
      'Cannot read the input: A part is not valid gzip+base64',
      'Cannot read the input: A part is not valid gzip+base64',
      'Cannot read the input: A part has an unknown encoding: br',
    ]);
  });

  it('opens a document that needs more memory than the browser gives a page without its whole model, with the count of each tab', async () => {
    Object.defineProperty(performance, 'memory', { configurable: true, value: { jsHeapSizeLimit: 1_000_000 } });
    try {
      const { app } = await opened(await written(RICH), 'heap');
      assert.equal(app?.querySelector('#tab-packages .tab-count')?.textContent, String(RICH_PACKAGES));
    } finally {
      Reflect.deleteProperty(performance, 'memory');
    }
  });

  it('reads only the newer document of a --diff page past the memory of the page, and says that the comparison is not available yet', async () => {
    Object.defineProperty(performance, 'memory', { configurable: true, value: { jsHeapSizeLimit: 1_000 } });
    try {
      const page = await convert(['new.json', '--diff', 'old &"<>.json']);
      const { app, shown } = await opened(page, 'heap-diff');
      const parts = partsOf(page).filter((part) => part.doc === 'main').length;
      assert.deepEqual(shown, Array.from({ length: parts }, (_, at) => `Reading part ${at + 1} of ${parts}…`));
      assert.match(app?.querySelector('.large-notice')?.textContent ?? '', /^The comparison with the older document is not available yet/);
    } finally {
      Reflect.deleteProperty(performance, 'memory');
    }
  });

  it('names the workers as the cause when a page past the memory of the page cannot start them', async () => {
    Object.defineProperty(performance, 'memory', { configurable: true, value: { jsHeapSizeLimit: 1_000 } });
    class BlockedWorker {
      constructor() {
        throw new Error('Refused to create a worker');
      }
    }
    try {
      for (const lang of ['en', 'ja'] as const) {
        const { app } = await opened(await written(RICH, lang === 'ja' ? { lang } : {}), `heap-blocked-${lang}`, BlockedWorker);
        assert.match(app?.textContent ?? '', lang === 'en' ? /^This page cannot start the background threads \(Web Workers\).*: Refused to create a worker\./ : /^この大きさの文書を読むバックグラウンドのスレッド.*: Refused to create a worker。/);
      }
    } finally {
      Reflect.deleteProperty(performance, 'memory');
    }
  });

  it('says that it needs a newer browser in a browser without DecompressionStream or CompressionStream', async () => {
    for (const name of ['DecompressionStream', 'CompressionStream'] as const) {
      const stream = globalThis[name];
      Reflect.deleteProperty(globalThis, name);
      try {
        const { app } = await opened(await written(RICH), `old-browser-${name}`);
        assert.equal(app?.textContent, 'This browser cannot open or save this page. Open it in a newer browser', name);
      } finally {
        Object.assign(globalThis, { [name]: stream });
      }
    }
  });

  it('has no option for its format', async () => {
    const { code, out } = await command(['rich.json', '--chunked']);
    assert.deepEqual([code, out], [1, '']);
  });
});

describe('Save JSON-LD', () => {
  const wholeText = (doc: SpdxDocument): string => `${JSON.stringify(doc.root, null, 2)}\n`;
  const pieces = (source: string): string[] => {
    const doc = parseDocument(source, { onInexactNumber: () => {} });
    return [indented(doc), wholeText(doc)];
  };

  it('writes in pieces the bytes of the whole indented JSON that it wrote before, for every document that a page holds', () => {
    const agl = repoPath('fixtures/external/agl/agl-ivi-demo-flutter-qemux86-64-20261213034422.spdx.json');
    const odd = '{"z":0,"__proto__":{"a":1},"@graph":[{"type":"Package","name":"\u2028</script><!--","__proto__":{"x":[]},"n":1.000000000000000000001,"big":12345678901234567890,"e":1e400,"o":{"":{},"l":[]}}],"after":["\u2029",{"k":null}]}';
    const sources = [RICH, AFTER, '{"@graph":[]}', '{"@context":"c","@graph":[],"tail":1}', odd, ...(existsSync(agl) ? [readFileSync(agl, 'utf8')] : [])];
    for (const source of sources) {
      const [now, before] = pieces(source);
      assert.equal(now === before, true, source.slice(0, 80));
    }
  });

  it('writes the bytes that it wrote before after edits, creations, deletions and the stamp', () => {
    const initial = parseDocument(RICH);
    let doc = setProperty(initial, 1, 'name', 'renamed \u2028 </script>');
    doc = createElement(doc, { type: 'software_Package', name: 'new' });
    doc = removeElementCascade(doc, 2, true).document;
    const stamp = stampEdited(initial, doc, { now: new Date(0), version: '0.0.0', renames: new Map() });
    assert.ok(stamp);
    for (const each of [doc, stamp.document]) assert.equal(indented(each) === wholeText(each), true);
  });

  it('never meets an element of @graph that is not an object, which no page holds', () => {
    assert.throws(() => parseDocument('{"@graph":[{"type":"X"},1,null]}'), new DocumentError('Each element of @graph must be an object'));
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
      parts: { title: 'rich', css: '', js: '', graph: '', notices: noticesJson() },
      searchDelay: 0,
      host: {
        location: { protocol: 'file:', pathname: '/work/rich.html', reload() {} },
        open() {},
        pick: async () => ({ name: 'rich.html', write: async (content: Blob) => void picks.push(await content.text()) }),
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


  it('writes a page that holds the document that Save JSON-LD writes', async () => {
    const page = open();
    const [json, html] = await downloads(() => {
      page.click('save-json');
      page.click('save-html');
    }, 2);
    assert.equal(json, indented(parseDocument(RICH)));
    assert.equal(await embeddedJson(html ?? ''), json);
  });

  it('writes the page of Save as', async () => {
    const page = open();
    page.click('save-as');
    await until(() => page.picks.length > 0);
    assert.equal(await embeddedJson(page.picks[0] ?? ''), indented(parseDocument(RICH)));
  });
});
