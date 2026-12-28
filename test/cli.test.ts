import assert from 'node:assert/strict';
import { readdir, readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { loadAssets, StartError } from '../src/assets.ts';
import { parseHTML } from 'linkedom';
import { parseCli } from '../src/cli/args.ts';
import { startServer } from '../src/cli/serve.ts';
import { run } from '../src/cli/run.ts';
import packageJson from '../package.json' with { type: 'json' };
import { embeddedJson, repoPath } from './fixture.ts';
import { streams } from './support/cli.ts';
import { tempDir } from './support/temp.ts';

const assets = { ...loadAssets(repoPath('dist')), css: 'body{color:#111}', js: 'globalThis.EMBEDDED = true;', graph: '', validator: '' };

describe('run', () => {
  it('writes help and version without reading an input', async () => {
    const help = streams();
    assert.equal(await run(['--help'], {
      stdin: [],
      stdout: help.stdout,
      stderr: help.stderr,
      cwd: tmpdir(),
      stdinIsTTY: true,
    }, assets), 0);
    assert.match(help.out(), /spdx3tohtml/);
    assert.match(help.out(), /--serve/);
    assert.match(help.out(), /--lang/);
    assert.equal(help.err(), '');

    const version = streams();
    assert.equal(await run(['-v'], {
      stdin: [],
      stdout: version.stdout,
      stderr: version.stderr,
      cwd: tmpdir(),
      stdinIsTTY: true,
    }, assets), 0);
    assert.equal(version.out(), `${packageJson.version}\n`);
  });

  it('rejects a terminal stdin, extra files, unknown options, and a bad port', async () => {
    const tty = streams();
    assert.equal(await run([], {
      stdin: [],
      stdout: tty.stdout,
      stderr: tty.stderr,
      cwd: tmpdir(),
      stdinIsTTY: true,
    }, assets), 1);
    assert.match(tty.err(), /Usage/);

    const extra = streams();
    assert.equal(await run(['a.json', 'b.json'], {
      stdin: [],
      stdout: extra.stdout,
      stderr: extra.stderr,
      cwd: tmpdir(),
      stdinIsTTY: false,
    }, assets), 1);

    const unknown = streams();
    assert.equal(await run(['--nope'], {
      stdin: [],
      stdout: unknown.stdout,
      stderr: unknown.stderr,
      cwd: tmpdir(),
      stdinIsTTY: false,
    }, assets), 1);

    const port = streams();
    assert.equal(await run(['-p', '70000', '--serve'], {
      stdin: [],
      stdout: port.stdout,
      stderr: port.stderr,
      cwd: tmpdir(),
      stdinIsTTY: true,
    }, assets), 1);
  });

  it('writes HTML beside the working directory and refuses invalid JSON', async () => {
    const cwd = tempDir('spdx3-');
    await mkdir(join(cwd, 'nested'));
    const input = join(cwd, 'nested', 'pkg.json');
    await writeFile(input, JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [{ type: 'software_Package', spdxId: 'urn:p', name: '</script>' }],
    }));
    const io = streams();
    assert.equal(await run([input, '-t', 'Pkg <1>'], {
      stdin: [],
      stdout: io.stdout,
      stderr: io.stderr,
      cwd,
      stdinIsTTY: false,
    }, assets), 0);
    const html = await readFile(join(cwd, 'pkg.html'), 'utf8');
    assert.equal(html.includes('"</script>"'), false);
    const embedded = JSON.parse(await embeddedJson(html)) as { '@graph': { name: string }[] };
    assert.equal(embedded['@graph'][0]?.name, '</script>');
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<title>Pkg &lt;1&gt;<\/title>/);
    assert.equal(/\s(?:src|href)\s*=\s*["']https?:/i.test(html), false);
    await assert.rejects(stat(join(cwd, 'nested', 'pkg.html')));

    const bad = streams();
    const badPath = join(cwd, 'bad.json');
    await writeFile(badPath, '{');
    assert.equal(await run([badPath], {
      stdin: [],
      stdout: bad.stdout,
      stderr: bad.stderr,
      cwd,
      stdinIsTTY: false,
    }, assets), 2);
    await assert.rejects(stat(join(cwd, 'bad.html')));
    assert.match(bad.err(), /JSON/);
    assert.equal(bad.err().includes('\n', bad.err().indexOf('\n') + 1), false);
  });

  it('writes the program and the style so that parsing the page gives them back escaped, under the policy and the width of the page', async () => {
    const io = streams();
    const shell = { ...assets, css: 'body::after{content:"</style>"}', js: 'const end = "</script><!--"; const nul = "\0";' };
    assert.equal(await run(['-o', '-'], { stdin: [JSON.stringify({ '@context': 'c', '@graph': [] })], stdout: io.stdout, stderr: io.stderr, cwd: tmpdir(), stdinIsTTY: false }, shell), 0);
    assert.equal(io.out().includes('\0'), false);
    const { document } = parseHTML(io.out());
    assert.equal(document.getElementById('app-script')?.textContent, 'const end = "<\\/script><\\!--"; const nul = "\\u0000";');
    assert.equal(document.body.lastElementChild?.id, 'app-script');
    assert.equal(document.querySelector('style')?.textContent, 'body::after{content:"<\\/style>"}');
    assert.equal(document.querySelector('meta[name="viewport"]')?.getAttribute('content'), 'width=device-width, initial-scale=1');
    assert.equal(document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content'), "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; connect-src 'none'; base-uri 'none'; form-action 'none'");
  });

  it('serves the generated page on localhost and answers other paths with 404', async () => {
    const cwd = tempDir('spdx3-serve-');
    const input = join(cwd, 'doc.json');
    await writeFile(input, JSON.stringify({
      '@context': 'c',
      '@graph': [{ type: 'Person', spdxId: 'urn:p' }],
    }));
    const io = streams();
    const controller = new AbortController();
    const pending = run([input, '--serve', '-p', '0'], {
      stdin: [],
      stdout: io.stdout,
      stderr: io.stderr,
      cwd,
      stdinIsTTY: false,
      signal: controller.signal,
    }, assets);
    try {
      const url = await waitForUrl(io.out);
      const ok = await fetch(url);
      assert.equal(ok.status, 200);
      const body = await ok.text();
      assert.equal(ok.headers.get('content-security-policy'), parseHTML(body).document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content'));
      assert.equal(body, await readFile(join(cwd, 'doc.html'), 'utf8'));
      assert.match(await embeddedJson(body), /urn:p/);
      const missing = await fetch(new URL('/missing', url));
      assert.equal(missing.status, 404);
      const index = await fetch(new URL('/index.html', url));
      assert.equal(await index.text(), body, 'GET /index.html');
      const post = await fetch(url, { method: 'POST', body: 'x' });
      assert.equal(post.status, 404, 'POST /');
    } finally {
      controller.abort();
    }
    assert.equal(await pending, 0);
  });

  it('stops at a signal that comes while it reads the --diff base, with stdin input, exits with 130 and leaves no file', async () => {
    const cwd = tempDir('spdx3-signal-diff-');
    const inexactNumber = '12345678901234567890';
    await writeFile(join(cwd, 'base.json'), `{"@context":"c","@graph":[{"type":"Person","spdxId":"urn:p","n":${inexactNumber}}]}`);
    const controller = new AbortController();
    const signalAtFirstWarning = new Writable({ write(_chunk, _encoding, done) { controller.abort('SIGINT'); done(); } });
    const code = await run(['--diff', 'base.json', '-o', 'out.html'], { stdin: new PassThrough(), stdout: new PassThrough(), stderr: signalAtFirstWarning, cwd, stdinIsTTY: false, signal: controller.signal }, assets);
    assert.equal(code, 130);
    assert.deepEqual(await readdir(cwd), ['base.json']);
  });

  it('writes nothing more after a signal', async () => {
    const cwd = tempDir('spdx3-signal-'), controller = new AbortController(), kernel = assets.kernel(), { exports } = kernel.start(), io = streams();
    let images = 0;
    // Only the conversion on the kernel makes an image, and it makes it while it writes.
    const image = (): void => { images += 1; (exports['image'] as () => void)(); };
    const counting = { ...assets, kernel: () => ({ ...kernel, start: () => ({ exports: { ...exports, image } }) as WebAssembly.Instance }) };
    async function* stdin(): AsyncGenerator<string> {
      yield '{"@graph":[]}';
      controller.abort('SIGINT');
    }
    const code = await run([], { stdin: stdin(), stdout: io.stdout, stderr: io.stderr, cwd, stdinIsTTY: false, signal: controller.signal }, counting);
    assert.deepEqual([code, images, await readdir(cwd)], [130, 0, []]);
  });

  it('says why WebAssembly cannot start, with exit code 3', async () => {
    const cwd = tempDir('spdx3-start-'), io = streams();
    // Only the conversion on the kernel starts it. The other one fails at the license texts.
    const failing = (): never => { throw new StartError('Start Node.js without --jitless'); };
    const text = JSON.stringify({ '@graph': [{ type: 'simplelicensing_LicenseExpression', simplelicensing_licenseExpression: 'MIT' }] });
    const code = await run(['-o', 'out.html'], { stdin: [text], stdout: io.stdout, stderr: io.stderr, cwd, stdinIsTTY: false }, { ...assets, kernel: failing, licenseTexts: failing });
    assert.deepEqual([code, io.err(), await readdir(cwd)], [3, 'Start Node.js without --jitless\n', []]);
  });

  it('keeps the written page and reports a serve failure when it cannot read the page back to serve it', async (t) => {
    const cwd = tempDir('spdx3-serve-');
    const input = join(cwd, 'doc.json');
    await writeFile(input, JSON.stringify({ '@context': 'c', '@graph': [{ type: 'Person', spdxId: 'urn:p' }] }));
    const promises = createRequire(import.meta.url)('node:fs/promises') as { readFile: typeof readFile };
    const real = promises.readFile;
    promises.readFile = (() => Promise.reject(Object.assign(new RangeError('File size (2147483648) is greater than 2 GiB'), { code: 'ERR_FS_FILE_TOO_LARGE' }))) as typeof readFile;
    syncBuiltinESMExports();
    t.after(() => { promises.readFile = real; syncBuiltinESMExports(); });
    const io = streams();
    const code = await run([input, '--serve', '-p', '0'], { stdin: [], stdout: io.stdout, stderr: io.stderr, cwd, stdinIsTTY: false }, assets);
    assert.deepEqual([code, io.out(), io.err()], [3, '', 'Serving failed\n']);
    assert.match(await embeddedJson(await real(join(cwd, 'doc.html'), 'utf8')), /urn:p/);
  });
});

describe('language', () => {
  it('writes spdx3tohtml.html for standard input and keeps the graph identical across languages', async () => {
    const cwd = tempDir('spdx3-lang-');
    const payload = JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [{ type: 'Person', spdxId: 'urn:p', name: 'Ada' }],
    });
    const japanese = streams();
    assert.equal(await run(['--lang', 'ja'], {
      stdin: [payload],
      stdout: japanese.stdout,
      stderr: japanese.stderr,
      cwd,
      stdinIsTTY: false,
    }, assets), 0);
    const html = await readFile(join(cwd, 'spdx3tohtml.html'), 'utf8');
    assert.match(html, /<html lang="ja">/);
    assert.match(html, /<title>spdx3tohtml<\/title>/);

    const english = streams();
    assert.equal(await run(['--lang', 'en', '-o', '-'], {
      stdin: [payload],
      stdout: english.stdout,
      stderr: english.stderr,
      cwd,
      stdinIsTTY: false,
    }, assets), 0);
    assert.equal(await embeddedJson(html), await embeddedJson(english.out()));

    const invalid = streams();
    assert.equal(await run(['--lang', 'fr'], {
      stdin: [],
      stdout: invalid.stdout,
      stderr: invalid.stderr,
      cwd,
      stdinIsTTY: true,
    }, assets), 1);
    assert.match(invalid.err(), /ja or en/);
  });

  it('writes the same page in both languages apart from the lang attribute and the loading text', async () => {
    const payload = JSON.stringify({ '@context': 'c', '@graph': [{ type: 'Person', spdxId: 'urn:p', name: 'Ada' }] });
    const page = async (lang: string): Promise<string> => {
      const io = streams();
      assert.equal(await run(['--lang', lang, '-o', '-'], { stdin: [payload], stdout: io.stdout, stderr: io.stderr, cwd: tmpdir(), stdinIsTTY: false }, assets), 0);
      return io.out();
    };
    const english = await page('en');
    assert.match(english, /<html lang="en">/);
    assert.equal(await page('ja'), english.replace('lang="en"', 'lang="ja"').replace('Loading the document…', '文書を読み込んでいます…'));
  });
});

describe('run exit codes', () => {
  async function invoke(argv: string[], cwd: string, stdin: string[] = []): Promise<{ code: number; out: string; err: string }> {
    const io = streams();
    const code = await run(argv, { stdin, stdout: io.stdout, stderr: io.stderr, cwd, stdinIsTTY: false }, assets);
    return { code, out: io.out(), err: io.err() };
  }

  const graphText = JSON.stringify({ '@context': 'c', '@graph': [{ type: 'Person', spdxId: 'urn:p' }] });

  it('exits 3 when --serve finds its port busy', async () => {
    const cwd = tempDir('spdx3-busy-');
    await writeFile(join(cwd, 'doc.json'), graphText);
    const holder = await startServer('<p>held</p>', 0);
    try {
      const result = await invoke(['doc.json', '--serve', '-p', new URL(holder.url).port], cwd);
      assert.deepEqual([result.code, result.err], [3, 'The port is in use\n']);
    } finally {
      await holder.close();
    }
  });

  it('names the output after the input with a .jsonld suffix replaced by .html', async () => {
    const cwd = tempDir('spdx3-jsonld-');
    await writeFile(join(cwd, 'doc.jsonld'), graphText);
    const result = await invoke(['doc.jsonld'], cwd);
    assert.equal(result.code, 0);
    assert.match(await embeddedJson(await readFile(join(cwd, 'doc.html'), 'utf8')), /urn:p/);
    await assert.rejects(stat(join(cwd, 'doc.jsonld.html')));
  });

  it('exits 2 for a root that is not an object, an @graph that is not an array, and an @graph item that is not an object, each with its own line', async () => {
    const cwd = tempDir('spdx3-shape-');
    const cases: [string, RegExp][] = [
      ['[]', /root/i],
      ['"text"', /root/i],
      ['{"@graph":{}}', /@graph.*array/],
      ['{"@graph":"x"}', /@graph.*array/],
      ['{"@graph":[1]}', /@graph.*object/],
      ['{"@graph":[{"type":"Person"},[]]}', /@graph.*object/],
      ['{"@graph":[null]}', /@graph.*object/],
    ];
    for (const [text, line] of cases) {
      const result = await invoke(['-o', '-'], cwd, [text]);
      assert.equal(result.code, 2, text);
      assert.equal(result.out, '', text);
      assert.match(result.err, line, text);
      assert.equal(result.err.trimEnd().split('\n').length, 1, text);
    }
  });
});

describe('parseCli', () => {
  it('serves on port 4173 unless -p says otherwise', () => {
    const fallback = parseCli(['doc.json', '--serve']);
    assert.equal(fallback.kind, 'convert');
    assert.equal(fallback.kind === 'convert' && fallback.port, 4173);
    const chosen = parseCli(['doc.json', '--serve', '-p', '8080']);
    assert.equal(chosen.kind === 'convert' && chosen.port, 8080);
  });

  it('includes edit mode unless --edit off is given', () => {
    const fallback = parseCli(['doc.json']);
    assert.equal(fallback.kind === 'convert' && fallback.edit, true);
    const on = parseCli(['doc.json', '--edit', 'on']);
    assert.equal(on.kind === 'convert' && on.edit, true);
    const off = parseCli(['doc.json', '--edit', 'off']);
    assert.equal(off.kind === 'convert' && off.edit, false);
  });

  it('rejects an --edit value other than on and off', () => {
    assert.deepEqual(parseCli(['doc.json', '--edit', 'maybe']), { kind: 'error', message: 'Invalid edit mode. Use on or off.' });
    assert.equal(parseCli(['doc.json', '--edit']).kind, 'error');
  });

  it('rejects --no-edit', () => {
    assert.deepEqual(parseCli(['doc.json', '--no-edit']), { kind: 'error', message: 'Unknown option' });
  });
});

describe('parseCli --view', () => {
  it('shows both views unless --view says otherwise', () => {
    for (const view of ['both', 'table', 'graph'] as const) {
      const parsed = parseCli(['doc.json', '--view', view]);
      assert.equal(parsed.kind === 'convert' && parsed.view, view);
    }
    const fallback = parseCli(['doc.json']);
    assert.equal(fallback.kind === 'convert' && fallback.view, 'both');
  });

  it('rejects a --view value other than both, table and graph', () => {
    assert.deepEqual(parseCli(['doc.json', '--view', 'tree']), { kind: 'error', message: 'Invalid view. Use both, table or graph.' });
    assert.equal(parseCli(['doc.json', '--view']).kind, 'error');
  });

  it('combines with --edit', () => {
    const parsed = parseCli(['doc.json', '--view', 'table', '--edit', 'off']);
    assert.equal(parsed.kind === 'convert' && parsed.view, 'table');
    assert.equal(parsed.kind === 'convert' && parsed.edit, false);
  });
});

describe('--edit off', () => {
  const payload = JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [{ type: 'Person', spdxId: 'urn:p', name: 'Ada' }],
  });

  async function convert(args: string[]): Promise<string> {
    const io = streams();
    assert.equal(await run([...args, '-o', '-'], {
      stdin: [payload],
      stdout: io.stdout,
      stderr: io.stderr,
      cwd: tmpdir(),
      stdinIsTTY: false,
    }, assets), 0);
    return io.out();
  }

  it('marks the app element only when --edit off is given', async () => {
    const marked = await convert(['--edit', 'off']);
    const plain = await convert([]);
    assert.match(marked, /<div id="app" data-edit="off"><p role="status">/);
    assert.equal(plain.includes('data-edit'), false);
    assert.equal(marked.replace(' data-edit="off"', ''), plain);
  });

  it('lists --edit in the usage', async () => {
    const io = streams();
    await run(['--help'], { stdin: [], stdout: io.stdout, stderr: io.stderr, cwd: tmpdir(), stdinIsTTY: true }, assets);
    assert.match(io.out(), /--edit <on\|off>/);
    assert.equal(io.out().includes('--no-edit'), false);
  });
});

describe('--view', () => {
  const payload = JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [{ type: 'Person', spdxId: 'urn:p', name: 'Ada' }],
  });

  async function convert(args: string[]): Promise<string> {
    const io = streams();
    assert.equal(await run([...args, '-o', '-'], {
      stdin: [payload],
      stdout: io.stdout,
      stderr: io.stderr,
      cwd: tmpdir(),
      stdinIsTTY: false,
    }, assets), 0);
    return io.out();
  }

  it('marks the app element only for table and graph', async () => {
    const plain = await convert([]);
    assert.equal(await convert(['--view', 'both']), plain);
    assert.equal(plain.includes('data-view'), false);
    for (const view of ['table', 'graph']) {
      const marked = await convert(['--view', view]);
      assert.match(marked, new RegExp(`<div id="app" data-view="${view}"><p role="status">`));
      assert.equal(marked.replace(` data-view="${view}"`, ''), plain);
    }
  });

  it('marks the app element with --edit off and --view together', async () => {
    assert.match(await convert(['--edit', 'off', '--view', 'table']), /<div id="app" data-edit="off" data-view="table"><p role="status">/);
  });

  it('rejects an invalid --view with exit 1 and no page', async () => {
    const io = streams();
    const code = await run(['--view', 'tree', '-o', '-'], { stdin: [payload], stdout: io.stdout, stderr: io.stderr, cwd: tmpdir(), stdinIsTTY: false }, assets);
    assert.equal(code, 1);
    assert.equal(io.out(), '');
    assert.match(io.err(), /Invalid view\. Use both, table or graph\./);
  });

  it('lists --view in the usage', async () => {
    const io = streams();
    await run(['--help'], { stdin: [], stdout: io.stdout, stderr: io.stderr, cwd: tmpdir(), stdinIsTTY: true }, assets);
    assert.match(io.out(), /--view <both\|table\|graph>/);
  });
});

describe('run warnings', () => {
  async function convert(input: Uint8Array | string): Promise<{ code: number; out: string; err: string }> {
    const io = streams();
    const code = await run(['-o', '-'], {
      stdin: [input],
      stdout: io.stdout,
      stderr: io.stderr,
      cwd: tmpdir(),
      stdinIsTTY: false,
    }, assets);
    return { code, out: io.out(), err: io.err() };
  }

  it('counts the numbers whose value changes and still writes the page', async () => {
    const result = await convert('{"@graph":[{"a":9007199254740993,"b":1e400,"c":-1e400,"d":12345678901234567890}]}');
    assert.equal(result.code, 0);
    assert.match(result.out, /<!doctype html>/i);
    assert.match(result.err, /^Warning: 4 numbers in the input cannot be stored exactly/);
    assert.equal(result.err.trimEnd().split('\n').length, 1);
  });

  it('does not warn about a number whose spelling alone changes', async () => {
    const result = await convert('{"@graph":[{"a":1.0,"b":1.10,"c":1e2,"d":-0,"e":9007199254740992,"f":0.1,"g":"9007199254740993"}]}');
    assert.equal(result.code, 0);
    assert.equal(result.err, '');
  });

  it('counts a long decimal and a number that becomes 0 as inexact', async () => {
    const result = await convert('{"@graph":[{"a":0.12345678901234567890123,"b":1e-400,"c":0.1}]}');
    assert.equal(result.code, 0);
    assert.match(result.err, /^Warning: 2 numbers in the input cannot be stored exactly/);
  });

  it('counts the same inexact numbers as a reviver in random input', async () => {
    let seed = 11;
    const random = (below: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % below;
    };
    const pick = <T>(items: readonly T[]): T => items[random(items.length)] as T;
    const space = (): string => pick(['', ' ', '\n  ', '\t', '\r\n']);
    const digits = (count: number): string => Array.from({ length: count }, (_, at) => String(at === 0 ? 1 + random(9) : random(10))).join('');
    const sign = (): string => pick(['', '-']);
    const integer = (): string => digits(1 + random(22));
    const fraction = (): string => pick(['', `.${digits(1 + random(20))}`]);
    const exponent = (): string => pick(['', '', `${pick(['e', 'E'])}${pick(['', '+', '-'])}${digits(1 + random(3))}`]);
    const number = (): string => `${sign()}${integer()}${fraction()}${exponent()}`;
    const value = (depth: number): string => {
      const kind = depth > 2 ? random(3) : random(5);
      if (kind === 0) return number();
      if (kind === 1) return JSON.stringify(`x: ${number()}, ${pick(['', 'Version: 29.9ef079ed'])}`);
      if (kind === 2) return pick(['true', 'null', '"a"']);
      if (kind === 3) return `[${space()}${Array.from({ length: random(4) }, () => value(depth + 1)).join(`${space()},${space()}`)}${space()}]`;
      return `{${space()}${Array.from({ length: random(4) }, (_, at) => `"k${at}"${space()}:${space()}${value(depth + 1)}`).join(`${space()},${space()}`)}${space()}}`;
    };
    const rounds = Array.from({ length: 250 }, (_, at) => [`{"n":${space()}${value(0)}${space()}}`, `"x${at}":${space()}${value(0)}`]);
    const text = `{${space()}"@graph"${space()}:${space()}[${rounds.map(([element]) => element).join(`${space()},${space()}`)}],${space()}${rounds.map(([, key]) => key).join(`,${space()}`)}${space()}}`;
    const integerAndExponent = (literal: string): [bigint, bigint] => {
      const [, whole = '', fraction = '', exponent = '0'] = /^(-?\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(literal) ?? [];
      return [BigInt(whole.replace('-', '') + fraction) * (whole.startsWith('-') ? -1n : 1n), BigInt(exponent) - BigInt(fraction.length)];
    };
    const sameDecimal = (left: string, right: string): boolean => {
      const [a, p] = integerAndExponent(left);
      const [b, q] = integerAndExponent(right);
      const low = p < q ? p : q;
      return a * 10n ** (p - low) === b * 10n ** (q - low);
    };
    let changed = 0;
    JSON.parse(text, (_key, parsed: unknown, context?: { source?: string }) => {
      const source = context?.source;
      if (typeof parsed === 'number' && typeof source === 'string' && (!Number.isFinite(parsed) || !sameDecimal(source, String(parsed)))) changed += 1;
      return parsed;
    });
    assert.ok(changed > 20, `only ${changed} changed numbers were generated`);
    const result = await convert(text);
    assert.equal(result.code, 0, result.err);
    assert.match(result.err, new RegExp(`^Warning: ${changed} numbers in the input cannot be stored exactly`));
    assert.equal(result.err.trimEnd().split('\n').length, 1);
  });

  it('counts one inexact number in a 16-digit integer, a negative 20-digit integer, and 1E+400 in a root key', async () => {
    for (const [edge, input] of [
      ['16-digit integer', '{"@graph":[{"a":9007199254740993}]}'],
      ['negative 20-digit integer', '{"@graph":[{"a":-12345678901234567890}]}'],
      ['1E+400 in a root key', '{"@graph":[],"x":[1E+400]}'],
    ] as const) {
      assert.match((await convert(input)).err, /^Warning: 1 number in the input cannot be stored exactly/, edge);
    }
  });

  it('says when invalid UTF-8 was replaced', async () => {
    const bytes = Buffer.concat([Buffer.from('{"@graph":[{"name":"'), Buffer.from([0xc3, 0x28]), Buffer.from('"}]}')]);
    const result = await convert(bytes);
    assert.equal(result.code, 0);
    assert.match(await embeddedJson(result.out), /\uFFFD\(/);
    assert.match(result.err, /^Warning: the input contained invalid UTF-8/);
    assert.equal(result.err.trimEnd().split('\n').length, 1);
  });

  it('reads a file with invalid UTF-8 the same way and keeps the byte order mark rule', async () => {
    const cwd = tempDir('spdx3-utf8-');
    await writeFile(join(cwd, 'bad.json'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"@graph":[{"name":"'), Buffer.from([0xff]), Buffer.from('"}]}')]));
    const io = streams();
    const code = await run(['bad.json'], { stdin: [], stdout: io.stdout, stderr: io.stderr, cwd, stdinIsTTY: true }, assets);
    assert.equal(code, 0);
    assert.match(io.err(), /invalid UTF-8/);
    assert.match(await embeddedJson(await readFile(join(cwd, 'bad.json'.replace('.json', '.html')), 'utf8')), /\uFFFD/);

    const clean = await convert(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"@graph":[]}')]));
    assert.equal(clean.code, 0);
    assert.equal(clean.err, '');
  });
});

describe('built cli', () => {
  it('exits quietly when the reader closes the pipe, and leaves no temporary file', async () => {
    const { spawn } = await import('node:child_process');
    const temporary = tempDir('spdx3-pipe-tmp-');
    const child = spawn(process.execPath, [
      repoPath('dist', 'cli.js'),
      repoPath('fixtures', 'agl-base-files.spdx.json'),
      '-o',
      '-',
    ], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TMPDIR: temporary } });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.stdout.once('data', () => child.stdout.destroy());
    const status = await new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
    assert.equal(status, 0, stderr);
    assert.equal(stderr, '');
    assert.deepEqual(await readdir(temporary), []);
  });

  it('stops at SIGINT and SIGTERM while it waits for its input, exits with 130 and 143, and leaves no file', { skip: process.platform === 'win32' && 'POSIX signals only' }, async () => {
    const { spawn } = await import('node:child_process');
    for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) {
      const cwd = tempDir('spdx3-signal-');
      const child = spawn(process.execPath, [repoPath('dist', 'cli.js'), '-o', 'out.html'], { cwd, stdio: ['pipe', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
      const closed = new Promise<number | null>((resolve) => child.on('close', (status) => resolve(status)));
      const deadline = Date.now() + 10_000;
      while ((await readdir(cwd)).length === 0) {
        assert.ok(Date.now() < deadline, `${signal}: no temporary file within 10 s`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      child.kill(signal);
      assert.deepEqual([await closed, stderr], [code, ''], signal);
      assert.deepEqual(await readdir(cwd), [], signal);
    }
  });

  it('stops rehash at SIGTERM while it parses a large input, exits with 143, and writes no output', { skip: process.platform === 'win32' && 'POSIX signals only' }, async () => {
    const { spawn, spawnSync } = await import('node:child_process');
    const input = join(tempDir('spdx3-signal-in-'), 'large.json');
    const made = spawnSync(process.execPath, [repoPath('scripts', 'gen-large-fixture.mjs'), input, '100000'], { encoding: 'utf8' });
    assert.equal(made.status, 0, made.stderr);
    const cwd = tempDir('spdx3-signal-');
    const child = spawn(process.execPath, [repoPath('dist', 'cli.js'), 'rehash', '-o', 'out.json'], { cwd, stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    const closed = new Promise<number | null>((resolve) => child.on('close', (status) => resolve(status)));
    // The pipe holds at most 64 KiB, so once the input is written the command has read nearly all of it and parses for a while.
    child.stdin.end(await readFile(input), () => child.kill('SIGTERM'));
    assert.deepEqual([await closed, stderr], [143, '']);
    assert.deepEqual(await readdir(cwd), []);
  });

  it('stops rehash at SIGTERM while it writes the temporary file for standard output, and reports nothing', { skip: process.platform === 'win32' && 'POSIX signals only' }, async () => {
    const { spawn, spawnSync } = await import('node:child_process');
    const input = join(tempDir('spdx3-signal-in-'), 'large.json');
    const made = spawnSync(process.execPath, [repoPath('scripts', 'gen-large-fixture.mjs'), input, '100000'], { encoding: 'utf8' });
    assert.equal(made.status, 0, made.stderr);
    const temporary = tempDir('spdx3-signal-tmp-');
    const child = spawn(process.execPath, [repoPath('dist', 'cli.js'), 'rehash', input], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TMPDIR: temporary } });
    let stderr = '';
    let stdout = 0;
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.length; });
    const closed = new Promise<number | null>((resolve) => child.on('close', (status) => resolve(status)));
    const deadline = Date.now() + 10_000;
    while ((await readdir(temporary)).length === 0) {
      assert.ok(Date.now() < deadline, 'no temporary file within 10 s');
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    child.kill('SIGTERM');
    assert.deepEqual([await closed, stderr, stdout], [143, '', 0]);
    assert.deepEqual(await readdir(temporary), []);
  });

  it('exits with 3 when the system refuses a write of the page, and leaves no file', { skip: process.platform !== 'linux' && 'the file size limit of Linux only' }, async () => {
    const { spawnSync } = await import('node:child_process');
    const cwd = tempDir('spdx3-full-');
    const { NODE_V8_COVERAGE: _coverage, ...withoutCoverage } = process.env;
    // A write past the file size limit fails as a write to a full disk does, once the signal of the limit is ignored.
    const result = spawnSync('sh', ['-c', 'trap "" XFSZ; ulimit -f 64; exec "$0" "$@"', process.execPath, repoPath('dist', 'cli.js'), repoPath('fixtures', 'agl-base-files.spdx.json'), '-o', 'out.html'], { cwd, encoding: 'utf8', env: withoutCoverage });
    assert.deepEqual([result.status, result.stdout, result.stderr], [3, '', 'Cannot write the output\n']);
    assert.deepEqual(await readdir(cwd), []);
  });

  it('embeds the Automotive Grade Linux fixture without external references', async () => {
    const { spawnSync } = await import('node:child_process');
    const cwd = tempDir('spdx3-bin-');
    const output = join(cwd, 'agl.html');
    const result = spawnSync(process.execPath, [
      repoPath('dist', 'cli.js'),
      repoPath('fixtures', 'agl-base-files.spdx.json'),
      '-o',
      output,
    ], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const html = await readFile(output, 'utf8');
    assert.equal(/\s(?:src|href)\s*=\s*["']https?:/i.test(html), false);
    const embedded = JSON.parse(await embeddedJson(html)) as { '@graph': unknown[]; '@context': string };
    const original = JSON.parse(await readFile(repoPath('fixtures', 'agl-base-files.spdx.json'), 'utf8')) as {
      '@graph': unknown[];
      '@context': string;
    };
    assert.equal(embedded['@context'], original['@context']);
    assert.equal(embedded['@graph'].length, original['@graph'].length);
    assert.deepEqual(embedded['@graph'], original['@graph']);
  });
});

async function waitForUrl(read: () => string): Promise<string> {
  const started = Date.now();
  while (Date.now() - started < 3000) {
    const match = read().match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) return match[0];
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`The server URL was not written: ${read()}`);
}
