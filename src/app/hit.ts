export interface Point {
  x: number;
  y: number;
}

export interface PlacedNode extends Point {
  id: string;
  index: number;
}

export const CLICK_TOLERANCE = 4;
export const NODE_REACH = 24;

export function isClick(from: Point, to: Point): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) < CLICK_TOLERANCE;
}

export function indexesInRect(nodes: readonly PlacedNode[], from: Point, to: Point): number[] {
  const left = Math.min(from.x, to.x);
  const right = Math.max(from.x, to.x);
  const top = Math.min(from.y, to.y);
  const bottom = Math.max(from.y, to.y);
  const found = new Set<number>();
  for (const node of nodes) {
    if (node.index < 0) continue;
    if (node.x < left || node.x > right || node.y < top || node.y > bottom) continue;
    found.add(node.index);
  }
  return [...found].sort((a, b) => a - b);
}

export function nearestNode(nodes: readonly PlacedNode[], at: Point, reach: number = NODE_REACH): PlacedNode | undefined {
  let best: PlacedNode | undefined;
  let bestDistance = reach;
  for (const node of nodes) {
    const distance = Math.hypot(node.x - at.x, node.y - at.y);
    if (distance > bestDistance) continue;
    best = node;
    bestDistance = distance;
  }
  return best;
}
