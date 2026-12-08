import cytoscape from 'cytoscape';
import dagre from 'cytoscape-dagre';
import type { DetailSide, GraphElements } from '../model/presentation.ts';
import { GRAPH_STYLE } from './graph-style.ts';

cytoscape.use(dagre);

const VIEWPORT_PADDING = 28;
export const HIERARCHY_RANK_DIR = 'LR';

export type GraphSelectOrigin = 'node' | 'edge' | 'canvas';

export interface GraphBinding {
  update(elements: GraphElements, layout: string): void;
  select(index: number | null): void;
  destroy(): void;
}

export function attachCytoscape(
  container: HTMLElement,
  elements: GraphElements,
  layout: string,
  onSelect: (index: number | null, origin: GraphSelectOrigin) => void,
): GraphBinding {
  const cy = cytoscape({
    container,
    elements: [...elements.nodes, ...elements.edges],
    layout: { name: 'preset' },
    wheelSensitivity: 0.2,
    style: GRAPH_STYLE,
  });

  let layoutName = layout;
  let signature = elementSignature(elements);
  let selectedIndex: number | null = null;

  cy.on('tap', 'node, edge', (event) => {
    const index: unknown = event.target.data('index');
    if (typeof index !== 'number') return;
    const origin: GraphSelectOrigin = event.target.isNode() ? 'node' : 'edge';
    onSelect(index, origin);
  });
  cy.on('tap', (event) => {
    if (event.target === cy) onSelect(null, 'canvas');
  });

  layoutElements(cy, layoutName);

  return {
    update(next, nextLayout) {
      const nextSignature = elementSignature(next);
      const layoutChanged = nextLayout !== layoutName;
      layoutName = nextLayout;
      if (nextSignature !== signature) {
        signature = nextSignature;
        cy.elements().remove();
        cy.add([...next.nodes, ...next.edges]);
        layoutElements(cy, layoutName);
        return;
      }
      applyData(cy, next);
      if (layoutChanged) layoutElements(cy, layoutName);
    },
    select(index) {
      selectedIndex = index;
      showSelection();
    },
    destroy() {
      cy.destroy();
    },
  };

  function showSelection(): void {
    cy.elements().removeClass('faded labeled');
    cy.elements().unselect();
    const selected = selectedIndex === null
      ? cy.collection()
      : cy.elements().filter((element) => element.data('index') === selectedIndex);
    if (selected.empty()) return;
    selected.select();
    const focus = focusOf(selected);
    cy.elements().not(focus).addClass('faded');
    focus.nodes().addClass('labeled');
    selected.edges().addClass('labeled');
    selected.nodes().connectedEdges().addClass('labeled');
  }
}

export function layoutElements(cy: cytoscape.Core, layout: string): void {
  if (layout === 'detail') layoutDetail(cy);
  else if (layout === 'concentric') cy.layout({ name: 'concentric', fit: false, animate: false, padding: 0 }).run();
  else layoutHierarchy(cy);
  anchorTopLeft(cy);
}

function layoutDetail(cy: cytoscape.Core): void {
  const groups: Record<DetailSide, cytoscape.NodeSingular[]> = { in: [], center: [], out: [] };
  cy.nodes().forEach((node) => {
    const side: unknown = node.data('side');
    if (side === 'in' || side === 'center' || side === 'out') groups[side].push(node);
    else groups.out.push(node);
  });
  for (const list of [groups.in, groups.center, groups.out]) {
    list.sort((left, right) => numericData(left, 'index') - numericData(right, 'index'));
  }
  const row = 76;
  const columnX: Record<DetailSide, number> = { in: 0, center: 320, out: 640 };
  const tallest = Math.max(groups.in.length, groups.center.length, groups.out.length, 1);
  const height = (tallest - 1) * row;
  const sides: DetailSide[] = ['in', 'center', 'out'];
  for (const side of sides) {
    const list = groups[side];
    const used = (list.length - 1) * row;
    const start = (height - used) / 2;
    list.forEach((node, position) => {
      node.position({ x: columnX[side], y: start + position * row });
    });
  }
}

function layoutHierarchy(cy: cytoscape.Core): void {
  cy.elements().layout({
    name: 'dagre',
    rankDir: HIERARCHY_RANK_DIR,
    align: 'UL',
    nodeSep: 32,
    rankSep: 88,
    edgeSep: 16,
    fit: false,
    animate: false,
    padding: 0,
    nodeDimensionsIncludeLabels: true,
    sort: (left, right) => {
      const byOrder = numericData(left, 'order') - numericData(right, 'order');
      if (byOrder !== 0) return byOrder;
      return numericData(left, 'index') - numericData(right, 'index');
    },
  }).run();
  raiseDocument(cy.nodes());
}

function raiseDocument(members: cytoscape.NodeCollection): void {
  const columns = new Map<number, cytoscape.NodeSingular[]>();
  members.forEach((node) => {
    const x = Math.round(node.position().x);
    const column = columns.get(x) ?? [];
    column.push(node);
    columns.set(x, column);
  });
  for (const column of columns.values()) {
    const documents = column.filter((node) => node.data('order') === 0);
    const others = column.filter((node) => node.data('order') !== 0);
    if (documents.length === 0 || others.length === 0) continue;
    const topOther = others.reduce((best, node) => node.position().y < best.position().y ? node : best);
    const topDocument = documents.reduce((best, node) => node.position().y < best.position().y ? node : best);
    if (topDocument.position().y < topOther.position().y) continue;
    const ordered = [...documents].sort((left, right) => numericData(left, 'index') - numericData(right, 'index'));
    let below = topOther;
    for (let place = ordered.length - 1; place >= 0; place -= 1) {
      const node = ordered[place];
      if (!node) continue;
      const y = below.position().y - below.height() / 2 - 32 - node.height() / 2;
      node.position({ x: node.position().x, y });
      below = node;
    }
  }
}

function numericData(element: cytoscape.SingularElementArgument, name: string): number {
  const value: unknown = element.data(name);
  return typeof value === 'number' ? value : 0;
}

function anchorTopLeft(cy: cytoscape.Core): void {
  const box = cy.elements().boundingBox();
  if (!Number.isFinite(box.x1) || !Number.isFinite(box.y1)) return;
  cy.zoom(1);
  cy.pan({ x: VIEWPORT_PADDING - box.x1, y: VIEWPORT_PADDING - box.y1 });
}

function applyData(cy: cytoscape.Core, elements: GraphElements): void {
  const nodes = new Map(elements.nodes.map((node) => [node.data.id, node.data]));
  const edges = new Map(elements.edges.map((edge) => [edge.data.id, edge.data]));
  writeNodeData(cy.nodes(), nodes);
  writeEdgeData(cy.edges(), edges);
}

function writeNodeData(collection: cytoscape.NodeCollection, nodes: Map<string, GraphElements['nodes'][number]['data']>): void {
  collection.forEach((node) => {
    const data = nodes.get(node.id());
    if (data) node.data(data);
  });
}

function writeEdgeData(collection: cytoscape.EdgeCollection, edges: Map<string, GraphElements['edges'][number]['data']>): void {
  collection.forEach((edge) => {
    const data = edges.get(edge.id());
    if (data) edge.data(data);
  });
}

function focusOf(selected: cytoscape.CollectionReturnValue): cytoscape.CollectionReturnValue {
  let focus = selected;
  selected.nodes().forEach((node) => {
    focus = focus.union(node.closedNeighborhood());
  });
  selected.edges().forEach((edge) => {
    focus = focus.union(edge.connectedNodes().closedNeighborhood()).union(edge);
  });
  return focus;
}

function elementSignature(elements: GraphElements): string {
  const nodes = elements.nodes.map((node) => `${node.data.id}:${node.data.side ?? ''}`).join(',');
  const edges = elements.edges.map((edge) => `${edge.data.id}:${edge.data.kind}`).join(',');
  return `${nodes}|${edges}`;
}
