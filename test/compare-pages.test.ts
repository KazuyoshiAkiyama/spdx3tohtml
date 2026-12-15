import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { it } from 'node:test';
import { comparePages } from '../scripts/compare-pages.mjs';

const page = (style: string, program: string, body: string): string =>
  `<head><style>${style}</style></head><body>${body}<script id="app-script">${program}</script><script id="data">{}</script></body>`;

it('ignores the program and the style, and names the first other difference', () => {
  assert.equal(comparePages(page('a{}', 'one()', 'x'), page('b{color:red}', 'two();three()', 'x')), null);
  assert.match(comparePages(page('a{}', 'one()', 'x'), page('a{}', 'one()', 'y')) ?? '', /x<script/);
});

it('compares the embedded documents decoded, whether a page holds them as JSON or as gzip in base64', () => {
  const json = '{"name":"a</script>\u2028&","path":"\\\\u003c"}';
  const plain = (id: string, text: string): string => `<script type="application/ld+json" id="${id}">${text.replace('<', '\\u003c').replace('>', '\\u003e').replace('\u2028', '\\u2028').replace('&', '\\u0026')}</script>`;
  const packed = (id: string, text: string): string => `<script type="application/octet-stream" id="${id}" data-encoding="gzip+base64">${gzipSync(text).toString('base64')}</script>`;
  assert.equal(comparePages(page('', '', plain('spdx-data', json)), page('', '', packed('spdx-data', json))), null);
  assert.equal(comparePages(page('', '', packed('diff-base" data-name="old.json', json)), page('', '', plain('diff-base" data-name="old.json', json))), null);
  assert.match(comparePages(page('', '', plain('spdx-data', json)), page('', '', packed('spdx-data', '{"name":"b"}'))) ?? '', /differ/);
});
