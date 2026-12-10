// Sigma's own label grid only limits how many labels a screen cell holds,
// so two long labels in neighbouring cells are drawn on top of each other.

export const LABEL_SIZE = 12;
// The gap between a node and its label, which is Sigma's default.
export const LABEL_MARGIN = 5;
export const LABEL_PADDING = 2;
export const LABEL_GAP = 3;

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

export interface LabelBox {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function labelBox(candidate: LabelCandidate): LabelBox {
  const half = candidate.width / 2 + LABEL_PADDING;
  const top = candidate.y + candidate.radius + LABEL_MARGIN - LABEL_PADDING;
  return { id: candidate.id, left: candidate.x - half, top, right: candidate.x + half, bottom: top + LABEL_SIZE + LABEL_PADDING * 2 };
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

export function chooseLabels(candidates: readonly LabelCandidate[], sorted = false): LabelBox[] {
  const order = sorted ? candidates : [...candidates].sort(comparePriority);
  const cells = new Map<string, LabelBox[]>();
  const chosen: LabelBox[] = [];
  for (const candidate of order) {
    if (!(candidate.width > 0)) continue;
    const box = labelBox(candidate);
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
