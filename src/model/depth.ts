import { groupSize, type GraphElements } from './presentation.ts';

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

export function withDepth(elements: GraphElements, info: DepthInfo): GraphElements {
  const nodes = elements.nodes.map((node) => {
    const depth = info.depth.get(node.data.id) ?? 1;
    const size = Math.round(groupSize(node.data.type ?? 'external') * depthFactor(depth));
    return { data: { ...node.data, depth, size } };
  });
  return { nodes, edges: elements.edges };
}

export const START_NODE_LIMIT = 1000;
export const EXPANSION_LIMIT = 100;

interface DepthSplit {
  whole: number;
  fraction: number;
  frontier: number;
}

function splitDepth(value: number): DepthSplit {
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

function linkKey(id: string, link: ExpansionLink): string {
  return `${id}\u0000${link.direction}\u0000${link.type}`;
}

function nodeOfKey(key: string): string {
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

interface DepthReduction {
  elements: GraphElements;
}

export function limitDepth(
  elements: GraphElements,
  info: DepthInfo,
  value: number | null,
  expansion: Expansion = NO_EXPANSION,
): DepthReduction {
  if (value === null) return { elements };
  const { whole: limit, frontier } = splitDepth(value);
  const depthOfNode = (id: string): number => info.depth.get(id) ?? 1;
  const order = elements.nodes.map((node) => node.data.id).sort((left, right) => depthOfNode(left) - depthOfNode(right));
  const drawnAncestor = new Map<string, string>();
  const shownByExpansion = new Set<string>();
  const expanded = new Set<string>();
  const fading = new Set<string>();
  const taken = new Map<string, number>();
  const collapsed = new Map<string, number>();
  const collapsedBy = new Map<string, Map<string, CollapsedLink>>();
  const links = new Map<string, ExpansionLink[]>();
  for (const edge of elements.edges) {
    const { source, target, label } = edge.data;
    const child = info.parent.get(target) === source ? target : info.parent.get(source) === target ? source : null;
    if (child === null) continue;
    const link: ExpansionLink = { type: label, direction: child === target ? 'out' : 'in' };
    const known = links.get(child) ?? [];
    if (!known.some((entry) => entry.type === link.type && entry.direction === link.direction)) known.push(link);
    links.set(child, known);
  }
  for (const id of order) {
    const parent = info.parent.get(id);
    const above = parent === undefined ? undefined : drawnAncestor.get(parent);
    if (depthOfNode(id) <= limit || parent === undefined || above === undefined) {
      drawnAncestor.set(id, id);
      continue;
    }
    const own = links.get(id) ?? [];
    const quota = above !== parent || fading.has(parent) ? undefined : [parent, ...own.map((link) => linkKey(parent, link))]
      .find((key) => (taken.get(key) ?? 0) < (expansion.counts.get(key) ?? 0));
    if (expansion.pinned.has(id) || quota !== undefined) {
      if (quota !== undefined) {
        taken.set(quota, (taken.get(quota) ?? 0) + 1);
        expanded.add(parent);
      }
      drawnAncestor.set(id, id);
      shownByExpansion.add(id);
      continue;
    }
    drawnAncestor.set(id, above);
    if (above === parent) {
      collapsed.set(parent, (collapsed.get(parent) ?? 0) + 1);
      const tally = collapsedBy.get(parent) ?? new Map<string, CollapsedLink>();
      for (const link of own) {
        const key = linkKey('', link);
        tally.set(key, { ...link, count: (tally.get(key)?.count ?? 0) + 1 });
      }
      collapsedBy.set(parent, tally);
    }
    if (depthOfNode(id) <= frontier) {
      fading.add(id);
      drawnAncestor.set(id, id);
    }
  }
  const badges = new Map<string, number>();
  const drawn = new Set<string>();
  for (const node of elements.nodes) {
    const id = node.data.id;
    const at = drawnAncestor.get(id) ?? id;
    if (at === id) drawn.add(id);
    else badges.set(at, (badges.get(at) ?? 0) + 1);
  }
  const nodes = elements.nodes.flatMap((node) => {
    const id = node.data.id;
    if (!drawn.has(id)) return [];
    const badge = badges.get(id);
    if (fading.has(id)) return [{ data: { ...node.data, zone: 'fading' as const, ...(badge === undefined ? {} : { badge }) } }];
    const more = collapsed.get(id);
    if (badge === undefined && more === undefined && !shownByExpansion.has(id) && !expanded.has(id)) return [node];
    return [{
      data: {
        ...node.data,
        ...(badge === undefined ? {} : { badge }),
        ...(more === undefined ? {} : { collapsed: more, collapsedBy: byCount(collapsedBy.get(id)) }),
        ...(expanded.has(id) ? { expanded: true } : {}),
        ...(shownByExpansion.has(id) ? { zone: 'expanded-child' as const } : {}),
      },
    }];
  });
  const edges = elements.edges.filter((edge) => drawn.has(edge.data.source) && drawn.has(edge.data.target));
  return { elements: { nodes, edges } };
}

let lastLimited: { elements: GraphElements; info: DepthInfo; limit: number; counts: Expansion['counts']; expandedPins: string; drawn: ReadonlySet<string> } | undefined;

export function drawnAt(elements: GraphElements, info: DepthInfo, limit: number, expansion: Expansion): (id: string) => boolean {
  const pinned = (id: string): boolean => info.depth.has(id) && expansion.pinned.has(id);
  if (expansion.counts.size === 0) return (id) => (info.depth.get(id) ?? Infinity) <= limit || pinned(id);
  const expandedPins = [...new Set([...expansion.counts.keys()].map(nodeOfKey))].filter(pinned).join('\n');
  if (lastLimited?.elements !== elements || lastLimited.info !== info || lastLimited.limit !== limit || lastLimited.counts !== expansion.counts || lastLimited.expandedPins !== expandedPins) {
    const limited = limitDepth(elements, info, limit, { counts: expansion.counts, pinned: new Set(expandedPins === '' ? [] : expandedPins.split('\n')) });
    lastLimited = { elements, info, limit, counts: expansion.counts, expandedPins, drawn: new Set(limited.elements.nodes.map((node) => node.data.id)) };
  }
  const { drawn } = lastLimited;
  return (id) => drawn.has(id) || pinned(id);
}

function byCount(tally: ReadonlyMap<string, CollapsedLink> | undefined): CollapsedLink[] {
  return [...(tally?.values() ?? [])].sort((left, right) => right.count - left.count || left.type.localeCompare(right.type, 'en') || left.direction.localeCompare(right.direction, 'en'));
}

export function startLimit(info: DepthInfo, most: number = START_NODE_LIMIT): number | null {
  const perLevel = Array.from({ length: info.max + 1 }, () => 0);
  for (const level of info.depth.values()) perLevel[level]! += 1;
  return startLimitOf(perLevel, most);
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

export function ancestorsOf(info: DepthInfo, id: string): string[] {
  const chain: string[] = [];
  let at = info.parent.get(id);
  while (at !== undefined && !chain.includes(at)) {
    chain.push(at);
    at = info.parent.get(at);
  }
  return chain;
}
