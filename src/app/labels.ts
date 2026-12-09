// Node label selection. Sigma's own label grid only limits how many labels a
// screen cell holds, so two long labels in neighbouring cells are drawn on
// top of each other. The page chooses the labels itself: it takes the
// candidates in priority order and draws a label only where its box touches
// no box that is already drawn.

export const LABEL_SIZE = 12;
// The gap between a node and its label, which is Sigma's default.
export const LABEL_MARGIN = 5;
// The padding of the label background.
export const LABEL_PADDING = 2;
// The clear space kept between two label boxes.
export const LABEL_GAP = 3;

// What sets a label apart. A lower rank claims its space first.
export const RANK_SELECTED = 0;
export const RANK_HOVERED = 1;
export const RANK_NEIGHBOR = 2;
export const RANK_PLAIN = 3;
export type LabelRank = typeof RANK_SELECTED | typeof RANK_HOVERED | typeof RANK_NEIGHBOR | typeof RANK_PLAIN;

export interface LabelCandidate {
  id: string;
  // The node center and its radius, in viewport pixels.
  x: number;
  y: number;
  radius: number;
  // The width of the label text in pixels.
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

// The box of a label drawn below its node, with its background.
export function labelBox(candidate: LabelCandidate): LabelBox {
  const half = candidate.width / 2 + LABEL_PADDING;
  const top = candidate.y + candidate.radius + LABEL_MARGIN - LABEL_PADDING;
  return { id: candidate.id, left: candidate.x - half, top, right: candidate.x + half, bottom: top + LABEL_SIZE + LABEL_PADDING * 2 };
}

export function boxesCollide(left: LabelBox, right: LabelBox, gap = 0): boolean {
  return left.left < right.right + gap && right.left < left.right + gap && left.top < right.bottom + gap && right.top < left.bottom + gap;
}

// The order in which labels claim space: the selected node, the hovered
// node, the neighbors of the selection, and then every other node, the
// shallower first and, at one depth, the better connected first.
export function comparePriority(left: LabelCandidate, right: LabelCandidate): number {
  return left.rank - right.rank
    || left.depth - right.depth
    || right.degree - left.degree
    || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

const CELL_WIDTH = 96;
const CELL_HEIGHT = 24;

// Chooses the labels to draw. The result is free of collisions: a candidate
// whose box comes within LABEL_GAP of a box already chosen is dropped, so
// the first candidate in priority order is always drawn. With `sorted`, the
// candidates are taken in the order given.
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

// The pairs of boxes that overlap. A correct selection has none.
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
