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
// document opens.
export const SCENE_BUDGET = 1000;
// The number of collapsed children that one expansion reveals.
export const EXPANSION_CAP = 100;

// How a depth value splits: the depths up to `whole` are clear, and the
// depth after it fades in by `fraction`. `frontier` is the deepest depth
// that is drawn at all.
export interface DepthSplit {
  whole: number;
  fraction: number;
  frontier: number;
}

export function splitDepth(value: number): DepthSplit {
  const whole = Math.floor(value);
  const fraction = value - whole;
  return { whole, fraction, frontier: fraction > 0 ? whole + 1 : whole };
}

// The exponent of the fade of the next depth. The opacity is the fraction
// raised to it, not the fraction itself. Perceived brightness grows as a
// power of intensity with an exponent near 0.33 to 0.5 (Stevens' power
// law), so a linear ramp of alpha looks as if most of the change came at
// the start of the travel. The gamma exponent 2.2 undoes that, and the
// perceived change is about even along the control.
export const GHOST_FADE_GAMMA = 2.2;

// A value that a pointer position or a sum of wheel notches leaves within
// rounding error of a whole depth is that whole depth, so that no depth is
// drawn at an opacity that cannot be seen.
export function wholeIfNear(value: number): number {
  const near = Math.round(value);
  return Math.abs(value - near) < 1e-6 ? near : value;
}

// The opacity of a depth at a depth value. A depth up to the whole part of
// the value is clear, the next depth fades in with the fraction, and a
// deeper one is not drawn. Null is no limit: every depth is clear.
export function levelOpacity(level: number, value: number | null): number {
  if (value === null) return 1;
  const { whole, fraction } = splitDepth(value);
  if (level <= whole) return 1;
  return level === whole + 1 ? fraction ** GHOST_FADE_GAMMA : 0;
}

// Two depth values draw the same scene if they have the same frontier and
// the same clear depths. Between them only the opacity of the frontier
// differs, so no new layout is needed.
export function sameDepthScene(left: number | null, right: number | null): boolean {
  if (left === null || right === null) return left === right;
  const from = splitDepth(left);
  const to = splitDepth(right);
  return from.whole === to.whole && from.frontier === to.frontier;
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
  // Nodes drawn faded at the frontier.
  ghosts: number;
}

// Reduces a graph to a depth value. A node at a depth up to the whole part
// of the value is clear. So is a pinned node, and so are the first children
// of an expanded node. While the value has a fraction, any other node of
// the next depth is a ghost: it is drawn, and the renderer fades it with
// the fraction. At a whole value there is no ghost. A deeper node is hidden and
// counted in the badge of its nearest drawn ancestor, which is a ghost
// while there are ghosts.
export function limitDepth(
  elements: GraphElements,
  info: DepthInfo,
  value: number | null,
  expansion: Expansion = NO_EXPANSION,
): DepthReduction {
  if (value === null) return { elements, badges: new Map(), hidden: 0, ghosts: 0 };
  const { whole: limit, frontier } = splitDepth(value);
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
    const quota = above !== parent || ghosts.has(parent) ? undefined : [parent, ...own.map((link) => linkKey(parent, link))]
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
    if (depthOfNode(id) <= frontier) {
      ghosts.add(id);
      carrier.set(id, id);
    }
  }
  const badges = new Map<string, number>();
  const drawn = new Set<string>();
  for (const node of elements.nodes) {
    const id = node.data.id;
    const at = carrier.get(id) ?? id;
    if (at === id) drawn.add(id);
    else badges.set(at, (badges.get(at) ?? 0) + 1);
  }
  const nodes = elements.nodes.flatMap((node) => {
    const id = node.data.id;
    if (!drawn.has(id)) return [];
    const badge = badges.get(id);
    if (ghosts.has(id)) return [{ data: { ...node.data, zone: 'ghost' as const, ...(badge === undefined ? {} : { badge }) } }];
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
