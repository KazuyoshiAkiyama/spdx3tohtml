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
    finding: (key, narrowed) => log.push(`finding ${key} ${narrowed}`),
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

  it('shows three vulnerabilities of a package and leads to the others', () => {
    const log: string[] = [];
    const findings = ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key, label: EVIL, status: 'affected' as const }));
    const node = drawCell(document, { kind: 'findings', findings }, actions(log));
    assert.equal(node.querySelector('img'), null);
    const buttons = [...node.querySelectorAll('button')];
    assert.deepEqual([buttons.length, buttons[2]?.textContent, buttons[3]?.textContent], [4, `${EVIL} affected`, '+2']);
    click(buttons[0] ?? null);
    click(buttons[3] ?? null);
    assert.deepEqual(log, ['finding a false', 'finding d true']);
    assert.equal(drawCell(document, { kind: 'findings', findings: findings.slice(0, 3) }, actions([])).querySelectorAll('button').length, 3);
  });

  it('gives the total of the vulnerabilities and the number without a status, also of those that the cell does not show', () => {
    const none = ['a', 'b', 'c', 'd', 'e'].map((key, at) => ({ key, label: key, ...(at < 3 ? { status: 'fixed' as const } : {}) }));
    const total = (findings: typeof none): string | null | undefined => drawCell(document, { kind: 'findings', findings }, actions([])).querySelector('[data-role="package-findings-total"]')?.textContent;
    assert.equal(total(none), '合計 5 · 状態なし 2');
    assert.equal(total(none.slice(0, 2)), '合計 2 · 状態なし 0');
    assert.equal(total(none.slice(3, 4)), '合計 1 · 状態なし 1');
    assert.equal(total([]), undefined);
  });

  it('marks an identifier to show its end, and keeps the whole of it as the text and the tooltip', () => {
    const id = 'https://example.org/spdx/sample/package/_:(a)/';
    const marked = (node: Element | null | undefined): boolean => node?.classList.contains('tail-first') === true;
    const cell = drawCell(document, { kind: 'text', text: id, identifier: true }, actions([]));
    assert.deepEqual([marked(cell), cell.textContent, cell.title], [true, id, id]);
    assert.equal(marked(drawCell(document, { kind: 'text', text: id }, actions([]))), false);

    const log: string[] = [];
    const link = drawCell(document, { kind: 'jump', text: id, identifier: true }, actions(log)).querySelector('button');
    assert.deepEqual([marked(link), link?.textContent, link?.title], [true, id, id]);
    click(link);
    assert.deepEqual(log, ['jump']);
    assert.equal(marked(drawCell(document, { kind: 'jump', text: 'base-files' }, actions([])).querySelector('button')), false);

    const chips = [{ index: 2, id, label: id }, { index: null, id: 'urn:x', label: 'urn:x' }, { index: 3, id, label: 'alpha' }];
    for (const draw of [drawCell, drawFullCell]) {
      const drawn = [...draw(document, { kind: 'chips', unowned: false, chips }, actions(log)).querySelectorAll('.chip')];
      assert.deepEqual(drawn.map((chip) => [marked(chip), chip.textContent, chip.getAttribute('title')]), [[true, id, id], [true, 'urn:x', 'urn:x'], [false, 'alpha', id]]);
    }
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
