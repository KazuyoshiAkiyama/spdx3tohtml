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

const assets = { css: 'body{color:#111}', js: 'globalThis.SPDX_WORKBENCH = true;' };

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
    assert.equal(help.err(), '');

    const version = streams();
    assert.equal(await run(['-v'], {
      stdin: [],
      stdout: version.stdout,
      stderr: version.stderr,
      cwd: tmpdir(),
      stdinIsTTY: true,
    }, assets), 0);
    assert.equal(version.out(), '0.1.0\n');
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
    assert.match(tty.err(), /使い方/);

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

describe('startServer', () => {
  it('reports a busy port as a serve failure', async () => {
    const first = await startServer('<p>one</p>', 0);
    await assert.rejects(startServer('<p>two</p>', first.port), /使用中/);
    await first.close();
  });
});

describe('built cli', () => {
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
});

async function waitForUrl(read: () => string): Promise<string> {
  const started = Date.now();
  while (Date.now() - started < 3000) {
    const match = read().match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) return match[0];
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`URL が出力されませんでした: ${read()}`);
}
