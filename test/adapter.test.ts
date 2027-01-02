import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { loadAssets } from '../src/assets.ts';
import { startServer } from '../src/cli/serve.ts';
import { pagePolicy } from '../src/html/page.ts';
import { embeddedJson, repoPath } from './fixture.ts';
import { runCli, type Outcome } from './support/cli.ts';
import { tempDir } from './support/temp.ts';

const assets = loadAssets(repoPath('dist'));
const element = (id: string, more: object = {}): object => ({ type: 'software_Package', spdxId: id, creationInfo: '_:info', name: id, ...more });
const documentOf = (...elements: object[]): string => JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' },
    { type: 'Person', spdxId: 'urn:ann', creationInfo: '_:info', name: 'Ann' },
    { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', name: 'sample', rootElement: elements.map((one) => (one as { spdxId: string }).spdxId) },
    ...elements,
  ],
});
const LOADED = documentOf(element('urn:p'));
const ADAPTER = 'globalThis.spdx3tohtmlAdapter = {};';

let cwd = '';
before(() => {
  cwd = tempDir('spdx3-adapter-');
  writeFileSync(join(cwd, 'a.js'), ADAPTER);
  writeFileSync(join(cwd, 'in.json'), documentOf(element('urn:embedded')));
});
after(() => rmSync(cwd, { recursive: true, force: true }));
const command = (argv: string[], more: Parameters<typeof runCli>[2] = {}): Promise<Outcome> => runCli([...argv, '-o', '-'], assets, { cwd, ...more });
const policyOf = (html: string): string | null | undefined => parseHTML(html).document.querySelector('meta[http-equiv]')?.getAttribute('content');

describe('the options of the adapter', () => {
  it('embed the file as it is before the program, and change connect-src only', async () => {
    const plain = await command(['in.json']), page = await command(['in.json', '--adapter', 'a.js', '--license-texts', 'off']);
    assert.deepEqual([page.code, page.err], [0, '']);
    assert.equal(page.out, plain.out.replace('<div id="app">', '<div id="app" data-adapter="on">').replace('<script id="app-script">', () => `<script id="adapter-script">${ADAPTER}</script>\n<script id="app-script">`));
    assert.doesNotMatch(plain.out.replace(/<script id="app-script">[\s\S]*?<\/script>/, ''), /adapter-script|data-adapter/);
    for (const [sources, connect] of [[['self'], "'self'"], [['https://a-1.example:8443', 'self', 'self'], "https://a-1.example:8443 'self'"], [['http://localhost:3000', 'http://127.0.0.1'], 'http://localhost:3000 http://127.0.0.1']] as const) {
      const { out } = await command(['--adapter', 'a.js', ...sources.flatMap((source) => ['--adapter-connect', source])]);
      assert.equal(policyOf(out), pagePolicy().replace("connect-src 'none'", `connect-src ${connect}`));
    }
  });

  it('refuse a source that is not self or an origin', async () => {
    for (const source of ['*', 'https://*.example.com', 'https://a.com/', 'https://a.com/x', 'https://a.com?x', 'https://u:p@a.com', 'http://a.com', 'https://a.com;x', 'https://a.com,b', "https://a.com'", 'https://a.com%2A', 'https://a.com b', 'https://a..com', 'https://-a.com', 'https://a.com:0', 'https://a.com:65536', 'https://A.com', 'https://a.com\n', "'self'", 'ws://a.com', 'https://', '']) {
      const { code, err } = await command(['--adapter', 'a.js', `--adapter-connect=${source}`]);
      assert.equal(code, 2, source);
      assert.match(err, /^Invalid value of --adapter-connect: /, source);
    }
    const alone = await command(['in.json', '--adapter-connect', 'self']);
    assert.deepEqual([alone.code, alone.err], [2, '--adapter-connect needs --adapter\n']);
  });

  it('refuse a file that a script element cannot contain, and run none', async () => {
    const refusals: [string | Uint8Array, RegExp][] = [
      ['"</SCRIPT>"', /contains <\/SCRIPT, .* write <\\\/SCRIPT/], ['"</script"', /contains <\/script/], ['x <!-- y', /contains <!--/], ['"\0"', /NUL/], [Uint8Array.of(0x22, 0xff, 0x22), /not UTF-8/],
    ];
    for (const [content, message] of refusals) {
      writeFileSync(join(cwd, 'bad.js'), content);
      const { code, out, err } = await command(['in.json', '--adapter', 'bad.js']);
      assert.deepEqual([code, out], [2, '']);
      assert.match(err, message);
    }
    assert.deepEqual(await command(['--adapter', 'none.js']), { code: 2, out: '', err: 'Cannot read the adapter file\n' });
    writeFileSync(join(cwd, 'runs.js'), `require('node:fs').writeFileSync(${JSON.stringify(join(cwd, 'marker'))}, '')`);
    assert.equal((await command(['--adapter', 'runs.js'])).code, 0);
    assert.equal(existsSync(join(cwd, 'marker')), false);
  });

  it('read no standard input, and write no document without an input file', async () => {
    let reads = 0;
    const stdin = { [Symbol.iterator]: () => { reads += 1; return [LOADED][Symbol.iterator](); } };
    const { code, out, err } = await command(['--adapter', 'a.js'], { stdin, stdinIsTTY: true });
    assert.deepEqual([code, err, reads], [0, '', 0]);
    const page = parseHTML(out).document;
    assert.deepEqual([page.getElementById('image'), page.title], [null, 'spdx3tohtml']);
    assert.ok(page.getElementById('kernel') && page.getElementById('page-end'));
  });

  it('do not overwrite the adapter file', async () => {
    assert.deepEqual(await runCli(['in.json', '--adapter', 'a.js', '-o', 'a.js'], assets, { cwd }), { code: 2, out: '', err: 'The output path is the file that --adapter names\n' });
  });

  it('give the server the policy of the page', async () => {
    const policy = pagePolicy("'self'"), server = await startServer('<p>page</p>', 0, policy);
    try {
      assert.equal((await fetch(server.url)).headers.get('content-security-policy'), policy);
    } finally {
      await server.close();
    }
  });
});

const until = async (done: () => boolean): Promise<void> => {
  for (const end = Date.now() + 20_000; !done();) {
    assert.ok(Date.now() < end, `the page did not reach the awaited state in 20 s: ${document.getElementById('app')?.textContent.slice(0, 300)}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};
const scope = globalThis as { spdx3tohtmlAdapter?: unknown };
let pages = 0;
// main.ts never unmounts its page, so each test removes the listeners that the page left on the document.
const listening: Parameters<Document['addEventListener']>[] = [], { addEventListener } = document;
before(() => {
  document.addEventListener = function listen(this: Document, ...args: Parameters<Document['addEventListener']>) {
    listening.push(args);
    addEventListener.apply(this, args);
  };
});
after(() => { document.addEventListener = addEventListener; });

// Opens the page as a browser does, with `adapter` in place of what its script assigns.
async function opened(argv: string[], adapter: unknown) {
  const { code, out, err } = await command(argv);
  assert.deepEqual([code, err], [0, '']);
  const parsed = parseHTML(out).document;
  document.documentElement.lang = parsed.documentElement.lang;
  document.title = parsed.title;
  document.body.innerHTML = parsed.body.innerHTML.replace(/<script id="app-script">[\s\S]*?<\/script>/, '');
  Object.assign(globalThis, { WebGL2RenderingContext: {}, requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined });
  scope.spdx3tohtmlAdapter = adapter;
  await import(`../src/app/main.ts?adapter-${pages += 1}`);
  const app = document.getElementById('app')!;
  const find = <T extends HTMLElement = HTMLElement>(role: string): T | null => app.querySelector<T>(`[data-role="${role}"]`);
  const click = (role: string): void => {
    const button = find(role);
    assert.ok(button, role);
    button.dispatchEvent(new Event('click', { bubbles: true }));
  };
  const edit = (value: string): void => {
    click('mode-edit');
    click('packages-view');
    app.querySelector('[data-role="card-row"]')!.dispatchEvent(new Event('click', { bubbles: true }));
    const field = app.querySelector<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]');
    assert.ok(field, 'no field of the name');
    field.value = value;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const packageNames = (): string[] => {
    click('packages-view');
    return [...app.querySelectorAll('[data-role="card-row"] strong')].map(({ textContent }) => textContent);
  };
  const status = (): string => app.querySelector('[role="status"]')?.textContent ?? '';
  return { app, find, click, edit, packageNames, status, html: out, isOpen: () => find('details-panel-toggle') !== null, notice: () => (find('export-notice')?.hidden === false ? find('export-notice-text')?.textContent : null) };
}
const VIEWER = ['--adapter', 'a.js'];
const version = { apiVersion: 1 };

afterEach(() => {
  for (const args of listening.splice(0)) document.removeEventListener(...args);
  delete scope.spdx3tohtmlAdapter;
  document.documentElement.lang = '';
});

describe('the adapter in the page', () => {
  it('loads the document, and gives its title to the page', async () => {
    let self: unknown;
    const adapter = { ...version, name: 'Shelf', load(this: unknown, { signal }: { signal: AbortSignal }) { self = this; assert.ok(signal instanceof AbortSignal); return Promise.resolve({ text: LOADED, title: 'From <b>the shelf</b>' }); } };
    const page = await opened(VIEWER, adapter);
    await until(page.isOpen);
    assert.equal(self, adapter);
    assert.deepEqual([document.title, page.find('app-title')?.textContent, page.find('adapter-name')?.textContent, page.find('save'), page.app.querySelector('b')], ['From <b>the shelf</b>', 'From <b>the shelf</b>', 'Adapter: Shelf', null, null]);
    assert.deepEqual(page.packageNames(), ['urn:p']);
    assert.ok(page.find('export-json'));
  });

  it('compares a loaded document with a ring of elements without a name, which the command refuses', async () => {
    const ring = (...ids: string[]): string => documentOf(element('urn:p'), ...ids.map((id, at) => ({ type: 'software_Sbom', spdxId: id, creationInfo: '_:info', element: [ids[(at + 1) % ids.length]] })));
    const text = ring('urn:a', 'urn:b');
    writeFileSync(join(cwd, 'ring.json'), text);
    assert.equal((await command(['ring.json'])).code, 2);
    const page = await opened([...VIEWER, '--diff', 'in.json'], { ...version, load: () => ({ text }) });
    await until(page.isOpen);
    assert.match(page.find('change-switch')?.textContent ?? '', /Added \d/);
  });

  it('ignores an adapter that the page was not written for', async () => {
    let calls = 0;
    const page = await opened(['in.json'], { ...version, load: () => { calls += 1; } });
    await until(page.isOpen);
    assert.deepEqual([calls, page.find('adapter-name')], [0, null]);
    assert.deepEqual(page.packageNames(), ['urn:embedded']);
  });

  it('opens nothing when the adapter is missing or wrong', async () => {
    const cases: [unknown, RegExp][] = [
      [undefined, /its script gives none/], [Object.assign(document.createElement('div'), { id: 'spdx3tohtmlAdapter' }), /its script gives none/], [{ load() {} }, /its script gives none/],
      [{ apiVersion: 2, load() {} }, /runs adapters of version 1, and this adapter declares version 2/], [version, /neither a load nor a save/], [{ ...version, load: Promise.resolve({ text: LOADED }), save() {} }, /The load of the adapter of this page is not a function/], [{ ...version, load() {}, save: 'x' }, /The save of the adapter/],
    ];
    for (const [adapter, message] of cases) {
      const page = await opened(['in.json', ...VIEWER], adapter);
      await until(() => message.test(page.app.textContent));
      assert.doesNotMatch(page.app.textContent, /urn:embedded/);
    }
    const page = await opened([...VIEWER, '--lang', 'ja'], { ...version, save() {} });
    await until(() => /load 関数がなく、ページにも文書が入っていません/.test(page.app.textContent));
  });

  it('says why a document did not load, and tries again', async (t) => {
    t.mock.method(console, 'error', () => {});
    const answers: [() => unknown, RegExp][] = [
      [() => Promise.reject(new Error('The server says <i>no</i>')), /^The server says <i>no<\/i>$/],
      [() => { throw new Error('at once'); }, /^at once$/],
      [() => Promise.reject('only words'), /^only words$/],
      [() => Promise.reject(new WebAssembly.RuntimeError('my decoder stopped')), /^my decoder stopped$/],
      [() => Promise.reject(undefined), /^The adapter gave no reason$/],
      [() => ({ text: { toString: () => LOADED } }), /^The adapter gave no text$/],
      [() => null, /^The adapter gave no text$/],
      [() => ({ text: '{"@graph": [', title: 'of a refused document' }), /The input|JSON/],
      [() => ({ text: '[]' }), /./],
    ];
    let call = 0;
    const page = await opened(VIEWER, { ...version, load() { const answer = answers[call++]; return answer ? answer[0]() : { text: LOADED }; } });
    for (const [at, [, message]] of answers.entries()) {
      await until(() => call === at + 1 && page.find('adapter-button')?.textContent === 'Try again' && page.find('adapter-button')?.hidden === false);
      assert.match(page.status(), message);
      page.click('adapter-button');
    }
    await until(page.isOpen);
    assert.equal(call, answers.length + 1);
    assert.equal(document.title, 'spdx3tohtml');
  });

  it('cancels the loading, and ignores what comes after', async (t) => {
    t.mock.method(console, 'error', () => {});
    let signal: AbortSignal | undefined, answer = (_: unknown): void => {};
    const page = await opened(VIEWER, { ...version, name: 'Slow', load: (context: { signal: AbortSignal }) => { ({ signal } = context); return new Promise((done) => { answer = done; }); } });
    await until(() => page.status() === 'Loading the document with Slow…');
    assert.equal(page.find('adapter-button')?.textContent, 'Cancel');
    page.click('adapter-button');
    await until(() => page.status() === 'The loading was cancelled');
    assert.equal(signal?.aborted, true);
    answer({ text: LOADED });
    await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual([page.isOpen(), page.find('adapter-button')?.textContent], [false, 'Try again']);
  });

  it('ignores the second click of a double click and a key that stays down', async (t) => {
    t.mock.method(console, 'error', () => {});
    let calls = 0;
    const page = await opened(VIEWER, { ...version, load: () => { calls += 1; return new Promise(() => {}); } }), twice = (): void => {
      page.click('adapter-button');
      page.find('adapter-button')!.dispatchEvent(Object.assign(new Event('click'), { detail: 2 }));
    };
    await until(() => calls === 1);
    page.click('adapter-button');
    await until(() => page.find('adapter-button')?.textContent === 'Try again');
    page.find('adapter-button')!.dispatchEvent(Object.assign(new Event('click'), { detail: 2 }));
    await new Promise((done) => setTimeout(done, 20));
    assert.equal(calls, 1);
    const held = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Enter', repeat: true });
    page.find('adapter-button')!.dispatchEvent(held);
    assert.equal(held.defaultPrevented, true);
    twice();
    await until(() => calls === 2);
    assert.equal(page.find('adapter-button')?.textContent, 'Cancel');
  });

  it('counts as cancelled when the reader leaves during the loading', async (t) => {
    t.mock.method(console, 'error', () => {});
    const page = await opened(VIEWER, { ...version, load: ({ signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) });
    await until(() => page.find('adapter-button')?.textContent === 'Cancel');
    window.dispatchEvent(new Event('pagehide'));
    await until(() => page.status() === 'The loading was cancelled');
  });

  it('shows the issues and the changed numbers of a loaded document', async () => {
    const page = await opened(VIEWER, { ...version, load: () => ({ text: documentOf(element('urn:p', { extra: 12345678901234567890123, half: 'HALF' })).replace('1.2345678901234568e+22', '12345678901234567890123').replace('HALF', '\\ud800') }) });
    await until(page.isOpen);
    assert.match(page.notice() ?? '', /replaced with U\+FFFD: 1\..*different value: 1\./);
    page.click('export-notice-close');
    assert.equal(page.notice(), null);
    await until(() => page.app.querySelector<HTMLElement>('#validation')?.dataset['state'] !== 'pending');
  });

  it('shows the text of a listed license that only the loaded document names, and exports that text alone', async (t) => {
    const licensed = documentOf(element('urn:p'), element('urn:l', { type: 'simplelicensing_LicenseExpression', simplelicensing_licenseExpression: 'Zlib' })), textsOf = (html: string): string[] => Object.keys((JSON.parse(parseHTML(html).document.getElementById('license-texts')?.textContent ?? '{"texts":{}}') as { texts: object }).texts);
    for (const [options, texts] of [[[], ['Zlib']], [['--license-texts', 'off'], []]] as const) {
      const page = await opened([...VIEWER, ...options], { ...version, load: () => ({ text: licensed }) });
      await until(page.isOpen);
      assert.equal(document.getElementById('all-license-texts'), null);
      assert.deepEqual(textsOf(await exportedPage(t, page.click)), texts);
      t.mock.restoreAll();
    }
  });

  it('keeps a hostile document and title out of the scripts and the prototypes', async (t) => {
    const evil = '</script><script>globalThis.pwned = 1</script>';
    const page = await opened(VIEWER, { ...version, load: () => ({ text: documentOf(element('urn:p', { name: evil })).replace('{', '{"__proto__": {"polluted": 1}, '), title: `</title>${evil}` }) });
    await until(page.isOpen);
    assert.deepEqual([page.app.querySelectorAll('script').length, ({} as { polluted?: unknown }).polluted], [0, undefined]);
    const exported = await exportedPage(t, page.click), scripts = (html: string): string[] => [...parseHTML(html).document.querySelectorAll('script')].map(({ id }) => id);
    assert.deepEqual(scripts(exported), scripts((await command(['in.json'])).out).filter((id) => id !== 'license-texts'));
    assert.equal(policyOf(exported), pagePolicy());
    assert.doesNotMatch(exported.slice(exported.indexOf('<body>')).replace(/<script id="app-script">[\s\S]*?<\/script>/, ''), /data-adapter|adapter-script/);
    assert.match(await embeddedJson(exported), /globalThis\.pwned/);
  });
});

type Mocks = { mock: { method(object: object, name: string, replacement: unknown): unknown } };

async function download(t: Mocks, act: () => void): Promise<{ name: string; text: string }> {
  const blobs: Blob[] = [];
  let name = '';
  t.mock.method(URL, 'createObjectURL', (blob: Blob) => `blob:${blobs.push(blob)}`);
  t.mock.method(Object.getPrototypeOf(document.createElement('a')) as object, 'click', function click(this: HTMLAnchorElement) { name = this.download; });
  act();
  await until(() => blobs.length > 0 && name !== '');
  return { name, text: await blobs[0]!.text() };
}

const exportedPage = async (t: Mocks, click: (role: string) => void): Promise<string> => (await download(t, () => click('export-html'))).text;

describe('saving through the adapter', () => {
  interface Request { text: string; title: string }
  function shelf() {
    const requests: (Request & { done(): void; fail(error: unknown): void })[] = [];
    return { requests, adapter: { ...version, name: 'Shelf', load: () => ({ text: LOADED, title: 'shelf/1' }), save: (request: Request) => new Promise<void>((done, fail) => requests.push({ ...request, done, fail })) } };
  }
  const key = (name: string): void => {
    const event = new Event('keydown', { bubbles: true, cancelable: true });
    Object.assign(event, { key: name, ctrlKey: true, metaKey: false, shiftKey: false });
    document.dispatchEvent(event);
  };

  it('sends what Export JSON-LD writes, one save at a time, and clears the mark', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-02T03:04:05Z') });
    const { requests, adapter } = shelf(), page = await opened(VIEWER, adapter);
    t.mock.timers.reset();
    await until(page.isOpen);
    assert.deepEqual([page.find('not-exported')?.hidden, page.find('export-json'), page.find('menu-export-as') !== null], [true, null, true]);
    page.edit('renamed');
    assert.deepEqual([page.find('not-exported')?.hidden, page.find('not-exported')?.textContent], [false, 'Not saved']);
    page.click('save');
    key('s');
    await until(() => requests.length === 1);
    await new Promise((done) => setTimeout(done, 20));
    const [request] = requests;
    assert.ok(request && requests.length === 1);
    assert.deepEqual([page.find('save')?.getAttribute('aria-disabled'), request.title], ['true', 'shelf/1']);
    const plain = (text: string): string => text.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'UUID').replace(/"created": "[^"]*"/g, 'TIME');
    const exported = await download(t, () => page.click('menu-export-json'));
    assert.equal(plain(request.text), plain(exported.text));
    assert.match(request.text, /"name": "renamed"/);
    assert.equal(page.find('not-exported')?.hidden, false, 'an export stores nothing on the server');
    request.done();
    await until(() => page.find('not-exported')?.hidden === true);
    assert.match(page.notice() ?? '', /^Shelf saved the document\. The document identifier is now /);
    assert.equal(page.find('save')?.getAttribute('aria-disabled'), 'false');
    key('s');
    await until(() => requests.length === 2);
    requests[1]!.done();
  });

  it('keeps the mark when a save fails, and for an edit during a save', async () => {
    const { requests, adapter } = shelf(), page = await opened(VIEWER, adapter);
    await until(page.isOpen);
    page.edit('one');
    page.click('save');
    await until(() => requests.length === 1);
    requests[0]!.fail(new Error('Somebody else <b>saved</b>.'));
    await until(() => page.notice() !== null);
    assert.deepEqual([page.notice(), page.find('not-exported')?.hidden, page.app.querySelector('b')], ['Shelf did not save the document: Somebody else <b>saved</b>.', false, null]);
    page.click('save');
    await until(() => requests.length === 2);
    page.edit('two');
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    assert.equal(leaving.defaultPrevented, true);
    requests[1]!.done();
    await until(() => page.find('save')?.getAttribute('aria-disabled') === 'false');
    assert.equal(page.find('not-exported')?.hidden, false);
  });

  it('shows the reason of a failed save after an edit too, until the reader closes it', async () => {
    const { requests, adapter } = shelf(), page = await opened(VIEWER, adapter), failure = 'Shelf did not save the document: conflict.';
    await until(page.isOpen);
    page.click('save');
    await until(() => requests.length === 1);
    requests[0]!.fail('conflict');
    await until(() => page.notice() !== null);
    page.edit('after the failure');
    assert.equal(page.notice(), failure);
    page.click('export-notice-close');
    assert.equal(page.notice(), null);
  });

  it('takes a value from save for a failure', async () => {
    const page = await opened(VIEWER, { ...version, load: () => ({ text: LOADED }), save: () => Promise.resolve({ ok: false, status: 500 }) });
    await until(page.isOpen);
    page.edit('lost');
    page.click('save');
    await until(() => page.notice() !== null);
    assert.match(page.notice() ?? '', /^adapter did not save the document: The save function of the adapter gave a value/);
    assert.equal(page.find('not-exported')?.hidden, false);
  });

  it('saves nothing on a page without Edit mode', async () => {
    const { requests, adapter } = shelf(), page = await opened([...VIEWER, '--edit', 'off'], adapter);
    await until(page.isOpen);
    assert.deepEqual([page.find('save'), page.find('export-json') !== null, requests.length], [null, true, 0]);
  });

  it('saves the document that the command embedded', async () => {
    const saved: Request[] = [], page = await opened(['in.json', ...VIEWER], { ...version, save: (request: Request) => { saved.push(request); } });
    await until(page.isOpen);
    page.click('save');
    await until(() => page.notice() !== null);
    assert.deepEqual([saved.length, saved[0]?.title, page.notice()?.startsWith('adapter saved the document.')], [1, 'in', true]);
    assert.match(saved[0]!.text, /urn:embedded/);
  });
});
