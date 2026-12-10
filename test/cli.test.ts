import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { startServer } from '../src/cli/serve.ts';
import { run } from '../src/cli/run.ts';
import { CONTENT_SECURITY_POLICY } from '../src/html/page.ts';
import { repoPath } from './fixture.ts';

const assets = { css: 'body{color:#111}', js: 'globalThis.EMBEDDED = true;' };

function streams(): { stdout: PassThrough; stderr: PassThrough; out(): string; err(): string } {
  let outText = '';
  let errText = '';
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  stdout.on('data', (chunk: Buffer) => {
    outText += chunk.toString();
  });
  stderr.on('data', (chunk: Buffer) => {
    errText += chunk.toString();
  });
  return { stdout, stderr, out: () => outText, err: () => errText };
}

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
    assert.equal(version.out(), '0.4.1\n');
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
    const cwd = await mkdtemp(join(tmpdir(), 'spdx3-'));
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
    assert.match(html, /\\u003c\/script\\u003e/);
    const data = html.match(/id="spdx-data">([\s\S]*?)<\/script>/);
    assert.ok(data?.[1]);
    const embedded = JSON.parse(data[1]) as { '@graph': { name: string }[] };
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

  it('serves the generated page on localhost and answers other paths with 404', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'spdx3-serve-'));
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
    const url = await waitForUrl(io.out);
    const ok = await fetch(url);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('content-security-policy'), CONTENT_SECURITY_POLICY);
    assert.match(await ok.text(), /urn:p/);
    const missing = await fetch(new URL('/missing', url));
    assert.equal(missing.status, 404);
    controller.abort();
    assert.equal(await pending, 0);
  });
});

describe('language', () => {
  it('writes spdx3tohtml.html for standard input and keeps the graph identical across languages', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'spdx3-lang-'));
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
    const data = (page: string) => page.match(/id="spdx-data">([\s\S]*?)<\/script>/)?.[1];
    assert.equal(data(html), data(english.out()));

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
});

describe('startServer', () => {
  it('reports a busy port as a serve failure', async () => {
    const first = await startServer('<p>one</p>', 0);
    await assert.rejects(startServer('<p>two</p>', first.port), /in use/);
    await first.close();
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
    assert.match(result.err, /^Warning: 4 numbers in the input cannot be carried exactly/);
    assert.equal(result.err.trimEnd().split('\n').length, 1);
  });

  it('does not warn about a number whose spelling alone changes', async () => {
    const result = await convert('{"@graph":[{"a":1.0,"b":1.10,"c":1e2,"d":-0,"e":9007199254740992,"f":0.1,"g":"9007199254740993"}]}');
    assert.equal(result.code, 0);
    assert.equal(result.err, '');
  });

  it('says when invalid UTF-8 was replaced', async () => {
    const bytes = Buffer.concat([Buffer.from('{"@graph":[{"name":"'), Buffer.from([0xc3, 0x28]), Buffer.from('"}]}')]);
    const result = await convert(bytes);
    assert.equal(result.code, 0);
    assert.match(result.out, /\uFFFD\(/);
    assert.match(result.err, /^Warning: the input held invalid UTF-8/);
    assert.equal(result.err.trimEnd().split('\n').length, 1);
  });

  it('reads a file with invalid UTF-8 the same way and keeps the byte order mark rule', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'spdx3-utf8-'));
    await writeFile(join(cwd, 'bad.json'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"@graph":[{"name":"'), Buffer.from([0xff]), Buffer.from('"}]}')]));
    const io = streams();
    const code = await run(['bad.json'], { stdin: [], stdout: io.stdout, stderr: io.stderr, cwd, stdinIsTTY: true }, assets);
    assert.equal(code, 0);
    assert.match(io.err(), /invalid UTF-8/);
    assert.match(await readFile(join(cwd, 'bad.json'.replace('.json', '.html')), 'utf8'), /\uFFFD/);

    const clean = await convert(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"@graph":[]}')]));
    assert.equal(clean.code, 0);
    assert.equal(clean.err, '');
  });
});

describe('built cli', () => {
  it('exits quietly when the reader closes the pipe', async () => {
    const { spawn } = await import('node:child_process');
    const child = spawn(process.execPath, [
      repoPath('dist', 'cli.js'),
      repoPath('fixtures', 'agl-base-files.spdx.json'),
      '-o',
      '-',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.stdout.once('data', () => child.stdout.destroy());
    const status = await new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
    assert.equal(status, 0, stderr);
    assert.equal(stderr, '');
  });

  it('embeds the AGL fixture without external references', async () => {
    const { spawnSync } = await import('node:child_process');
    const cwd = await mkdtemp(join(tmpdir(), 'spdx3-bin-'));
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
    const data = html.match(/id="spdx-data">([\s\S]*?)<\/script>/);
    assert.ok(data?.[1]);
    const embedded = JSON.parse(data[1]) as { '@graph': unknown[]; '@context': string };
    const original = JSON.parse(await readFile(repoPath('fixtures', 'agl-base-files.spdx.json'), 'utf8')) as {
      '@graph': unknown[];
      '@context': string;
    };
    assert.equal(embedded['@context'], original['@context']);
    assert.equal(embedded['@graph'].length, original['@graph'].length);
    assert.deepEqual(embedded['@graph'], original['@graph']);
  });

  it('matches the committed English and Japanese AGL examples', async () => {
    const { spawnSync } = await import('node:child_process');
    for (const lang of ['en', 'ja']) {
      const cwd = await mkdtemp(join(tmpdir(), 'spdx3-example-'));
      const output = join(cwd, 'out.html');
      const result = spawnSync(process.execPath, [
        repoPath('dist', 'cli.js'),
        repoPath('fixtures', 'agl-base-files.spdx.json'),
        '--lang',
        lang,
        '-o',
        output,
      ], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      const fresh = await readFile(output, 'utf8');
      const committed = await readFile(repoPath('examples', `agl-base-files.${lang}.html`), 'utf8');
      assert.equal(fresh, committed);
      assert.match(committed, new RegExp(`<html lang="${lang}">`));
    }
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
