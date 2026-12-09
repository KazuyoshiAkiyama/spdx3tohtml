import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { textCell } from '../src/app/table.ts';

describe('table cell', () => {
  it('renders a value as text', () => {
    const { document } = parseHTML('<!DOCTYPE html><body></body></html>');
    const node = textCell(document, '<img src="https://evil.example/x">');
    assert.equal(node.querySelector('img'), null);
    assert.equal(node.childNodes.length, 1);
    assert.equal(node.childNodes[0]?.nodeType, node.TEXT_NODE);
    assert.equal(node.textContent, '<img src="https://evil.example/x">');
  });
});
