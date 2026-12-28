import { listedTypes, primaryType, typeFamily } from '../../src/model/classify.ts';
import { elementId, endpoints, isRelationship, refIds, type SpdxDocument } from '../../src/model/document.ts';
import { documentIndex, type DocumentIndex } from '../../src/model/index.ts';
import { str, type JsonObject } from '../../src/model/json.ts';
import { propertyRefs } from '../../src/model/links.ts';
import { edgeRecord, FAMILY_COLOR, individualLabel, nodeShape, nodeSize, type EdgeKind, type GraphElements, type GraphNodeData, type GraphStyle, type NeighborSide } from '../../src/model/presentation.ts';
import { objectMatches, type Filter } from '../../src/model/query.ts';
import { nodeLabel } from '../../src/model/tabs.ts';
import { visibleGraph } from './query.ts';

interface GraphBuild {
  graphStyle: GraphStyle;
}

export function graphElements(doc: SpdxDocument, filter: Filter, build: GraphBuild): GraphElements {
  if (build.graphStyle === 'full') return fullElements(doc, filter);
  return simplifiedElements(doc, filter);
}

export function simplifiedElements(doc: SpdxDocument, filter: Filter, onlyNodesOf?: ReadonlySet<number>): GraphElements {
  const index = documentIndex(doc);
  const graph = index.graph;
  const view = visibleGraph(doc, filter);
  const touches = ({ source, target }: { source: number; target: number }): boolean => onlyNodesOf === undefined || onlyNodesOf.has(source) || onlyNodesOf.has(target);
  const relationshipEdges = view.edges.filter(touches).flatMap((edge) => {
    const obj = graph[edge.index];
    if (!obj) return [];
    const label = str(obj, 'relationshipType');
    return [{ data: edgeRecord(`e${edge.index}-${edge.source}-${edge.target}`, `n${edge.source}`, `n${edge.target}`, label, edge.index) }];
  });
  const linkEdges = view.links.filter(touches).map((link) => {
    const source = `n${link.source}`;
    const target = `n${link.target}`;
    return { data: edgeRecord(`p-${link.key}-${source}-${target}`, source, target, link.key, undefined, 'property') };
  });
  const attached = withCreationInfo(index, view.nodes, [...relationshipEdges, ...linkEdges]);
  const individuals = individualElements(index, new Set(attached.indexes));
  const edges = [...attached.edges, ...individuals.edges];
  const drawn = onlyNodesOf === undefined ? attached.indexes : attached.indexes.filter((position) => onlyNodesOf.has(position));
  const degree = degreeByNode(drawn, edges);
  const nodes = drawn.flatMap((position) => {
    const obj = graph[position];
    if (!obj) return [];
    const id = `n${position}`;
    return [{ data: nodeRecord(obj, position, degree.get(id) ?? 0) }];
  });
  return { nodes: [...nodes, ...individuals.nodes], edges };
}

function individualElements(index: DocumentIndex, drawn: ReadonlySet<number>): GraphElements {
  const nodes: GraphElements['nodes'] = [];
  const edges: GraphElements['edges'] = [];
  const seen = new Set<string>();
  const attach = (relIndex: number, anchor: number, id: string, label: string, relationshipType: string, outward: boolean): void => {
    const nodeId = `i${relIndex}-${anchor}-${outward ? 't' : 'f'}-${label}`;
    if (seen.has(nodeId)) return;
    seen.add(nodeId);
    nodes.push({
      data: {
        id: nodeId,
        key: [elementKey(index.graph[anchor], anchor), elementKey(index.graph[relIndex], relIndex), outward ? 'to' : 'from', id].join('\0'),
        label,
        color: FAMILY_COLOR.other,
        shape: 'ellipse',
        size: nodeSize('external', 1),
        index: -1,
        external: id,
        degree: 1,
        order: 1_000_000 + nodes.length,
      },
    });
    const anchorId = `n${anchor}`;
    const source = outward ? anchorId : nodeId;
    const target = outward ? nodeId : anchorId;
    edges.push({ data: edgeRecord(`e${relIndex}-${source}-${target}`, source, target, relationshipType, relIndex) });
  };
  for (const relIndex of index.relationships) {
    const obj = index.graph[relIndex];
    if (!obj) continue;
    const ends = endpoints(obj);
    const special = [...ends.from, ...ends.to].some((id) => individualLabel(id) !== undefined);
    if (!special) continue;
    const relationshipType = str(obj, 'relationshipType');
    const sources = drawnElements(index, ends.from, drawn);
    const targets = drawnElements(index, ends.to, drawn);
    for (const id of ends.to) {
      const label = individualLabel(id);
      if (label === undefined || index.byId.has(id)) continue;
      for (const source of sources) attach(relIndex, source, id, label, relationshipType, true);
    }
    for (const id of ends.from) {
      const label = individualLabel(id);
      if (label === undefined || index.byId.has(id)) continue;
      for (const target of targets) attach(relIndex, target, id, label, relationshipType, false);
    }
  }
  return { nodes, edges };
}

function drawnElements(index: DocumentIndex, ids: readonly string[], drawn: ReadonlySet<number>): number[] {
  const found = new Set<number>();
  for (const id of ids) {
    for (const position of index.byId.get(id) ?? []) {
      if (drawn.has(position)) found.add(position);
    }
  }
  return [...found];
}

function withCreationInfo(
  index: DocumentIndex,
  indexes: number[],
  edges: GraphElements['edges'],
): { indexes: number[]; edges: GraphElements['edges'] } {
  const graph = index.graph;
  const nodeIndexes = [...indexes];
  const seenNodes = new Set(nodeIndexes);
  const nextEdges = [...edges];
  const seenEdges = new Set(nextEdges.map((edge) => `${edge.data.source}\0${edge.data.target}\0${edge.data.label}`));

  for (let cursor = 0; cursor < nodeIndexes.length; cursor += 1) {
    const position = nodeIndexes[cursor];
    if (position === undefined) continue;
    const obj = graph[position];
    if (!obj || !isSpdxDocument(obj)) continue;
    for (const id of refIds(obj['creationInfo'])) {
      for (const target of index.byId.get(id) ?? []) {
        const info = graph[target];
        if (target === position || !info || isRelationship(info)) continue;
        if (!seenNodes.has(target)) {
          seenNodes.add(target);
          nodeIndexes.push(target);
        }
        const sourceId = `n${position}`;
        const targetId = `n${target}`;
        const key = `${sourceId}\0${targetId}\0creationInfo`;
        if (seenEdges.has(key)) continue;
        seenEdges.add(key);
        nextEdges.push({
          data: edgeRecord(`p-creationInfo-${sourceId}-${targetId}`, sourceId, targetId, 'creationInfo'),
        });
      }
    }
  }
  return { indexes: nodeIndexes, edges: nextEdges };
}

export function elementKey(obj: JsonObject | undefined, index: number): string {
  return (obj && elementId(obj)) ?? `n${index}`;
}

function nodeOrder(obj: JsonObject, index: number): number {
  return isSpdxDocument(obj) ? 0 : index + 1;
}

function isSpdxDocument(obj: JsonObject): boolean {
  return listedTypes(obj).includes('SpdxDocument');
}

export function nodeRecord(obj: JsonObject, index: number, degree: number, side?: NeighborSide): GraphNodeData {
  const type = primaryType(obj);
  const data: GraphNodeData = {
    id: `n${index}`,
    key: elementKey(obj, index),
    label: nodeLabel(obj),
    color: FAMILY_COLOR[typeFamily(type)],
    shape: nodeShape(type),
    size: nodeSize(type, degree),
    index,
    degree,
    order: nodeOrder(obj, index),
    type,
  };
  if (side !== undefined) data.side = side;
  return data;
}

function fullElements(doc: SpdxDocument, filter: Filter): GraphElements {
  const { graph, byId: ids } = documentIndex(doc);
  const matched = new Set<number>();
  graph.forEach((obj, index) => {
    if (objectMatches(obj, filter)) matched.add(index);
  });
  const nodeSet = new Set<number>(matched);
  const externals: string[] = [];
  const externalOf = new Map<string, string>();
  const takeExternal = (id: string): string => {
    const existing = externalOf.get(id);
    if (existing) return existing;
    const nodeId = `x${externals.length}`;
    externals.push(id);
    externalOf.set(id, nodeId);
    return nodeId;
  };
  const resolveAll = (id: string): string[] => {
    const found = ids.get(id);
    if (found && found.length > 0) {
      for (const index of found) nodeSet.add(index);
      return found.map((index) => `n${index}`);
    }
    return [takeExternal(id)];
  };

  interface DraftEdge {
    id: string;
    source: string;
    target: string;
    label: string;
    index?: number;
    kind?: EdgeKind;
  }
  const drafts: DraftEdge[] = [];
  const seen = new Set<string>();
  const pushEdge = (edge: DraftEdge): void => {
    const key = `${edge.source}\0${edge.target}\0${edge.label}\0${edge.index ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    drafts.push(edge);
  };

  graph.forEach((obj, index) => {
    if (!isRelationship(obj)) return;
    const ends = endpoints(obj);
    const touches = [...ends.from, ...ends.to].some((id) => (ids.get(id) ?? []).some((item) => matched.has(item)));
    if (!matched.has(index) && !touches) return;
    nodeSet.add(index);
    const label = str(obj, 'relationshipType');
    const relId = `n${index}`;
    for (const id of ends.from) {
      for (const source of resolveAll(id)) {
        if (source === relId) continue;
        pushEdge({ id: `e${index}-f-${source}`, source, target: relId, label, index });
      }
    }
    for (const id of ends.to) {
      for (const target of resolveAll(id)) {
        if (target === relId) continue;
        pushEdge({ id: `e${index}-t-${target}`, source: relId, target, label, index });
      }
    }
  });

  for (const index of [...nodeSet]) {
    const obj = graph[index];
    if (!obj) continue;
    for (const ref of propertyRefs(obj)) {
      for (const target of resolveAll(ref.id)) {
        const source = `n${index}`;
        if (source === target) continue;
        const draft: DraftEdge = { id: `p-${ref.key}-${source}-${target}`, source, target, label: ref.key };
        if (ref.key !== 'creationInfo') draft.kind = 'property';
        pushEdge(draft);
      }
    }
  }

  const degree = new Map<string, number>();
  for (const index of nodeSet) degree.set(`n${index}`, 0);
  for (const id of externalOf.values()) degree.set(id, 0);
  for (const edge of drafts) {
    addDegree(degree, edge.source);
    addDegree(degree, edge.target);
  }

  const nodes: GraphElements['nodes'] = [];
  for (const index of [...nodeSet].sort((left, right) => left - right)) {
    const obj = graph[index];
    if (!obj) continue;
    nodes.push({ data: nodeRecord(obj, index, degree.get(`n${index}`) ?? 0) });
  }
  externals.forEach((id, position) => {
    const nodeId = `x${position}`;
    const connected = degree.get(nodeId) ?? 0;
    nodes.push({
      data: {
        id: nodeId,
        key: id,
        label: individualLabel(id) ?? id,
        color: FAMILY_COLOR.other,
        shape: 'ellipse',
        size: nodeSize('external', connected),
        index: -1,
        external: id,
        degree: connected,
        order: 1_000_000 + position,
      },
    });
  });
  const edges = drafts.map((edge) => ({
    data: edgeRecord(edge.id, edge.source, edge.target, edge.label, edge.index, edge.kind),
  }));
  return { nodes, edges };
}

function degreeByNode(indexes: number[], edges: GraphElements['edges']): Map<string, number> {
  const degree = new Map<string, number>(indexes.map((index) => [`n${index}`, 0]));
  for (const edge of edges) {
    addDegree(degree, edge.data.source);
    addDegree(degree, edge.data.target);
  }
  return degree;
}

function addDegree(degree: Map<string, number>, id: string): void {
  const current = degree.get(id);
  if (current === undefined) return;
  degree.set(id, current + 1);
}
