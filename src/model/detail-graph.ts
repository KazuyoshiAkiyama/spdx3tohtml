import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from './document.ts';
import { documentIndex, propertyRefs } from './index.ts';
import { edgeRecord, elementKey, FAMILY_COLOR, nodeRecord, nodeSize, type DetailSide, type GraphElements } from './presentation.ts';

interface DetailNode {
  index: number;
  side: DetailSide;
}

interface DetailLink {
  index?: number;
  source: number;
  target: number;
  label: string;
}

export interface DetailGraph {
  center: number;
  nodes: DetailNode[];
  edges: DetailLink[];
  hidden: { in: number; out: number };
}

export const DETAIL_SIDE_LIMIT = 50;

export function detailGraph(doc: SpdxDocument, center: number): DetailGraph {
  const index = documentIndex(doc);
  const graph = index.graph;
  const centerObj = graph[center];
  if (!centerObj) return { center, nodes: [], edges: [], hidden: { in: 0, out: 0 } };

  const sideOf = new Map<number, DetailSide>([[center, 'center']]);
  const edges: DetailLink[] = [];

  const place = (neighbor: number, side: 'in' | 'out'): void => {
    if (neighbor === center) return;
    const current = sideOf.get(neighbor);
    if (current === undefined) sideOf.set(neighbor, side);
    else if (current === 'in' && side === 'out') sideOf.set(neighbor, 'out');
  };

  const addEdge = (edge: DetailLink): void => {
    if (edge.source === edge.target) return;
    edges.push(edge);
  };

  const centerId = elementId(centerObj);
  const touching = new Set<number>(centerId === undefined ? [] : index.relationshipsById.get(centerId) ?? []);
  if (isRelationship(centerObj)) touching.add(center);
  for (const relIndex of [...touching].sort((left, right) => left - right)) {
    const obj = graph[relIndex];
    if (!obj) continue;
    const ends = endpoints(obj);
    const sources = resolveIds(ends.from, index.byId);
    const targets = resolveIds(ends.to, index.byId);
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    if (relIndex === center) {
      for (const source of sources) place(source, 'in');
      for (const target of targets) place(target, 'out');
      for (const source of sources) addEdge({ index: relIndex, source, target: center, label });
      for (const target of targets) addEdge({ index: relIndex, source: center, target, label });
      continue;
    }
    if (sources.includes(center)) {
      for (const target of targets) {
        place(target, 'out');
        addEdge({ index: relIndex, source: center, target, label });
      }
    }
    if (targets.includes(center)) {
      for (const source of sources) {
        place(source, 'in');
        addEdge({ index: relIndex, source, target: center, label });
      }
    }
  }

  for (const ref of propertyRefs(centerObj)) {
    for (const neighbor of index.byId.get(ref.id) ?? []) {
      place(neighbor, 'out');
      addEdge({ source: center, target: neighbor, label: ref.key });
    }
  }

  if (centerId !== undefined) {
    for (const referrer of index.referrersById.get(centerId) ?? []) {
      const obj = graph[referrer.index];
      if (referrer.index === center || !obj || isRelationship(obj)) continue;
      place(referrer.index, 'in');
      addEdge({ source: referrer.index, target: center, label: referrer.key });
    }
  }

  const infoIndexes = edges
    .filter((edge) => edge.source === center && edge.label === 'creationInfo')
    .map((edge) => edge.target);
  for (const infoIndex of infoIndexes) {
    const info = graph[infoIndex];
    if (!info) continue;
    for (const key of ['createdBy', 'createdUsing']) {
      for (const id of refIds(info[key])) {
        for (const agent of index.byId.get(id) ?? []) {
          place(agent, 'out');
          addEdge({ source: infoIndex, target: agent, label: key });
        }
      }
    }
  }

  const kept = new Set<number>([center]);
  const hidden = { in: 0, out: 0 };
  const placed = [...sideOf.entries()].sort((left, right) => left[0] - right[0]);
  for (const side of ['in', 'out'] as const) {
    const members = placed.filter(([, where]) => where === side).map(([position]) => position);
    for (const position of members.slice(0, DETAIL_SIDE_LIMIT)) kept.add(position);
    hidden[side] = Math.max(0, members.length - DETAIL_SIDE_LIMIT);
  }

  const between = new Set<number>();
  for (const position of kept) {
    if (position === center) continue;
    const obj = graph[position];
    const id = obj ? elementId(obj) : undefined;
    if (id === undefined) continue;
    for (const relIndex of index.relationshipsById.get(id) ?? []) {
      if (relIndex !== center && !touching.has(relIndex)) between.add(relIndex);
    }
  }
  for (const relIndex of between) {
    const obj = graph[relIndex];
    if (!obj) continue;
    const ends = endpoints(obj);
    const sources = resolveIds(ends.from, index.byId);
    const targets = resolveIds(ends.to, index.byId);
    const label = typeof obj['relationshipType'] === 'string' ? obj['relationshipType'] : '';
    for (const source of sources) {
      if (!kept.has(source)) continue;
      for (const target of targets) {
        if (!kept.has(target)) continue;
        addEdge({ index: relIndex, source, target, label });
      }
    }
  }

  const nodes = placed
    .filter(([position]) => kept.has(position))
    .map(([position, side]) => ({ index: position, side }));
  const shown = edges.filter((edge) => kept.has(edge.source) && kept.has(edge.target));
  shown.sort((left, right) => left.source - right.source
    || left.target - right.target
    || left.label.localeCompare(right.label)
    || (left.index ?? -1) - (right.index ?? -1));
  return { center, nodes, edges: dedupeEdges(shown), hidden };
}

export function detailElements(doc: SpdxDocument, center: number): GraphElements {
  const detail = detailGraph(doc, center);
  const graph = documentIndex(doc).graph;
  const degree = new Map<string, number>();
  for (const node of detail.nodes) degree.set(`n${node.index}`, 0);
  const edges = detail.edges.flatMap((edge) => {
    const source = `n${edge.source}`;
    const target = `n${edge.target}`;
    if (!degree.has(source) || !degree.has(target)) return [];
    degree.set(source, (degree.get(source) ?? 0) + 1);
    degree.set(target, (degree.get(target) ?? 0) + 1);
    const id = edge.index === undefined ? `p-${edge.label}-${source}-${target}` : `e${edge.index}-${source}-${target}`;
    return [{ data: edgeRecord(id, source, target, edge.label, edge.index) }];
  });
  const nodes: GraphElements['nodes'] = detail.nodes.flatMap((node) => {
    const obj = graph[node.index];
    if (!obj) return [];
    return [{ data: nodeRecord(obj, node.index, degree.get(`n${node.index}`) ?? 0, node.side) }];
  });
  for (const side of ['in', 'out'] as const) {
    const count = detail.hidden[side];
    if (count === 0) continue;
    nodes.push({
      data: {
        id: `more-${side}`,
        key: `${elementKey(graph[center], center)}\0more-${side}`,
        label: `+${count}`,
        color: FAMILY_COLOR.other,
        shape: 'round-rectangle',
        size: nodeSize('external', 10),
        index: -1,
        degree: 0,
        order: 2_000_000,
        side,
      },
    });
  }
  return { nodes, edges };
}

function resolveIds(ids: readonly string[], byId: ReadonlyMap<string, readonly number[]>): number[] {
  const found = new Set<number>();
  for (const id of ids) {
    for (const position of byId.get(id) ?? []) found.add(position);
  }
  return [...found];
}

function dedupeEdges(edges: DetailLink[]): DetailLink[] {
  const seen = new Set<string>();
  const result: DetailLink[] = [];
  for (const edge of edges) {
    const key = `${edge.index ?? ''}|${edge.source}|${edge.target}|${edge.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(edge);
  }
  return result;
}
