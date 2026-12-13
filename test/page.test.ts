import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { serializeDocument, parseDocument, graphOf } from '../src/model/document.ts';
import { parseHTML } from 'linkedom';
import { escapeEmbeddedSource, escapeJsonForScript } from '../src/html/escape.ts';
import { CONTENT_SECURITY_POLICY, renderPage } from '../src/html/page.ts';

function pageFor(value: unknown): string {
  return renderPage({
    title: 'A <B> & "C"',
    css: 'body::after{content:"</style>"}',
    js: 'const marker = "</script>";',
    documentJson: JSON.stringify(value),
    notices: '{}',
  });
}

describe('renderPage', () => {
  it('marks the app element only when edit is off', () => {
    const base = { title: 't', css: '', js: '', documentJson: '{}', notices: '{}' };
    const off = renderPage({ ...base, edit: false });
    assert.match(off, /<div id="app" data-edit="off"><\/div>/);
    assert.equal(renderPage({ ...base, edit: true }), renderPage(base));
    assert.match(renderPage(base), /<div id="app"><\/div>/);
    assert.equal(off.replace(' data-edit="off"', ''), renderPage(base));
  });

  it('writes U+2029 as the six characters backslash u 2 0 2 9', () => {
    assert.equal(escapeJsonForScript('"a\u2029b"'), '"a\\u2029b"');
    const html = pageFor({ '@graph': [{ name: 'a\u2029b' }] });
    assert.equal(html.includes('\u2029'), false);
    const data = html.match(/id="spdx-data">([\s\S]*?)<\/script>/);
    assert.ok(data?.[1]);
    assert.ok(data[1].includes('a\\u2029b'));
    const parsed = JSON.parse(data[1]) as { '@graph': { name: string }[] };
    assert.equal(parsed['@graph'][0]?.name, 'a\u2029b');
  });

  it('escapes script terminators and line separators inside the data script', () => {
    const html = pageFor({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [{
        type: 'software_Package',
        spdxId: 'urn:x',
        name: '</script><script>alert(1)</script>\u2028&',
      }],
    });
    assert.equal(html.includes('</script><script>alert'), false);
    assert.equal(html.includes('\u2028'), false);
    assert.match(html, /\\u003c\/script\\u003e/);
    assert.match(html, /\\u2028/);
    assert.match(html, /\\u0026/);
    assert.equal(escapeJsonForScript('<'), '\\u003c');
    const data = html.match(/<script type="application\/ld\+json" id="spdx-data">([\s\S]*?)<\/script>/);
    assert.ok(data?.[1]);
    const parsed = JSON.parse(data[1]) as { '@graph': { name: string }[] };
    assert.equal(parsed['@graph'][0]?.name, '</script><script>alert(1)</script>\u2028&');
  });

  it('embeds the script so that parsing the page gives back the escaped source', () => {
    const js = 'const pair = `a\0b`; const cut = "a\0b".split(`\0`); const end = "</script>"; const note = "<!-- x";';
    const escaped = escapeEmbeddedSource(js);
    assert.equal(escaped.includes('\0'), false);
    assert.equal(escaped, 'const pair = `a\\u0000b`; const cut = "a\\u0000b".split(`\\u0000`); const end = "<\\/script>"; const note = "<\\!-- x";');
    assert.equal(escapeEmbeddedSource(escaped), escaped);
    const html = renderPage({ title: 'spdx3tohtml', css: '', js, documentJson: '{}', notices: '{}' });
    assert.equal(html.includes('\0'), false);
    const { document } = parseHTML(html);
    assert.equal(document.getElementById('app-script')?.textContent, escaped);
  });

  it('declares the device width so a phone lays the page out at its own width', () => {
    const html = renderPage({ title: 'spdx3tohtml', css: '', js: '', documentJson: '{}', notices: '{}' });
    assert.equal(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'), true);
  });

  it('escapes the title and refuses http links in the shell', () => {
    const html = pageFor({ '@context': 'c', '@graph': [] });
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<title>A &lt;B&gt; &amp; &quot;C&quot;<\/title>/);
    assert.match(html, new RegExp(`content="${CONTENT_SECURITY_POLICY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
    assert.equal(/\s(?:src|href)\s*=\s*["']https?:/i.test(html), false);
    assert.match(html, /<\\\/style>/);
    assert.match(html, /<\\\/script>/);
  });

  it('embeds a serialized document that parses back to the same graph', () => {
    const doc = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      extra: true,
      '@graph': [{ type: 'Person', spdxId: 'urn:p', name: 'Ada' }],
    }));
    const html = renderPage({
      title: 'spdx3tohtml',
      css: '',
      js: '',
      documentJson: serializeDocument(doc),
      notices: '{}',
    });
    const data = html.match(/id="spdx-data">([\s\S]*?)<\/script>/);
    assert.ok(data?.[1]);
    const again = parseDocument(data[1]);
    assert.equal(again.root['extra'], true);
    assert.deepEqual(graphOf(again), graphOf(doc));
  });

  it('changes only the lang attribute when the UI language changes', () => {
    const documentJson = JSON.stringify({ '@context': 'c', '@graph': [{ type: 'Person', spdxId: 'urn:p' }] });
    const english = renderPage({ title: 'spdx3tohtml', css: '', js: '', documentJson, notices: '{}', lang: 'en' });
    const japanese = renderPage({ title: 'spdx3tohtml', css: '', js: '', documentJson, notices: '{}', lang: 'ja' });
    assert.match(english, /<html lang="en">/);
    assert.match(japanese, /<html lang="ja">/);
    const data = (html: string) => html.match(/id="spdx-data">([\s\S]*?)<\/script>/)?.[1];
    assert.equal(data(english), data(japanese));
  });
});

describe('renderPage notices', () => {
  it('embeds the notices as inert JSON that survives a closing script tag', () => {
    const notices = JSON.stringify({ text: 'a </script><!-- b' });
    const html = renderPage({ title: 't', css: '', js: '', documentJson: '{}', notices });
    const found = html.match(/<script type="application\/json" id="license-notices">([\s\S]*?)<\/script>/);
    assert.ok(found?.[1]);
    assert.equal(JSON.parse(found[1]).text, 'a </script><!-- b');
  });
});
