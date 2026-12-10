import dagre from '@dagrejs/dagre';
import { depthOf } from '../model/depth.ts';
import type { DetailSide, GraphElements } from '../model/presentation.ts';
import type { Point } from './hit.ts';

export type FlowDirection = 'LR' | 'TB';
export type LayoutEngine = 'dagre' | 'rings' | 'columns' | 'detail';

// The most that the hierarchy layout is given to place, counted by
// hierarchyCost. Measured in Node: 1,100 units take about half a second,
// 2,000 about one second, and 87,000 about fifty seconds.
export const DAGRE_BUDGET = 2000;

const LABEL_HEIGHT = 18;
const LABEL_CHAR = 6.2;
const LABEL_MAX = 120;
const RANK_GAP = 88;
const NODE_GAP = 28;
const RING_GAP = 150;
const COLUMN_GAP = 180;
const COLUMN_ROW = 56;
const DETAIL_BAND = 320;
const RANK_MIN = 8;
const DETAIL_ROW = { LR: 76, TB: 150 } as const;

export function flowDirection(width: number, height: number): FlowDirection {
  return height > width ? 'TB' : 'LR';
}

// What the hierarchy layout has to place: every node, plus one dummy node
// for each rank that an edge crosses between its ends. The dummy nodes are
// what makes one long chain crossed by long edges cost a minute where a
// scene of the same size takes half a second.
export function hierarchyCost(elements: GraphElements): number {
  const ranks = longestPathRanks(elements);
  let cost = elements.nodes.length;
  for (const edge of elements.edges) {
    const from = ranks.get(edge.data.source);
    const to = ranks.get(edge.data.target);
    if (from === undefined || to === undefined) continue;
    cost += Math.max(0, Math.abs(to - from) - 1);
  }
  return cost;
}

// The rank of a node is the length of the longest path that ends at it. An
// edge that closes a cycle is left out, as the layout reverses it.
function longestPathRanks(elements: GraphElements): Map<string, number> {
  const ranks = new Map<string, number>();
  const out = new Map<string, string[]>();
  for (const node of elements.nodes) {
    ranks.set(node.data.id, 0);
    out.set(node.data.id, []);
  }
  for (const edge of elements.edges) {
    const { source, target } = edge.data;
    if (source === target || !ranks.has(target)) continue;
    out.get(source)?.push(target);
  }
  const OPEN = 1;
  const DONE = 2;
  const state = new Map<string, number>();
  const back = new Map<string, Set<number>>();
  const finished: string[] = [];
  for (const node of elements.nodes) {
    if (state.has(node.data.id)) continue;
    const stack: { id: string; next: number }[] = [{ id: node.data.id, next: 0 }];
    state.set(node.data.id, OPEN);
    for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
      const targets = out.get(top.id) ?? [];
      if (top.next >= targets.length) {
        state.set(top.id, DONE);
        finished.push(top.id);
        stack.pop();
        continue;
      }
      const place = top.next;
      top.next += 1;
      const target = targets[place];
      if (target === undefined) continue;
      const seen = state.get(target);
      if (seen === undefined) {
        state.set(target, OPEN);
        stack.push({ id: target, next: 0 });
      } else if (seen === OPEN) {
        const marked = back.get(top.id) ?? new Set<number>();
        marked.add(place);
        back.set(top.id, marked);
      }
    }
  }
  for (let at = finished.length - 1; at >= 0; at -= 1) {
    const id = finished[at];
    if (id === undefined) continue;
    const next = (ranks.get(id) ?? 0) + 1;
    const skipped = back.get(id);
    (out.get(id) ?? []).forEach((target, place) => {
      if (skipped?.has(place)) return;
      if ((ranks.get(target) ?? 0) < next) ranks.set(target, next);
    });
  }
  return ranks;
}

export function layoutEngine(layout: string, elements: GraphElements): LayoutEngine {
  if (layout === 'detail') return 'detail';
  if (elements.nodes.length > DAGRE_BUDGET) return 'columns';
  if (layout === 'concentric') return 'rings';
  return hierarchyCost(elements) > DAGRE_BUDGET ? 'columns' : 'dagre';
}

export function layoutPositions(elements: GraphElements, layout: string, direction: FlowDirection): Map<string, Point> {
  const engine = layoutEngine(layout, elements);
  switch (engine) {
    case 'detail':
      return anchored(detailBands(elements, direction));
    case 'columns':
      return anchored(depthColumns(elements, direction));
    case 'rings':
      return anchored(depthRings(elements));
    case 'dagre':
      return anchored(hierarchy(elements, direction));
    default: {
      const exhaustive: never = engine;
      return exhaustive;
    }
  }
}

function hierarchy(elements: GraphElements, direction: FlowDirection): Map<string, Point> {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: direction, align: 'UL', nodesep: NODE_GAP, ranksep: RANK_GAP, edgesep: 16 });
  graph.setDefaultEdgeLabel(() => ({}));
  const ordered = [...elements.nodes].sort((left, right) => left.data.order - right.data.order || left.data.index - right.data.index);
  for (const node of ordered) {
    const label = Math.min(LABEL_MAX, node.data.label.length * LABEL_CHAR);
    graph.setNode(node.data.id, { width: Math.max(node.data.size, label), height: node.data.size + LABEL_HEIGHT });
  }
  for (const edge of elements.edges) {
    const { id, source, target } = edge.data;
    if (source === target || !graph.hasNode(source) || !graph.hasNode(target)) continue;
    graph.setEdge(source, target, {}, id);
  }
  dagre.layout(graph);
  const positions = new Map<string, Point>();
  for (const node of elements.nodes) {
    const placed = graph.node(node.data.id);
    positions.set(node.data.id, { x: placed.x, y: placed.y });
  }
  wrapRanks(elements, positions, direction);
  raiseDocument(elements, positions, direction);
  return positions;
}

// The most nodes that one lane of a rank holds. It grows with the square
// root of the graph, so that the whole layout keeps the proportions of the
// screen it flows across: wider than tall for LR, taller than wide for TB.
export function rankCapacity(nodeCount: number, direction: FlowDirection): number {
  return Math.max(RANK_MIN, Math.ceil(Math.sqrt(direction === 'LR' ? nodeCount * 2 : nodeCount / 2.5)));
}

// Folds a rank that holds more nodes than the capacity into several lanes
// side by side, and moves the later ranks along to make room. Without this
// a package with three hundred files makes the layout a strip three hundred
// nodes long, the fit shrinks every node to a dot, and a zoom lands in empty
// space. The layout had spread the other ranks along that strip, so once a
// rank is folded every rank is packed toward the start: its nodes keep their
// order, and no gap between two of them stays wider than one pitch. A graph
// with no rank over the capacity keeps the places the layout gave it.
function wrapRanks(elements: GraphElements, positions: Map<string, Point>, direction: FlowDirection): void {
  const along = direction === 'LR' ? 'x' : 'y';
  const across = direction === 'LR' ? 'y' : 'x';
  const capacity = rankCapacity(elements.nodes.length, direction);
  const ranks = new Map<number, { at: Point; order: number; index: number }[]>();
  let widest = 0;
  for (const node of elements.nodes) {
    const at = positions.get(node.data.id);
    if (!at) continue;
    widest = Math.max(widest, node.data.size);
    const rank = Math.round(at[along]);
    const members = ranks.get(rank) ?? [];
    members.push({ at, order: node.data.order, index: node.data.index });
    ranks.set(rank, members);
  }
  if (![...ranks.values()].some((members) => members.length > capacity)) return;
  const tall = widest + LABEL_HEIGHT + NODE_GAP;
  const wide = Math.max(widest, LABEL_MAX) + NODE_GAP;
  const lane = direction === 'LR' ? wide : tall;
  const pitch = direction === 'LR' ? tall : wide;
  let shift = 0;
  for (const rank of [...ranks.keys()].sort((left, right) => left - right)) {
    const members = ranks.get(rank) ?? [];
    members.sort((left, right) => left.at[across] - right.at[across] || left.order - right.order || left.index - right.index);
    if (members.length <= capacity) {
      let before: number | null = null;
      let place = 0;
      for (const member of members) {
        const was = member.at[across];
        if (before !== null) place += Math.min(pitch, was - before);
        before = was;
        member.at[along] += shift;
        member.at[across] = place;
      }
      continue;
    }
    const lanes = Math.ceil(members.length / capacity);
    const rows = Math.ceil(members.length / lanes);
    members.forEach((member, place) => {
      member.at[along] = rank + shift + Math.floor(place / rows) * lane;
      member.at[across] = (place % rows) * pitch;
    });
    shift += (lanes - 1) * lane;
  }
}

function raiseDocument(elements: GraphElements, positions: Map<string, Point>, direction: FlowDirection): void {
  const along = direction === 'LR' ? 'x' : 'y';
  const across = direction === 'LR' ? 'y' : 'x';
  const ranks = new Map<number, GraphElements['nodes']>();
  for (const node of elements.nodes) {
    const at = positions.get(node.data.id);
    if (!at) continue;
    const rank = Math.round(at[along]);
    const members = ranks.get(rank) ?? [];
    members.push(node);
    ranks.set(rank, members);
  }
  for (const members of ranks.values()) {
    const documents = members.filter((node) => node.data.order === 0);
    const others = members.filter((node) => node.data.order !== 0);
    if (documents.length === 0 || others.length === 0) continue;
    const place = (node: GraphElements['nodes'][number]): number => positions.get(node.data.id)?.[across] ?? 0;
    let first = others.reduce((best, node) => (place(node) < place(best) ? node : best));
    const firstDocument = documents.reduce((best, node) => (place(node) < place(best) ? node : best));
    if (place(firstDocument) < place(first)) continue;
    const byIndex = [...documents].sort((left, right) => right.data.index - left.data.index);
    for (const node of byIndex) {
      const at = positions.get(node.data.id);
      if (!at) continue;
      const gap = direction === 'LR' ? first.data.size / 2 + NODE_GAP + LABEL_HEIGHT + node.data.size / 2 : LABEL_MAX + NODE_GAP;
      at[across] = place(first) - gap;
      first = node;
    }
  }
}

function depthRings(elements: GraphElements): Map<string, Point> {
  const info = depthOf(elements);
  const rings: GraphElements['nodes'][] = [];
  for (const node of elements.nodes) (rings[info.depth.get(node.data.id) ?? 1] ??= []).push(node);
  const positions = new Map<string, Point>();
  let radius = 0;
  rings.forEach((ring, level) => {
    if (!ring || ring.length === 0) return;
    const widest = ring.reduce((best, node) => Math.max(best, node.data.size), 0);
    const needed = (ring.length * (widest + LABEL_MAX / 2)) / (2 * Math.PI);
    if (level === 0 && ring.length === 1) radius = 0;
    else radius = Math.max(radius + RING_GAP, needed);
    ring.forEach((node, place) => {
      const angle = (2 * Math.PI * place) / ring.length - Math.PI / 2;
      positions.set(node.data.id, { x: radius * Math.cos(angle), y: radius * Math.sin(angle) });
    });
  });
  return positions;
}

function depthColumns(elements: GraphElements, direction: FlowDirection): Map<string, Point> {
  const info = depthOf(elements);
  const filled = new Map<number, number>();
  const positions = new Map<string, Point>();
  for (const node of elements.nodes) {
    const level = info.depth.get(node.data.id) ?? 1;
    const place = filled.get(level) ?? 0;
    filled.set(level, place + 1);
    positions.set(node.data.id, direction === 'LR'
      ? { x: level * COLUMN_GAP, y: place * COLUMN_ROW }
      : { x: place * (LABEL_MAX + NODE_GAP), y: level * COLUMN_GAP });
  }
  wrapRanks(elements, positions, direction);
  return positions;
}

function detailBands(elements: GraphElements, direction: FlowDirection): Map<string, Point> {
  const groups: Record<DetailSide, GraphElements['nodes']> = { in: [], center: [], out: [] };
  for (const node of elements.nodes) groups[node.data.side ?? 'out'].push(node);
  const sides: readonly DetailSide[] = ['in', 'center', 'out'];
  const row = DETAIL_ROW[direction];
  const tallest = Math.max(groups.in.length, groups.center.length, groups.out.length, 1);
  const positions = new Map<string, Point>();
  sides.forEach((side, band) => {
    const members = [...groups[side]].sort((left, right) => left.data.order - right.data.order || left.data.index - right.data.index);
    const start = ((tallest - members.length) * row) / 2;
    members.forEach((node, place) => {
      const along = band * DETAIL_BAND;
      const across = start + place * row;
      positions.set(node.data.id, direction === 'LR' ? { x: along, y: across } : { x: across, y: along });
    });
  });
  return positions;
}

function anchored(positions: Map<string, Point>): Map<string, Point> {
  let left = Infinity;
  let top = Infinity;
  for (const at of positions.values()) {
    left = Math.min(left, at.x);
    top = Math.min(top, at.y);
  }
  if (!Number.isFinite(left) || !Number.isFinite(top)) return positions;
  for (const at of positions.values()) {
    at.x -= left;
    at.y -= top;
  }
  return positions;
}
