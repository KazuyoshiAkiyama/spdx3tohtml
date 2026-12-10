// Sigma's own label grid only limits how many labels a screen cell holds,
// so two long labels in neighbouring cells are drawn on top of each other.

export const LABEL_SIZE = 12;
// The gap between a node and its label, which is Sigma's default.
export const LABEL_MARGIN = 5;
export const LABEL_PADDING = 2;
export const LABEL_GAP = 3;
export const LABEL_EDGE = 4;

export const RANK_SELECTED = 0;
export const RANK_HOVERED = 1;
export const RANK_NEIGHBOR = 2;
export const RANK_PLAIN = 3;
export type LabelRank = typeof RANK_SELECTED | typeof RANK_HOVERED | typeof RANK_NEIGHBOR | typeof RANK_PLAIN;

export interface LabelCandidate {
  id: string;
  x: number;
  y: number;
  radius: number;
  width: number;
  rank: LabelRank;
  depth: number;
  degree: number;
}

export type LabelSide = 'below' | 'right' | 'left';

export interface LabelBox {
  id: string;
  side: LabelSide;
  width: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LabelStage {
  left: number;
  right: number;
}

const WHOLE_PLANE: LabelStage = { left: -Infinity, right: Infinity };
const SIDES: readonly LabelSide[] = ['below', 'right', 'left'];
const NODE_GAP = LABEL_MARGIN - LABEL_PADDING;
export const SHORTEST_LABEL = 48;

export function labelBox(candidate: LabelCandidate, stage: LabelStage = WHOLE_PLANE): LabelBox {
  const rooms = SIDES.map((side) => ({ side, room: roomAt(candidate, side, stage) }));
  const widest = rooms.find((entry) => entry.room >= candidate.width) ?? rooms.reduce((best, entry) => (entry.room > best.room ? entry : best));
  if (widest.room < Math.min(candidate.width, SHORTEST_LABEL)) return boxAt(candidate, 'below', candidate.width);
  return boxAt(candidate, widest.side, Math.min(candidate.width, widest.room));
}

function roomAt(candidate: LabelCandidate, side: LabelSide, stage: LabelStage): number {
  const { x, radius } = candidate;
  if (side === 'below') return 2 * Math.min(x - stage.left, stage.right - x) - LABEL_PADDING * 2;
  const start = side === 'right' ? x + radius + NODE_GAP : x - radius - NODE_GAP;
  if (start < stage.left || start > stage.right) return 0;
  return (side === 'right' ? stage.right - start : start - stage.left) - LABEL_PADDING * 2;
}

function boxAt(candidate: LabelCandidate, side: LabelSide, width: number): LabelBox {
  const { id, x, y, radius } = candidate;
  const wide = width + LABEL_PADDING * 2;
  const high = LABEL_SIZE + LABEL_PADDING * 2;
  if (side === 'below') return { id, side, width, left: x - wide / 2, top: y + radius + NODE_GAP, right: x + wide / 2, bottom: y + radius + NODE_GAP + high };
  const left = side === 'right' ? x + radius + NODE_GAP : x - radius - NODE_GAP - wide;
  return { id, side, width, left, top: y - high / 2, right: left + wide, bottom: y + high / 2 };
}

export function boxesCollide(left: LabelBox, right: LabelBox, gap = 0): boolean {
  return left.left < right.right + gap && right.left < left.right + gap && left.top < right.bottom + gap && right.top < left.bottom + gap;
}

export function comparePriority(left: LabelCandidate, right: LabelCandidate): number {
  return left.rank - right.rank
    || left.depth - right.depth
    || right.degree - left.degree
    || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

const CELL_WIDTH = 96;
const CELL_HEIGHT = 24;

export function chooseLabels(candidates: readonly LabelCandidate[], sorted = false, stage: LabelStage = WHOLE_PLANE): LabelBox[] {
  const order = sorted ? candidates : [...candidates].sort(comparePriority);
  const cells = new Map<string, LabelBox[]>();
  const chosen: LabelBox[] = [];
  for (const candidate of order) {
    if (!(candidate.width > 0)) continue;
    const box = labelBox(candidate, stage);
    const firstColumn = Math.floor((box.left - LABEL_GAP) / CELL_WIDTH);
    const lastColumn = Math.floor((box.right + LABEL_GAP) / CELL_WIDTH);
    const firstRow = Math.floor((box.top - LABEL_GAP) / CELL_HEIGHT);
    const lastRow = Math.floor((box.bottom + LABEL_GAP) / CELL_HEIGHT);
    let free = true;
    for (let column = firstColumn; free && column <= lastColumn; column += 1) {
      for (let row = firstRow; free && row <= lastRow; row += 1) {
        free = !(cells.get(`${column}:${row}`) ?? []).some((other) => boxesCollide(box, other, LABEL_GAP));
      }
    }
    if (!free) continue;
    chosen.push(box);
    for (let column = firstColumn; column <= lastColumn; column += 1) {
      for (let row = firstRow; row <= lastRow; row += 1) {
        const key = `${column}:${row}`;
        const cell = cells.get(key);
        if (cell) cell.push(box);
        else cells.set(key, [box]);
      }
    }
  }
  return chosen;
}

export function labelCollisions(boxes: readonly LabelBox[]): [string, string][] {
  const found: [string, string][] = [];
  const byLeft = [...boxes].sort((left, right) => left.left - right.left);
  byLeft.forEach((box, place) => {
    for (let next = place + 1; next < byLeft.length; next += 1) {
      const other = byLeft[next];
      if (!other || other.left >= box.right) break;
      if (boxesCollide(box, other)) found.push([box.id, other.id]);
    }
  });
  return found;
}
