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

export const START_NODE_CAP = 300;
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

export interface DepthReduction {
  elements: GraphElements;
  badges: ReadonlyMap<string, number>;
  hidden: number;
}

export function limitDepth(elements: GraphElements, info: DepthInfo, limit: number | null, expanded: ReadonlySet<string> = new Set()): DepthReduction {
  if (limit === null) return { elements, badges: new Map(), hidden: 0 };
  const depthOfNode = (id: string): number => info.depth.get(id) ?? 1;
  const order = elements.nodes.map((node) => node.data.id).sort((left, right) => depthOfNode(left) - depthOfNode(right));
  const carrier = new Map<string, string>();
  for (const id of order) {
    const parent = info.parent.get(id);
    const above = parent === undefined ? undefined : carrier.get(parent);
    if (depthOfNode(id) <= limit || parent === undefined || above === undefined) carrier.set(id, id);
    else carrier.set(id, above === parent && expanded.has(parent) ? id : above);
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
    if (!drawn.has(node.data.id)) return [];
    const badge = badges.get(node.data.id);
    return [badge === undefined ? node : { data: { ...node.data, badge } }];
  });
  const edges = elements.edges.filter((edge) => drawn.has(edge.data.source) && drawn.has(edge.data.target));
  return { elements: { nodes, edges }, badges, hidden: elements.nodes.length - nodes.length };
}

export function startLimit(info: DepthInfo, cap: number = START_NODE_CAP): number | null {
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
