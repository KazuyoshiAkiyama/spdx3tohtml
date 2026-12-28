import { depthFactor, linkKey, NO_EXPANSION, nodeOfKey, splitDepth, START_NODE_LIMIT, startLimitOf, type CollapsedLink, type DepthInfo, type Expansion, type ExpansionLink } from '../../src/model/depth.ts';
import { groupSize, type GraphElements } from '../../src/model/presentation.ts';

export function withDepth(elements: GraphElements, info: DepthInfo): GraphElements {
  const nodes = elements.nodes.map((node) => {
    const depth = info.depth.get(node.data.id) ?? 1;
    const size = Math.round(groupSize(node.data.type ?? 'external') * depthFactor(depth));
    return { data: { ...node.data, depth, size } };
  });
  return { nodes, edges: elements.edges };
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

export function ancestorsOf(info: DepthInfo, id: string): string[] {
  const chain: string[] = [];
  let at = info.parent.get(id);
  while (at !== undefined && !chain.includes(at)) {
    chain.push(at);
    at = info.parent.get(at);
  }
  return chain;
}
