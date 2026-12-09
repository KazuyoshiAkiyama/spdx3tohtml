import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { drawCell, drawFullCell, type CellActions } from '../src/app/cells.ts';

const EVIL = '<img src="https://evil.example/x">';

function actions(log: string[]): CellActions {
  return {
    lang: 'ja',
    chip: (index) => log.push(`chip ${index}`),
    jump: () => log.push('jump'),
    overflow: () => log.push('overflow'),
  };
}

describe('table cell', () => {
  const { document, Event } = parseHTML('<!DOCTYPE html><body></body></html>');
  const click = (target: Element | null): void => {
    target?.dispatchEvent(new Event('click', { bubbles: true }));
  };

  it('renders every kind of value as text', () => {
    const cells = [
      drawCell(document, { kind: 'text', text: EVIL }, actions([])),
      drawCell(document, { kind: 'jump', text: EVIL }, actions([])),
      drawCell(document, { kind: 'overflow', first: EVIL, values: [EVIL, EVIL] }, actions([])),
      drawCell(document, { kind: 'chips', unowned: false, chips: [{ index: 1, id: EVIL, label: EVIL }, { index: null, id: EVIL, label: EVIL }] }, actions([])),
      drawFullCell(document, { kind: 'overflow', first: EVIL, values: [EVIL] }, actions([])),
    ];
    for (const node of cells) {
      assert.equal(node.querySelector('img'), null);
      assert.ok(node.textContent?.includes(EVIL));
    }
  });

  it('draws a chip for each referenced element and plain text for one outside the document', () => {
    const log: string[] = [];
    const node = drawCell(document, { kind: 'chips', unowned: false, chips: [{ index: 4, id: 'urn:a', label: 'alpha' }, { index: null, id: 'urn:x', label: 'NOASSERTION' }] }, actions(log));
    assert.deepEqual([...node.querySelectorAll('button[data-role="chip"]')].map((chip) => chip.textContent), ['alpha']);
    assert.equal(node.querySelector('span.chip-text')?.textContent, 'NOASSERTION');
    click(node.querySelector('button[data-role="chip"]'));
    assert.deepEqual(log, ['chip 4']);
  });

  it('says in the interface language that a file has no owner', () => {
    assert.equal(drawCell(document, { kind: 'chips', unowned: true, chips: [] }, actions([])).textContent, '未所属');
  });

  it('shows the first value of an overflow cell with the count of the others, and keeps a click from the row', () => {
    const log: string[] = [];
    const row = document.createElement('div');
    row.addEventListener('click', () => log.push('row'));
    const node = drawCell(document, { kind: 'overflow', first: 'sha256: abc…', values: ['sha256: abcdef', 'sha512: 123456'] }, actions(log));
    row.append(node);
    const open = node.querySelector('button[data-role="cell-overflow"]');
    assert.match(open?.textContent ?? '', /^sha256: abc…\+1$/);
    click(open);
    assert.deepEqual(log, ['overflow']);
    assert.equal(drawCell(document, { kind: 'overflow', first: '', values: [] }, actions([])).querySelector('button'), null);
  });

  it('draws a package name as the link to its graph and a number as a number', () => {
    const log: string[] = [];
    const node = drawCell(document, { kind: 'jump', text: 'base-files' }, actions(log));
    click(node.querySelector('button[data-role="package-graph"]'));
    assert.deepEqual(log, ['jump']);
    assert.equal(drawCell(document, { kind: 'number', value: 12 }, actions([])).className, 'cell-number');
  });
});
