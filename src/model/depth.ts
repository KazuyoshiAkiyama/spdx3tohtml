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
