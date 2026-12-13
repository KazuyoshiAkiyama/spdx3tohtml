import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toTsv } from '../src/model/tsv.ts';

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
