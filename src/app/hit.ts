export interface Point {
  x: number;
  y: number;
}

export interface PlacedNode extends Point {
  id: string;
  index: number;
  radius: number;
}

export const CLICK_TOLERANCE = 4;
export const NODE_REACH = 24;
export const PICK_PADDING = 6;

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

export function nodeUnder(nodes: readonly PlacedNode[], at: Point): PlacedNode | undefined {
  let best: PlacedNode | undefined;
  let bestDistance = Infinity;
  for (const node of nodes) {
    const distance = Math.hypot(node.x - at.x, node.y - at.y);
    if (distance > node.radius + PICK_PADDING || distance >= bestDistance) continue;
    best = node;
    bestDistance = distance;
  }
  return best;
}

// A press that may start a drag: the primary button or one finger, and not on the connect handle, which has its own gesture.
export function isDragPress(original: { target: EventTarget | null; button?: number; touches?: { length: number } }): boolean {
  if (original.target instanceof Element && original.target.closest('.connect-handle')) return false;
  return original.touches ? original.touches.length === 1 : original.button === 0;
}

export type DragEnd = 'dragged' | 'clicked' | 'idle';

export interface NodeDrag {
  press(id: string, at: Point, origin: Point): void;
  held(): boolean;
  move(to: Point): { id: string; at: Point } | null;
  release(): DragEnd;
  ended(): DragEnd;
}

export function nodeDrag(toGraph: (at: Point) => Point): NodeDrag {
  let hold: { id: string; press: Point; origin: Point; dragging: boolean } | null = null;
  let last: DragEnd = 'idle';
  return {
    press(id, at, origin) {
      hold = { id, press: at, origin, dragging: false };
      last = 'idle';
    },
    held: () => hold !== null,
    move(to) {
      if (!hold || (!hold.dragging && isClick(hold.press, to))) return null;
      hold.dragging = true;
      const from = toGraph(hold.press);
      const now = toGraph(to);
      return { id: hold.id, at: { x: hold.origin.x + now.x - from.x, y: hold.origin.y + now.y - from.y } };
    },
    release() {
      last = hold === null ? 'idle' : hold.dragging ? 'dragged' : 'clicked';
      hold = null;
      return last;
    },
    ended: () => last,
  };
}

export function layoutPlace(layout: Point | undefined): Point {
  return { x: layout?.x ?? 0, y: -(layout?.y ?? 0) };
}
