import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clipOf, toHtmlTable, toTsv } from '../src/model/tsv.ts';

describe('toTsv', () => {
  it('joins plain cells with tabs and lines with line feeds, with no trailing line break', () => {
    assert.equal(toTsv([['a', 'b'], ['c', 'd']]), 'a\tb\nc\td');
  });

  it('keeps empty cells as empty fields', () => {
    assert.equal(toTsv([['a', '', 'c'], ['', '', '']]), 'a\t\tc\n\t\t');
  });

  it('wraps a field that holds a tab', () => {
    assert.equal(toTsv([['a\tb', 'c']]), '"a\tb"\tc');
  });

  it('wraps a field that holds a line break, so the row count survives', () => {
    assert.equal(toTsv([['one\ntwo', 'x'], ['y', 'z']]), '"one\ntwo"\tx\ny\tz');
  });

  it('wraps a field that holds CR LF or a lone CR', () => {
    assert.equal(toTsv([['one\r\ntwo', 'three\rfour']]), '"one\r\ntwo"\t"three\rfour"');
  });

  it('wraps a field that holds a quote and doubles the quote', () => {
    assert.equal(toTsv([['say "hi"', 'x']]), '"say ""hi"""\tx');
  });

  it('gives an empty string for no lines', () => {
    assert.equal(toTsv([]), '');
  });

  it('gives the bare text for a single cell', () => {
    assert.equal(toTsv([['only']]), 'only');
  });
});

describe('toHtmlTable', () => {
  it('makes one row per line and one cell per field', () => {
    assert.equal(toHtmlTable([['a', 'b'], ['c', '']]), '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td></td></tr></table>');
  });

  it('escapes markup, ampersands and quotes, so a value cannot add an element', () => {
    assert.equal(toHtmlTable([['<img src="x">', 'a & b', "it's"]]), '<table><tr><td>&lt;img src=&quot;x&quot;&gt;</td><td>a &amp; b</td><td>it\'s</td></tr></table>');
  });

  it('turns each kind of line break into the <br> that Excel keeps inside its cell', () => {
    const br = '<br style="mso-data-placement:same-cell">';
    assert.equal(toHtmlTable([['one\ntwo\r\nthree\rfour']]), `<table><tr><td>one${br}two${br}three${br}four</td></tr></table>`);
  });

  it('keeps a tab inside its cell', () => {
    assert.equal(toHtmlTable([['a\tb', 'c']]), '<table><tr><td>a\tb</td><td>c</td></tr></table>');
  });
});

describe('clipOf', () => {
  it('copies one cell as its exact text, quotes, a tab and a CRLF included, with no HTML', () => {
    assert.deepEqual(clipOf([['2.0 "beta"\ta\r\nb']]), { text: '2.0 "beta"\ta\r\nb', count: 1 });
  });

  it('copies two cells or more as TSV and an HTML table, and counts the cells', () => {
    assert.deepEqual(clipOf([['a', 'b'], ['c', 'd']]), { text: toTsv([['a', 'b'], ['c', 'd']]), html: toHtmlTable([['a', 'b'], ['c', 'd']]), count: 4 });
  });

  it('counts a single row of two cells as a block', () => {
    assert.equal(clipOf([['a', 'b']]).html, '<table><tr><td>a</td><td>b</td></tr></table>');
  });
});
