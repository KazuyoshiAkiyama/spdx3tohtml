import { tierSize, type GraphElements } from './presentation.ts';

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
  const spread = (links: ReadonlyMap<string, string[]>, start: number): void => {
    for (let level = start; level < levels.length; level += 1) {
      for (const id of levels[level] ?? []) {
        for (const next of links.get(id) ?? []) {
          if (!depth.has(next)) reach(next, level + 1, id);
        }
      }
    }
  };

  const documents = elements.nodes.filter((node) => node.data.order === 0);
  const roots = documents.length > 0 ? documents : elements.nodes.filter((node) => !hasIncoming.has(node.data.id));
  for (const root of roots) reach(root.data.id, 0);
  spread(out, 0);
  spread(both, 0);
  for (const node of elements.nodes) {
    if (depth.has(node.data.id)) continue;
    reach(node.data.id, 1);
    spread(both, 1);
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
    const size = Math.round(tierSize(node.data.type ?? 'external') * depthFactor(depth));
    return { data: { ...node.data, depth, size } };
  });
  return { nodes, edges: elements.edges };
}

// The scene budget: the number of nodes the human view draws when a large
// document opens. Ghosts in the fog band count against it.
export const SCENE_BUDGET = 1000;
// The number of depths past the depth value that the fog band covers.
export const FOG_BAND = 2;
// The number of collapsed children that one expansion reveals.
export const EXPANSION_CAP = 100;

export interface Fog {
  value: number;
  band: number;
}

// The fog-band model. A node at or above the depth value is clear. Past it
// a node fades with its distance, and beyond the band it is not drawn.
export function fogOpacity(distance: number, band: number): number {
  if (distance <= 0) return 1;
  const reach = band + 1;
  if (distance >= reach) return 0;
  return (1 - distance / reach) ** 1.5;
}

// The band is as wide as the scene budget allows: two depths, or one, or
// none when even one more depth would put too many nodes in the scene.
export function fogBand(info: DepthInfo, value: number | null, budget: number = SCENE_BUDGET): number {
  if (value === null) return 0;
  const perLevel: number[] = [];
  for (const level of info.depth.values()) perLevel[level] = (perLevel[level] ?? 0) + 1;
  const within = (edge: number): number => perLevel.reduce((sum, count, level) => (level <= edge ? sum + count : sum), 0);
  for (let band = FOG_BAND; band > 0; band -= 1) {
    if (within(Math.ceil(value) + band) <= budget) return band;
  }
  return 0;
}

// One way a collapsed child hangs on its parent: a relationship type and its
// direction as seen from the parent.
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

export interface Expansion {
  // How many collapsed children of a node are revealed. A key is a node id,
  // for children over any relationship, or a linkKey, for the children over
  // one relationship type and direction.
  counts: ReadonlyMap<string, number>;
  // Nodes that stay clear below the depth value, such as a search hit.
  pinned: ReadonlySet<string>;
}

export const NO_EXPANSION: Expansion = { counts: new Map(), pinned: new Set() };

// Reveals up to EXPANSION_CAP more collapsed children of a node: over any
// relationship, or with `link`, only over that relationship type and direction.
export function expandMore(expansion: Expansion, id: string, link?: ExpansionLink): Expansion {
  const counts = new Map(expansion.counts);
  const key = link ? linkKey(id, link) : id;
  counts.set(key, (counts.get(key) ?? 0) + EXPANSION_CAP);
  return { counts, pinned: expansion.pinned };
}

export interface DepthReduction {
  elements: GraphElements;
  badges: ReadonlyMap<string, number>;
  // Nodes that are not drawn at all.
  hidden: number;
  // Nodes drawn faded in the fog band.
  ghosts: number;
}

// Reduces a graph to a depth value. A node at a depth up to the value is
// clear. So is a pinned node, and so are the first children of an expanded
// node. Any other node within `band` depths past the value is a ghost: it
// is drawn, and the renderer fades it. A node beyond the band is hidden and
// counted in the badge of its nearest clear ancestor. A fractional value,
// which the depth control passes while it moves, draws the nodes of the
// next whole depth so that they can fade in.
export function limitDepth(
  elements: GraphElements,
  info: DepthInfo,
  value: number | null,
  expansion: Expansion = NO_EXPANSION,
  band = 0,
): DepthReduction {
  if (value === null) return { elements, badges: new Map(), hidden: 0, ghosts: 0 };
  const limit = Math.ceil(value);
  const depthOfNode = (id: string): number => info.depth.get(id) ?? 1;
  const order = elements.nodes.map((node) => node.data.id).sort((left, right) => depthOfNode(left) - depthOfNode(right));
  const carrier = new Map<string, string>();
  const revealed = new Set<string>();
  const ghosts = new Set<string>();
  const taken = new Map<string, number>();
  const collapsed = new Map<string, number>();
  const collapsedBy = new Map<string, Map<string, CollapsedLink>>();
  // The relationships that join each node to its parent.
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
    const above = parent === undefined ? undefined : carrier.get(parent);
    if (depthOfNode(id) <= limit || parent === undefined || above === undefined) {
      carrier.set(id, id);
      continue;
    }
    const own = links.get(id) ?? [];
    const quota = above !== parent ? undefined : [parent, ...own.map((link) => linkKey(parent, link))]
      .find((key) => (taken.get(key) ?? 0) < (expansion.counts.get(key) ?? 0));
    if (expansion.pinned.has(id) || quota !== undefined) {
      if (quota !== undefined) taken.set(quota, (taken.get(quota) ?? 0) + 1);
      carrier.set(id, id);
      revealed.add(id);
      continue;
    }
    carrier.set(id, above);
    if (above === parent) {
      collapsed.set(parent, (collapsed.get(parent) ?? 0) + 1);
      const tally = collapsedBy.get(parent) ?? new Map<string, CollapsedLink>();
      for (const link of own) {
        const key = linkKey('', link);
        tally.set(key, { ...link, count: (tally.get(key)?.count ?? 0) + 1 });
      }
      collapsedBy.set(parent, tally);
    }
    if (depthOfNode(id) <= limit + band) ghosts.add(id);
  }
  const badges = new Map<string, number>();
  const drawn = new Set<string>();
  for (const node of elements.nodes) {
    const id = node.data.id;
    const at = carrier.get(id) ?? id;
    if (at === id || ghosts.has(id)) drawn.add(id);
    else badges.set(at, (badges.get(at) ?? 0) + 1);
  }
  const nodes = elements.nodes.flatMap((node) => {
    const id = node.data.id;
    if (!drawn.has(id)) return [];
    if (ghosts.has(id)) return [{ data: { ...node.data, zone: 'ghost' as const } }];
    const badge = badges.get(id);
    const more = collapsed.get(id);
    if (badge === undefined && more === undefined && !revealed.has(id)) return [node];
    return [{
      data: {
        ...node.data,
        ...(badge === undefined ? {} : { badge }),
        ...(more === undefined ? {} : { collapsed: more, collapsedBy: byCount(collapsedBy.get(id)) }),
        ...(revealed.has(id) ? { zone: 'revealed' as const } : {}),
      },
    }];
  });
  const edges = elements.edges.filter((edge) => drawn.has(edge.data.source) && drawn.has(edge.data.target));
  return { elements: { nodes, edges }, badges, hidden: elements.nodes.length - nodes.length, ghosts: ghosts.size };
}

function byCount(tally: ReadonlyMap<string, CollapsedLink> | undefined): CollapsedLink[] {
  return [...(tally?.values() ?? [])].sort((left, right) => right.count - left.count || left.type.localeCompare(right.type, 'en') || left.direction.localeCompare(right.direction, 'en'));
}

// The deepest depth value whose clear nodes fit the scene budget, or null
// when the whole document fits.
export function startLimit(info: DepthInfo, cap: number = SCENE_BUDGET): number | null {
  if (info.depth.size <= cap) return null;
  const perLevel: number[] = [];
  for (const level of info.depth.values()) perLevel[level] = (perLevel[level] ?? 0) + 1;
  let total = 0;
  let limit = 0;
  for (let level = 0; level <= info.max; level += 1) {
    total += perLevel[level] ?? 0;
    if (total > cap) break;
    limit = level;
  }
  return Math.max(1, limit);
}

// The scene without its ghosts: the nodes that count as shown, and the
// edges between them.
export function withoutGhosts(elements: GraphElements): GraphElements {
  if (!elements.nodes.some((node) => node.data.zone === 'ghost')) return elements;
  const nodes = elements.nodes.filter((node) => node.data.zone !== 'ghost');
  const kept = new Set(nodes.map((node) => node.data.id));
  return { nodes, edges: elements.edges.filter((edge) => kept.has(edge.data.source) && kept.has(edge.data.target)) };
}

// The whole depth a continuous value settles on: the nearest one, and null
// for the deepest, which shows everything.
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
