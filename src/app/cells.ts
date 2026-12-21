import type { Lang } from '../html/page.ts';
import { cellText, showsIdentifier } from '../model/tables.ts';
import type { Cell } from '../model/cell.ts';
import type { Basis } from '../model/diff-match.ts';
import { patchText, type ChangeKind, type PatchLine } from '../model/diff.ts';
import type { VexStatus } from '../model/vex.ts';
import { text, type CopyKey } from './i18n.ts';

export const CHANGE_LABEL = { added: 'changeAdded', removed: 'changeRemoved', changed: 'changeChanged', same: 'changeSame' } as const satisfies Record<ChangeKind, CopyKey>;

const BASIS_LABEL = { spdxId: 'basisSpdxId', packageUrl: 'basisPackageUrl', name: 'basisName', content: 'basisContent', root: 'basisRoot' } as const satisfies Record<Basis, CopyKey>;

export function patchLine(owner: Document, line: PatchLine, tag: 'span' | 'li', className = ''): HTMLElement {
  const node = owner.createElement(tag);
  node.className = `patch-line ${className}`.trimEnd();
  node.dataset['sign'] = line.sign;
  node.textContent = patchText(line);
  return node;
}

export interface CellActions {
  lang: Lang;
  chip(index: number): void;
  jump?(): void;
  overflow(): void;
  finding(key: string, narrowed: boolean): void;
  status?(status: VexStatus): void;
  editing?(): boolean;
}

export function drawCell(owner: Document, cell: Cell | undefined, actions: CellActions): HTMLElement {
  const node = owner.createElement('span');
  if (!cell) return node;
  switch (cell.kind) {
    case 'text':
      node.className = 'cell-text';
      if (cell.href !== undefined) {
        const link = webLink(owner, cell.href, cell.text);
        link.addEventListener('click', (event) => {
          // In Edit a plain click selects the cell, and a second one opens its editor.
          const pointer = event.detail > 0;
          if (pointer && (event.detail > 1 || (actions.editing?.() === true && !event.ctrlKey && !event.metaKey))) event.preventDefault();
        });
        node.append(link);
      } else node.textContent = cell.text;
      if (cell.identifier) showEnd(node);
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
      const open = control(owner, 'cell-overflow', '', actions.overflow);
      const brief = owner.createElement('span');
      brief.className = 'cell-text';
      brief.textContent = cell.first;
      open.append(brief);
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
    case 'statuses':
      node.className = 'cell-statuses';
      for (const { status, count } of cell.statuses) {
        const label = count === undefined ? status : `${status} ${count}`;
        const open = actions.status;
        const badge = open ? control(owner, 'package-findings', label, () => open(status)) : owner.createElement('span');
        badge.className = 'vex-badge';
        badge.dataset['status'] = status;
        if (open) badge.title = text(actions.lang, 'openFindings', { status });
        else badge.textContent = label;
        node.append(badge);
      }
      return node;
    case 'findings':
      node.className = 'cell-findings';
      if (cell.findings.length > 0) {
        const total = owner.createElement('span');
        total.className = 'findings-total';
        total.dataset['role'] = 'package-findings-total';
        total.textContent = text(actions.lang, 'findingsTotal', { count: cell.findings.length, open: cell.findings.filter(({ status }) => status === undefined).length });
        node.append(total);
      }
      for (const { key, label, status } of cell.findings.slice(0, FINDINGS_SHOWN)) {
        const open = key === null ? owner.createElement('span') : control(owner, 'package-finding', '', () => actions.finding(key, false));
        const name = owner.createElement('span');
        name.className = 'finding-name';
        name.textContent = label;
        open.append(name);
        open.className = 'chip finding';
        open.title = status === undefined ? label : `${label} · ${status}`;
        if (key !== null) {
          open.dataset['finding'] = key;
          open.title += `\n${text(actions.lang, 'openFinding')}`;
        }
        if (status !== undefined) {
          const badge = owner.createElement('span');
          badge.className = 'vex-badge';
          badge.dataset['status'] = status;
          badge.textContent = status;
          open.append(' ', badge);
        }
        node.append(open);
      }
      const left = cell.findings[FINDINGS_SHOWN];
      if (left) {
        const { key } = left;
        const more = key === null ? owner.createElement('span') : control(owner, 'package-findings-more', '', () => actions.finding(key, true));
        more.className = 'chip finding findings-more';
        more.textContent = `+${cell.findings.length - FINDINGS_SHOWN}`;
        more.title = key === null ? cellText({ kind: 'findings', findings: cell.findings.slice(FINDINGS_SHOWN) }) : text(actions.lang, 'openAllFindings', { count: cell.findings.length });
        node.append(more);
      }
      return node;
    case 'change': {
      node.className = 'cell-change';
      const mark = owner.createElement('span');
      mark.className = 'change-mark';
      mark.dataset['change'] = cell.change;
      const label = text(actions.lang, CHANGE_LABEL[cell.change]);
      mark.textContent = cell.basis === null ? label : `${label}: ${text(actions.lang, BASIS_LABEL[cell.basis])}`;
      node.append(mark);
      const [first] = cell.details;
      if (first !== undefined) {
        const open = control(owner, 'cell-overflow', '', actions.overflow);
        for (const line of first) open.append(patchLine(owner, line, 'span', 'cell-text'));
        open.title = cell.details.flat().map(patchText).join('\n');
        if (cell.details.length > 1) {
          const more = owner.createElement('span');
          more.className = 'cell-more';
          more.textContent = `+${cell.details.length - 1}`;
          open.append(more);
        }
        node.append(open);
      }
      return node;
    }
    case 'jump': {
      const jump = actions.jump;
      if (!jump) {
        node.className = 'cell-text';
        node.textContent = cell.text;
        if (cell.identifier) showEnd(node);
        node.title = cell.text;
        if (cell.target === null) {
          const mark = owner.createElement('span');
          mark.className = 'mark-unmatched';
          mark.textContent = text(actions.lang, 'unmatched');
          mark.title = text(actions.lang, 'unmatchedHint');
          node.prepend(mark, ' ');
        }
        return node;
      }
      node.className = 'cell-jump';
      const link = control(owner, 'package-graph', cell.text, jump, onLinkText);
      if (cell.identifier) showEnd(link);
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

export function webLink(owner: Document, href: string, label: string): HTMLAnchorElement {
  const link = owner.createElement('a');
  link.className = 'web-link';
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.referrerPolicy = 'no-referrer';
  link.dataset['role'] = 'web-link';
  // A drag over the cells selects them, and the browser would drag the link instead.
  link.draggable = false;
  link.textContent = label;
  return link;
}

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
  node.textContent = cellText(cell);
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
      if (showsIdentifier(chip)) showEnd(plain);
      plain.title = chip.id;
      node.append(plain);
      continue;
    }
    const pick = control(owner, 'chip', chip.label, () => actions.chip(index));
    pick.className = 'chip';
    if (showsIdentifier(chip)) showEnd(pick);
    pick.dataset['index'] = String(index);
    pick.title = chip.id;
    node.append(pick);
  }
}

export function showEnd(node: HTMLElement): void {
  const run = node.ownerDocument.createElement('bdi');
  run.textContent = node.textContent;
  node.classList.add('tail-first');
  node.replaceChildren(run);
}

const FINDINGS_SHOWN = 3;

const JUMP_EDGE = 3;

// A click from the keyboard has no position, so it counts as on the text.
function onLinkText(event: Event, link: HTMLElement): boolean {
  if (!('clientX' in event) || typeof event.clientX !== 'number') return true;
  if ('detail' in event && event.detail === 0) return true;
  const box = link.getBoundingClientRect();
  if (!(box.width > JUMP_EDGE * 2)) return true;
  return event.clientX >= box.left + JUMP_EDGE && event.clientX <= box.right - JUMP_EDGE;
}

function control(owner: Document, role: string, label: string, act: () => void, accepts: (event: Event, node: HTMLElement) => boolean = () => true): HTMLButtonElement {
  const node = owner.createElement('button');
  node.type = 'button';
  node.dataset['role'] = role;
  node.textContent = label;
  node.addEventListener('click', (event) => {
    if (!accepts(event, node)) return;
    event.stopPropagation();
    act();
  });
  return node;
}
