import type { Lang } from '../html/page.ts';
import type { Cell } from '../model/tables.ts';
import { text } from './i18n.ts';

export interface CellActions {
  lang: Lang;
  // Selects the element that a chip names.
  chip(index: number): void;
  // Opens the graph of the row's element.
  jump(): void;
  // Opens the popup with every value of an overflow cell.
  overflow(): void;
}

// Draws one cell on one line. Values reach the page as text nodes only.
// A control in a cell keeps its click from the row, so the row is not
// selected in place of what the control does.
export function drawCell(owner: Document, cell: Cell | undefined, actions: CellActions): HTMLElement {
  const node = owner.createElement('span');
  if (!cell) return node;
  switch (cell.kind) {
    case 'text':
      node.className = 'cell-text';
      node.textContent = cell.text;
      node.title = cell.text;
      return node;
    case 'number':
      node.className = 'cell-number';
      node.textContent = String(cell.value);
      return node;
    case 'chips':
      fillChips(node, cell, actions);
      return node;
    case 'overflow': {
      node.className = 'cell-overflow';
      if (cell.values.length === 0) return node;
      const open = control(owner, 'cell-overflow', cell.first, actions.overflow);
      open.title = cell.values.join('\n');
      if (cell.values.length > 1) {
        const more = owner.createElement('span');
        more.className = 'cell-more';
        more.textContent = `+${cell.values.length - 1}`;
        open.append(more);
      }
      node.append(open);
      return node;
    }
    case 'jump': {
      node.className = 'cell-jump';
      const link = control(owner, 'package-graph', cell.text, actions.jump);
      link.title = cell.text;
      node.append(link);
      return node;
    }
    default: {
      const exhaustive: never = cell;
      return exhaustive;
    }
  }
}

// Draws a cell with every value in full, for the Document panel.
export function drawFullCell(owner: Document, cell: Cell, actions: Pick<CellActions, 'lang' | 'chip'>): HTMLElement {
  const node = owner.createElement('span');
  if (cell.kind === 'chips') {
    fillChips(node, cell, actions);
    return node;
  }
  if (cell.kind === 'overflow') {
    for (const value of cell.values) {
      const line = owner.createElement('span');
      line.className = 'cell-line';
      line.textContent = value;
      node.append(line);
    }
    return node;
  }
  node.textContent = cell.kind === 'number' ? String(cell.value) : cell.text;
  return node;
}

function fillChips(node: HTMLElement, cell: Extract<Cell, { kind: 'chips' }>, actions: Pick<CellActions, 'lang' | 'chip'>): void {
  const owner = node.ownerDocument;
  node.className = 'cell-chips';
  if (cell.unowned) {
    node.classList.add('cell-muted');
    node.textContent = text(actions.lang, 'unowned');
    return;
  }
  for (const chip of cell.chips) {
    const index = chip.index;
    if (index === null) {
      const plain = owner.createElement('span');
      plain.className = 'chip chip-text';
      plain.textContent = chip.label;
      plain.title = chip.id;
      node.append(plain);
      continue;
    }
    const pick = control(owner, 'chip', chip.label, () => actions.chip(index));
    pick.className = 'chip';
    pick.dataset['index'] = String(index);
    pick.title = chip.id;
    node.append(pick);
  }
}

function control(owner: Document, role: string, label: string, act: () => void): HTMLButtonElement {
  const node = owner.createElement('button');
  node.type = 'button';
  node.dataset['role'] = role;
  node.textContent = label;
  node.addEventListener('click', (event) => {
    event.stopPropagation();
    act();
  });
  return node;
}
