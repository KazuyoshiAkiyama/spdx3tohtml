import assert from 'node:assert/strict';
import { it } from 'node:test';
import { comparePages } from '../scripts/compare-pages.mjs';

const page = (style: string, program: string, body: string): string =>
  `<head><style>${style}</style></head><body>${body}<script id="app-script">${program}</script><script id="data">{}</script></body>`;

it('ignores the program and the style, and names the first other difference', () => {
  assert.equal(comparePages(page('a{}', 'one()', 'x'), page('b{color:red}', 'two();three()', 'x')), null);
  assert.match(comparePages(page('a{}', 'one()', 'x'), page('a{}', 'one()', 'y')) ?? '', /x<script/);
});
