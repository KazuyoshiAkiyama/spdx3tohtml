import type { GraphElements } from './presentation.ts';

export interface DepthInfo {
  depth: ReadonlyMap<string, number>;
  parent: ReadonlyMap<string, string>;
  max: number;
}

export function depthOf(elements: GraphElements): DepthInfo {
  const out = new Map<string, string[]>();
  const both = new Map<string, string[]>();
  const hasIncoming = new Set<string>();
  for (const node of elements.nodes) {
    out.set(node.data.id, []);
    both.set(node.data.id, []);
  }
  for (const edge of elements.edges) {
    const { source, target } = edge.data;
    if (source === target || !out.has(source) || !out.has(target)) continue;
    out.get(source)?.push(target);
    both.get(source)?.push(target);
    both.get(target)?.push(source);
    hasIncoming.add(target);
  }

  const depth = new Map<string, number>();
  const parent = new Map<string, string>();
  const levels: string[][] = [];
  const reach = (id: string, level: number, from?: string): void => {
    depth.set(id, level);
    if (from !== undefined) parent.set(id, from);
    (levels[level] ??= []).push(id);
  };
  const spread = (links: ReadonlyMap<string, string[]>, done: number[]): void => {
    for (let level = 0; level < levels.length; level += 1) {
      const ids = levels[level] ?? [];
      for (let at = done[level] ?? 0; at < ids.length; at += 1) {
        const id = ids[at] ?? '';
        for (const next of links.get(id) ?? []) {
          if (!depth.has(next)) reach(next, level + 1, id);
        }
      }
      done[level] = ids.length;
    }
  };

  const documents = elements.nodes.filter((node) => node.data.order === 0);
  const roots = documents.length > 0 ? documents : elements.nodes.filter((node) => !hasIncoming.has(node.data.id));
  for (const root of roots) reach(root.data.id, 0);
  spread(out, []);
  const spreadBoth: number[] = [];
  spread(both, spreadBoth);
  for (const node of elements.nodes) {
    if (depth.has(node.data.id)) continue;
    reach(node.data.id, 1);
    spread(both, spreadBoth);
  }

  let max = 0;
  for (const level of depth.values()) max = Math.max(max, level);
  return { depth, parent, max };
}

export const LABEL_DEPTH = 2;

const DEPTH_FACTORS = [1, 1, 0.85, 0.72, 0.62, 0.55] as const;

export function depthFactor(depth: number): number {
  const level = Math.max(0, Math.min(DEPTH_FACTORS.length - 1, Math.trunc(depth)));
  return DEPTH_FACTORS[level] ?? 1;
}

export const START_NODE_LIMIT = 1000;
export const EXPANSION_LIMIT = 100;

interface DepthSplit {
  whole: number;
  fraction: number;
  frontier: number;
}

export function splitDepth(value: number): DepthSplit {
  const whole = Math.floor(value);
  const fraction = value - whole;
  return { whole, fraction, frontier: fraction > 0 ? whole + 1 : whole };
}

const FADE_GAMMA = 2.2;

export function wholeIfNear(value: number): number {
  const near = Math.round(value);
  return Math.abs(value - near) < 1e-6 ? near : value;
}

export function levelOpacity(level: number, value: number | null): number {
  if (value === null) return 1;
  const { whole, fraction } = splitDepth(value);
  if (level <= whole) return 1;
  return level === whole + 1 ? fraction ** FADE_GAMMA : 0;
}

export function sameDrawnDepth(left: number | null, right: number | null): boolean {
  if (left === null || right === null) return left === right;
  const from = splitDepth(left);
  const to = splitDepth(right);
  return from.whole === to.whole && from.frontier === to.frontier;
}

export interface ExpansionLink {
  type: string;
  direction: 'out' | 'in';
}

export interface CollapsedLink extends ExpansionLink {
  count: number;
}

export function linkKey(id: string, link: ExpansionLink): string {
  return `${id}\u0000${link.direction}\u0000${link.type}`;
}

export function nodeOfKey(key: string): string {
  return key.split('\u0000', 1)[0] ?? key;
}

export interface Expansion {
  counts: ReadonlyMap<string, number>;
  pinned: ReadonlySet<string>;
}

export const NO_EXPANSION: Expansion = { counts: new Map(), pinned: new Set() };

export function expandMore(expansion: Expansion, id: string, link?: ExpansionLink): Expansion {
  const counts = new Map(expansion.counts);
  const key = link ? linkKey(id, link) : id;
  counts.set(key, (counts.get(key) ?? 0) + EXPANSION_LIMIT);
  return { counts, pinned: expansion.pinned };
}

export function collapseAt(expansion: Expansion, id: string): Expansion {
  return { counts: new Map([...expansion.counts].filter(([key]) => nodeOfKey(key) !== id)), pinned: expansion.pinned };
}

// `perLevel` are the numbers of nodes by depth.
export function startLimitOf(perLevel: readonly number[], most: number = START_NODE_LIMIT): number | null {
  if (perLevel.reduce((sum, count) => sum + count, 0) <= most) return null;
  let total = 0;
  let limit = 0;
  for (const [level, count] of perLevel.entries()) {
    total += count;
    if (total > most) break;
    limit = level;
  }
  return Math.max(1, limit);
}

export function withoutFadingNodes(elements: GraphElements): GraphElements {
  if (!elements.nodes.some((node) => node.data.zone === 'fading')) return elements;
  const nodes = elements.nodes.filter((node) => node.data.zone !== 'fading');
  const kept = new Set(nodes.map((node) => node.data.id));
  return { nodes, edges: elements.edges.filter((edge) => kept.has(edge.data.source) && kept.has(edge.data.target)) };
}

export function snapDepth(value: number, max: number): number | null {
  const top = Math.max(1, max);
  const next = Math.max(1, Math.min(top, Math.round(value)));
  return next >= top ? null : next;
}

export function stepLimit(limit: number | null, delta: number, max: number): number | null {
  const top = Math.max(1, max);
  const next = Math.max(1, Math.min(top, (limit ?? top) + delta));
  return next >= top ? null : next;
}
