import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext, runInThisContext } from 'node:vm';
import { after, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { streamPage } from '../src/convert/stream.ts';
import { mount } from './support/mount.ts';
import { GRAPH_SCRIPT, pageStart, VALIDATOR_SCRIPT } from '../src/html/page.ts';
import { dataStart, IMAGE_ID, KERNEL_ID } from '../src/html/documents.ts';
import { DocumentError, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import { createElement, setProperty } from '../src/model/edit.ts';
import { loadAssets } from '../src/assets.ts';
import { embeddedJson, fixture, indented, repoPath } from './fixture.ts';
import { tempDir } from './support/temp.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, openableDialogs, pageParts } from './support/page.ts';
import { runCli, type Outcome } from './support/cli.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { loadValidator } from './support/validation.ts';
import { removeElementCascade } from './today/edit.ts';
import { withNewCreationInfo } from './today/edited-export.ts';

const assets = loadAssets(repoPath('dist'));
const SAMPLE = fixture('yocto-like-sample.spdx.json');
const BEFORE = fixture('diff/before.spdx.json');
const AFTER = fixture('diff/after.spdx.json');
let cwd = '';
before(() => {
  cwd = tempDir('spdx3-packed-');
  writeFileSync(join(cwd, 'sample.json'), SAMPLE);
  writeFileSync(join(cwd, 'new.json'), AFTER);
  writeFileSync(join(cwd, 'old &"<>.json'), BEFORE);
});
after(() => rmSync(cwd, { recursive: true, force: true }));

const command = (argv: string[], stdin: string[] = []): Promise<Outcome> => runCli([...argv, '-o', '-'], assets, { stdin, cwd });

async function convert(argv: string[]): Promise<string> {
  const { code, out, err } = await command(argv);
  assert.deepEqual([code, err], [0, '']);
  return out;
}

async function until(done: () => boolean): Promise<void> {
  const end = Date.now() + 20_000;
  while (!done()) {
    assert.ok(Date.now() < end, 'the page did not reach the awaited state in 20 s');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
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

async function written(json: string, options: { lang?: 'ja' } = {}): Promise<string> {
  let out = '';
  await streamPage({ source: [json], page: pageParts({ title: 'sample', ...(options.lang ? { lang: options.lang } : {}) }), assets, licenseTexts: false, vex: [], put: (text) => { out += text; } });
  return out;
}

async function opened(html: string, name: string, onStatus: (line: string) => void = () => undefined): Promise<HTMLElement> {
  const parsed = parseHTML(html).document;
  document.documentElement.lang = parsed.documentElement.lang;
  document.body.innerHTML = parsed.body.innerHTML.replace(/<script id="app-script">[\s\S]*?<\/script>/, '');
  const status = document.querySelector('#app [role="status"]');
  if (status) Object.defineProperty(status, 'textContent', { set: onStatus });
  // main.ts imports the graph, whose library reads WebGL constants when it loads.
  Object.assign(globalThis, { WebGL2RenderingContext: {}, requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined });
  await import(`../src/app/main.ts?${name}`);
  await until(() => !status?.isConnected);
  document.documentElement.lang = '';
  return document.getElementById('app')!;
}

describe('the page', () => {
  it('holds the document, the older one of --diff, and its file name intact', async () => {
    const page = await convert(['new.json', '--diff', 'old &"<>.json']);
    assert.deepEqual([embeddedJson(page), embeddedJson(page, 'base')], [indented(parseDocument(AFTER)), indented(parseDocument(BEFORE))]);
    const app = await opened(page, 'diff');
    assert.ok(app.textContent.includes('old &"<>.json'), app.textContent);
  });

  it('says that it is loading until the document is read, in the language of the page', async () => {
    for (const [html, line] of [[await written(SAMPLE), 'Loading the document…'], [await written(SAMPLE, { lang: 'ja' }), '文書を読み込んでいます…']] as const) {
      assert.equal(parseHTML(html).document.querySelector('#app [role="status"]')?.textContent, line);
      const app = await opened(html, `status-${line}`);
      assert.ok(app.querySelector('header'), app.textContent);
    }
  });

  it('names each step of the opening', async () => {
    const steps = async (args: string[], name: string): Promise<string[]> => {
      const seen: string[] = [];
      await opened(await convert(args), name, (line) => seen.push(line));
      return seen;
    };
    assert.deepEqual(await steps(['sample.json'], 'steps'), ['Reading the document… (step 1 of 2)', 'Preparing the tables… (step 2 of 2)']);
    assert.deepEqual(await steps(['new.json', '--diff', 'old &"<>.json', '--lang', 'ja'], 'steps-diff'), ['文書を読み込んでいます… (4 段階中 1)', '表を準備しています… (4 段階中 2)', '古い文書を読み込んでいます… (4 段階中 3)', '文書を比較しています… (4 段階中 4)']);
  });

  it('removes its data, and Export JSON-LD and Export HTML write the document in input order', async () => {
    const app = await opened(await written(SAMPLE), 'order');
    assert.equal(document.querySelectorAll(`#${KERNEL_ID}, #${IMAGE_ID.main}`).length, 0);
    const click = (role: string): void => void app.querySelector(`header button[data-role="${role}"]`)?.dispatchEvent(new Event('click', { bubbles: true }));
    const [json, exported] = await downloads(() => {
      click('export-json');
      click('export-html');
    }, 2);
    assert.equal(json, indented(parseDocument(SAMPLE)));
    assert.match(exported ?? '', /<p role="status">/);
    assert.equal(embeddedJson(exported ?? ''), json);
  });

  it('validates the document by the validator in its text, also when the browser draws no frame', async (t) => {
    const page = await convert(['sample.json']);
    // linkedom runs no script element.
    t.mock.method(document.head, 'append', (script: HTMLScriptElement) => void runInThisContext(script.textContent ?? ''));
    const app = await opened(page, 'no-frames');
    const section = app.querySelector<HTMLElement>('#validation');
    await until(() => section?.dataset['state'] !== 'pending');
    assert.equal(section?.dataset['state'], 'done');
  });

  it('writes the graph code and the validator into the page of Export HTML', async () => {
    const page = await convert(['sample.json']);
    const app = await opened(page, 'code-texts');
    const [exported] = await downloads(() => void app.querySelector('header button[data-role="export-html"]')?.dispatchEvent(new Event('click', { bubbles: true })), 1);
    for (const { id } of [GRAPH_SCRIPT, VALIDATOR_SCRIPT]) {
      const code = (html: string): string => parseHTML(html).document.getElementById(id)?.textContent ?? '';
      assert.ok(code(page).length > 0);
      assert.equal(code(exported ?? '') === code(page), true, id);
    }
  });

  it('says that it cannot read a document whose data is lost or damaged', async (t) => {
    const logged = t.mock.method(console, 'error', () => undefined);
    const page = await written(SAMPLE), start = dataStart(IMAGE_ID.main), at = page.indexOf(start) + start.length, end = page.indexOf('<', at);
    const shown: string[] = [];
    for (const [name, data] of [['empty', ''], ['not base64', 'not*base64'], ['truncated', page.slice(at, at + 200)], ['another byte', `${page.slice(at, at + 400)}AAAA${page.slice(at + 404, end)}`]] as const) {
      shown.push((await opened(page.slice(0, at) + data + page.slice(end), `damaged-${name}`)).textContent);
    }
    assert.deepEqual(shown, Array.from({ length: 4 }, () => 'Cannot read the input. The file is damaged or cut off. Get it again'));
    assert.equal(logged.mock.callCount(), 4);
  });

  it('says so when the end of the page is missing', async (t) => {
    t.mock.method(console, 'error', () => undefined);
    const page = await written(SAMPLE);
    assert.match((await opened(page.slice(0, page.indexOf('<i id="page-end"')), 'cut-off')).textContent, /cut off/);
  });

  it('says so also when the program itself is cut off, and only then', async () => {
    const page = await written(SAMPLE);
    for (const [html, isCut] of [[page.slice(0, page.indexOf('<script id="app-script">') + 30), true], [page, false]] as const) {
      const cut = parseHTML(html).document, before = cut.body.textContent;
      let onLoad = (): void => assert.fail('the page waits for no load');
      runInNewContext(cut.querySelector('head script')?.textContent ?? '', { document: cut, addEventListener: (type: string, listener: () => void) => { if (type === 'load') onLoad = listener; } });
      onLoad();
      if (isCut) assert.match(cut.body.textContent, /cut off/);
      else assert.equal(cut.body.textContent, before);
    }
  });

  it('says that it needs a newer browser in a browser without DecompressionStream or CompressionStream', async () => {
    for (const name of ['DecompressionStream', 'CompressionStream'] as const) {
      const stream = globalThis[name];
      Reflect.deleteProperty(globalThis, name);
      try {
        const app = await opened(await written(SAMPLE), `old-browser-${name}`);
        assert.equal(app.textContent, 'This browser cannot open or export this page. Open it in a newer browser', name);
      } finally {
        Object.assign(globalThis, { [name]: stream });
      }
    }
  });
});

describe('Export JSON-LD', () => {
  const wholeText = (doc: SpdxDocument): string => `${JSON.stringify(doc.root, null, 2)}\n`;
  const pieces = (source: string): string[] => {
    const doc = parseDocument(source, { onInexactNumber: () => {} });
    return [indented(doc), wholeText(doc)];
  };

  it('writes in pieces the bytes of the whole indented JSON that it wrote before, for every document that a page holds', () => {
    const agl = repoPath('fixtures/external/agl/agl-ivi-demo-flutter-qemux86-64-20261213034422.spdx.json');
    const odd = '{"z":0,"__proto__":{"a":1},"@graph":[{"type":"Package","name":"\u2028</script><!--","__proto__":{"x":[]},"n":1.000000000000000000001,"big":12345678901234567890,"e":1e400,"o":{"":{},"l":[]}}],"after":["\u2029",{"k":null}]}';
    const sources = [SAMPLE, AFTER, '{"@graph":[]}', '{"@context":"c","@graph":[],"tail":1}', odd, ...(existsSync(agl) ? [readFileSync(agl, 'utf8')] : [])];
    for (const source of sources) {
      const [now, before] = pieces(source);
      assert.equal(now === before, true, source.slice(0, 80));
    }
  });

  it('writes the bytes that it wrote before after edits, creations, deletions and the new CreationInfo', () => {
    const initial = parseDocument(SAMPLE);
    let doc = setProperty(initial, 1, 'name', 'renamed \u2028 </script>');
    doc = createElement(doc, { type: 'software_Package', name: 'new' });
    doc = removeElementCascade(doc, 2, true).document;
    const editedExport = withNewCreationInfo(initial, doc, { now: new Date(0), version: '0.0.0', renames: new Map() });
    assert.ok(editedExport);
    for (const each of [doc, editedExport.document]) assert.equal(indented(each) === wholeText(each), true);
  });

  it('never meets an element of @graph that is not an object, which no page holds', () => {
    assert.throws(() => parseDocument('{"@graph":[{"type":"X"},1,null]}'), new DocumentError('Each item of @graph must be an object'));
  });
});

describe('Export HTML', () => {
  function open(): { click(role: string): void; root: HTMLElement; picks: string[] } {
    const document = globalThis.document;
    const root = freshRoot();
    const picks: string[] = [];
    mount({
      root,
      document: parseDocument(SAMPLE),
      parts: pageParts({ title: 'sample' }),
      searchDelay: 0,
      host: {
        location: { protocol: 'file:', pathname: '/work/sample.html', reload() {} },
        open() {},
        pick: async () => ({ name: 'sample.html', write: async (content: Blob) => void picks.push(await content.text()) }),
      },
      grid: mountPlainGrid,
      loadValidator,
      attachGraph: () => fakeGraph(),
    });
    openableDialogs(root);
    const view = document.defaultView as Window & typeof globalThis;
    return { root, picks, click: (role) => void root.querySelector(`header button[data-role="${role}"]`)?.dispatchEvent(new view.Event('click', { bubbles: true, cancelable: true })) };
  }


  it('writes a page that holds the document that Export JSON-LD writes', async () => {
    const page = open();
    const [json, html] = await downloads(() => {
      page.click('export-json');
      page.click('export-html');
    }, 2);
    assert.equal(json, indented(parseDocument(SAMPLE)));
    assert.equal(await embeddedJson(html ?? ''), json);
  });

  it('writes the page of Export as', async () => {
    const page = open();
    page.click('export-as');
    await until(() => page.picks.length > 0);
    assert.equal(await embeddedJson(page.picks[0] ?? ''), indented(parseDocument(SAMPLE)));
  });
});

it('puts the policy in the head, before every script and style', () => {
  const head = parseHTML(pageStart({ title: 'T', css: 'c', js: 'j', graph: '', validator: '', notices: '{}' }, '')).document.head;
  const at = (selector: string): number => [...head.children].findIndex((child) => child.matches(selector));
  assert.ok(at('meta[http-equiv="Content-Security-Policy"]') !== -1 && at('meta[http-equiv="Content-Security-Policy"]') < at('script, style'));
});
