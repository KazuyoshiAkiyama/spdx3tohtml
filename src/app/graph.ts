import cytoscape from 'cytoscape';
import dagre from 'cytoscape-dagre';
import expandCollapse from 'cytoscape-expand-collapse';
import type { DetailSide, GraphElements } from '../model/presentation.ts';
import { GRAPH_STYLE } from './graph-style.ts';

cytoscape.use(dagre);
cytoscape.use(expandCollapse);

const LARGE_GRAPH = 150;
const LARGE_COMPOUND = 8;

export function collapsesOnOpen(renderedNodes: number, childCount: number): boolean {
  return renderedNodes > LARGE_GRAPH && childCount > LARGE_COMPOUND;
}
const VIEWPORT_PADDING = 28;

export const HIERARCHY_RANK_DIR = 'LR';

export type GraphSelectOrigin = 'node' | 'edge' | 'canvas';

export interface GraphBinding {
  update(elements: GraphElements, layout: string): void;
  show(indexes: readonly number[]): void;
  setBoxSelect(enabled: boolean): void;
  resize?(): void;
  zoom?(kind: 'in' | 'out' | 'fit'): void;
  destroy(): void;
}

export function attachCytoscape(
  container: HTMLElement,
  elements: GraphElements,
  layout: string,
  onSelect: (index: number | null, origin: GraphSelectOrigin, externalId?: string) => void,
  onBox: (indexes: number[]) => void,
): GraphBinding {
  const cy = cytoscape({
    container,
    elements: [...elements.nodes, ...elements.edges],
    layout: { name: 'preset' },
    wheelSensitivity: 0.2,
    boxSelectionEnabled: false,
    style: GRAPH_STYLE,
  });
  const api = cy.expandCollapse({
    layoutBy: null,
    fisheye: false,
    animate: false,
    undoable: false,
    cueEnabled: true,
    groupEdgesOfSameTypeOnCollapse: false,
  });
  const cue = container.querySelector('.expand-collapse-canvas');
  if (cue instanceof HTMLElement) cue.style.pointerEvents = 'none';

  let layoutName = layout;
  let signature = elementSignature(elements);
  let selectedIndexes: number[] = [];
  let quiet = false;

  cy.on('tap', 'node, edge', (event) => {
    const external: unknown = event.target.data('external');
    if (typeof external === 'string') {
      onSelect(null, 'node', external);
      return;
    }
    const index: unknown = event.target.data('index');
    if (typeof index !== 'number' || index < 0) return;
    const origin: GraphSelectOrigin = event.target.isNode() ? 'node' : 'edge';
    onSelect(index, origin);
  });
  cy.on('tap', (event) => {
    if (event.target === cy) onSelect(null, 'canvas');
  });
  watchBoxSelection(cy, onBox);
  cy.on('expandcollapse.aftercollapse expandcollapse.afterexpand', () => {
    if (quiet) return;
    const view = { zoom: cy.zoom(), pan: { ...cy.pan() } };
    layoutElements(cy, layoutName);
    keepView(cy, view);
    showSelection();
  });

  quiet = true;
  collapseCompounds(cy, api, null);
  quiet = false;
  layoutElements(cy, layoutName);

  return {
    update(next, nextLayout) {
      const nextSignature = elementSignature(next);
      const layoutChanged = nextLayout !== layoutName;
      layoutName = nextLayout;
      if (nextSignature !== signature) {
        signature = nextSignature;
        const view = { zoom: cy.zoom(), pan: { ...cy.pan() } };
        const before = layoutChanged ? null : compoundState(cy, api);
        quiet = true;
        api.expandAll();
        cy.elements().remove();
        cy.add([...next.nodes, ...next.edges]);
        collapseCompounds(cy, api, before);
        quiet = false;
        layoutElements(cy, layoutName);
        if (!layoutChanged) keepView(cy, view);
        return;
      }
      applyData(cy, api, next);
      if (layoutChanged) layoutElements(cy, layoutName);
    },
    show(indexes) {
      selectedIndexes = [...indexes];
      showSelection();
    },
    setBoxSelect(enabled) {
      cy.boxSelectionEnabled(enabled);
      cy.userPanningEnabled(!enabled);
    },
    resize() {
      cy.resize();
    },
    zoom(kind) {
      if (kind === 'fit') {
        cy.fit(undefined, VIEWPORT_PADDING);
        return;
      }
      const level = cy.zoom();
      const factor = kind === 'in' ? 1.25 : 0.8;
      cy.zoom({
        level: level * factor,
        renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
      });
    },
    destroy() {
      cy.destroy();
    },
  };

  function showSelection(): void {
    const wanted = new Set(selectedIndexes);
    quiet = true;
    const revealed = revealHidden(cy, api, wanted);
    quiet = false;
    if (revealed) {
      const view = { zoom: cy.zoom(), pan: { ...cy.pan() } };
      layoutElements(cy, layoutName);
      keepView(cy, view);
    }
    quiet = true;
    cy.elements().removeClass('faded labeled');
    cy.elements().unselect();
    const selected = cy.elements().filter((element) => {
      const index: unknown = element.data('index');
      return typeof index === 'number' && wanted.has(index);
    });
    if (!selected.empty()) {
      selected.select();
      const focus = focusOf(selected);
      cy.elements().not(focus).addClass('faded');
      focus.nodes().addClass('labeled');
      selected.edges().addClass('labeled');
      selected.nodes().connectedEdges().addClass('labeled');
    }
    quiet = false;
  }
}

export function watchBoxSelection(cy: cytoscape.Core, onBox: (indexes: number[]) => void): void {
  cy.on('boxend', () => {
    setTimeout(() => {
      if (cy.destroyed()) return;
      const indexes: number[] = [];
      cy.nodes(':selected').forEach((node) => {
        const external: unknown = node.data('external');
        if (typeof external === 'string') return;
        const index: unknown = node.data('index');
        if (typeof index === 'number' && index >= 0) indexes.push(index);
      });
      onBox(indexes);
    }, 0);
  });
}

export const DAGRE_NODE_LIMIT = 2000;

export function hierarchyEngine(nodeCount: number): 'dagre' | 'grid' {
  return nodeCount > DAGRE_NODE_LIMIT ? 'grid' : 'dagre';
}

export function layoutElements(cy: cytoscape.Core, layout: string): void {
  if (layout === 'detail') layoutDetail(cy);
  else if (layout === 'concentric') layoutRadial(cy);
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
  if (hierarchyEngine(cy.nodes().length) === 'grid') {
    layoutGrid(cy);
    return;
  }
  layoutCompounds(cy, 'dagre');
  raiseDocument(cy.nodes());
}

function layoutGrid(cy: cytoscape.Core): void {
  cy.elements().layout({
    name: 'grid',
    fit: false,
    animate: false,
    avoidOverlap: true,
    avoidOverlapPadding: 24,
    condense: true,
    sort: (left, right) => numericData(left, 'order') - numericData(right, 'order'),
  }).run();
}

function layoutRadial(cy: cytoscape.Core): void {
  if (hierarchyEngine(cy.nodes().length) === 'grid') {
    layoutGrid(cy);
    return;
  }
  layoutCompounds(cy, 'concentric');
}

function layoutCompounds(cy: cytoscape.Core, layout: 'dagre' | 'concentric'): void {
  const parents = cy.nodes(':parent').toArray().sort((left, right) => right.ancestors().length - left.ancestors().length);
  for (const parent of parents) layoutGroup(cy, parent.children(), layout);
  layoutGroup(cy, cy.nodes().orphans(), layout);
}

function layoutGroup(cy: cytoscape.Core, members: cytoscape.NodeCollection, layout: 'dagre' | 'concentric'): void {
  if (members.empty()) return;
  const ids = new Set(members.map((node) => node.id()));
  const lifted = liftExternalParents(members, ids);
  const temp = tempEdges(cy, ids);
  const detached = detachCompounds(members);
  const added = cy.add(temp);
  try {
    const eles = members.union(members.edgesWith(members)).union(added);
    if (layout === 'concentric') {
      eles.layout({
        name: 'concentric',
        fit: false,
        animate: false,
        padding: 0,
        minNodeSpacing: 18,
        spacingFactor: 1.15,
      }).run();
    } else {
      eles.layout({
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
    }
  } finally {
    added.remove();
    restoreCompounds(cy, detached);
    restoreExternalParents(cy, lifted);
  }
}

function liftExternalParents(members: cytoscape.NodeCollection, ids: Set<string>): ExternalParent[] {
  const lifted: ExternalParent[] = [];
  members.forEach((node) => {
    const parentId = parentIdOf(node);
    if (parentId === undefined || ids.has(parentId)) return;
    lifted.push({ id: node.id(), parentId });
    node.move({ parent: null });
  });
  return lifted;
}

function restoreExternalParents(cy: cytoscape.Core, lifted: ExternalParent[]): void {
  for (const link of lifted) {
    const node = cy.getElementById(link.id);
    if (!node.isNode()) continue;
    node.move({ parent: link.parentId });
  }
}

function tempEdges(cy: cytoscape.Core, ids: Set<string>): { data: { id: string; source: string; target: string } }[] {
  const temp: { data: { id: string; source: string; target: string } }[] = [];
  cy.edges().forEach((edge) => {
    const source = representative(edge.source(), ids);
    const target = representative(edge.target(), ids);
    if (!source || !target || source.id() === target.id()) return;
    if (source.id() === edge.source().id() && target.id() === edge.target().id()) return;
    temp.push({
      data: {
        id: `layout-${edge.id()}-${source.id()}-${target.id()}`,
        source: source.id(),
        target: target.id(),
      },
    });
  });
  return temp;
}

interface ExternalParent {
  id: string;
  parentId: string;
}

interface SavedLink {
  id: string;
  parentId: string;
  dx: number;
  dy: number;
}

interface DetachedCompound {
  node: cytoscape.NodeSingular;
  links: SavedLink[];
}

function detachCompounds(members: cytoscape.NodeCollection): DetachedCompound[] {
  const detached: DetachedCompound[] = [];
  members.forEach((node) => {
    const descendants = node.descendants();
    if (descendants.empty()) return;
    const origin = node.position();
    const box = node.boundingBox();
    const links: SavedLink[] = [];
    descendants.forEach((desc) => {
      const parentId = parentIdOf(desc);
      if (parentId === undefined || parentId === '') return;
      const pos = desc.position();
      links.push({ id: desc.id(), parentId, dx: pos.x - origin.x, dy: pos.y - origin.y });
    });
    descendants.move({ parent: null });
    node.style('width', Math.max(box.w, 20));
    node.style('height', Math.max(box.h, 20));
    detached.push({ node, links });
  });
  return detached;
}

function restoreCompounds(cy: cytoscape.Core, detached: DetachedCompound[]): void {
  for (const item of detached) {
    item.node.removeStyle('width');
    item.node.removeStyle('height');
    const origin = item.node.position();
    const parentById = new Map(item.links.map((link) => [link.id, link.parentId]));
    const ordered = [...item.links].sort((left, right) => attachmentDepth(left.id, parentById) - attachmentDepth(right.id, parentById));
    for (const link of ordered) {
      const ele = cy.getElementById(link.id);
      if (!ele.isNode()) continue;
      ele.position({ x: origin.x + link.dx, y: origin.y + link.dy });
      ele.move({ parent: link.parentId });
    }
  }
}

function attachmentDepth(id: string, parentById: Map<string, string>): number {
  let depth = 0;
  let cursor = parentById.get(id);
  const seen = new Set<string>([id]);
  while (cursor !== undefined && parentById.has(cursor) && !seen.has(cursor)) {
    seen.add(cursor);
    depth += 1;
    cursor = parentById.get(cursor);
  }
  return depth;
}

function parentIdOf(node: cytoscape.NodeSingular): string | undefined {
  const parent = node.parent();
  if (parent.empty()) return undefined;
  const id = parent.eq(0).id();
  return id === '' ? undefined : id;
}

function representative(node: cytoscape.NodeSingular, ids: Set<string>): cytoscape.NodeSingular | null {
  let current: cytoscape.NodeSingular | undefined = node;
  while (current !== undefined && current.nonempty() && !ids.has(current.id())) {
    const parent = current.parent();
    if (parent.empty()) return null;
    current = parent.eq(0);
  }
  if (current === undefined || current.empty() || !ids.has(current.id())) return null;
  return current;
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

function keepView(cy: cytoscape.Core, view: { zoom: number; pan: cytoscape.Position }): void {
  cy.viewport(view);
  const extent = cy.extent();
  let inside = false;
  cy.nodes().forEach((node) => {
    const at = node.position();
    if (at.x >= extent.x1 && at.x <= extent.x2 && at.y >= extent.y1 && at.y <= extent.y2) inside = true;
  });
  if (!inside) anchorTopLeft(cy);
}

function anchorTopLeft(cy: cytoscape.Core): void {
  const box = cy.elements().boundingBox();
  if (!Number.isFinite(box.x1) || !Number.isFinite(box.y1)) return;
  cy.zoom(1);
  cy.pan({ x: VIEWPORT_PADDING - box.x1, y: VIEWPORT_PADDING - box.y1 });
}

interface CompoundState {
  known: Set<string>;
  collapsed: Set<string>;
}

function compoundState(cy: cytoscape.Core, api: cytoscape.ExpandCollapseApi): CompoundState {
  const known = new Set<string>();
  const collapsed = new Set<string>();
  const note = (node: cytoscape.NodeSingular): void => {
    if (api.isExpandable(node)) {
      known.add(node.id());
      collapsed.add(node.id());
    } else if (api.isCollapsible(node)) known.add(node.id());
  };
  cy.nodes().forEach(note);
  api.getAllCollapsedChildrenRecursively().nodes().forEach(note);
  return { known, collapsed };
}

function collapseCompounds(cy: cytoscape.Core, api: cytoscape.ExpandCollapseApi, before: CompoundState | null): void {
  const rendered = cy.nodes().length;
  const wanted = (node: cytoscape.NodeSingular): boolean => {
    if (!api.isCollapsible(node)) return false;
    if (before?.known.has(node.id())) return before.collapsed.has(node.id());
    return collapsesOnOpen(rendered, node.children().length);
  };
  const ordered: cytoscape.NodeSingular[] = [];
  cy.nodes().forEach((node) => {
    if (wanted(node)) ordered.push(node);
  });
  ordered.sort((left, right) => right.ancestors().length - left.ancestors().length);
  for (const node of ordered) {
    if (wanted(node)) api.collapse(node);
  }
}

function revealHidden(cy: cytoscape.Core, api: cytoscape.ExpandCollapseApi, wanted: ReadonlySet<number>): boolean {
  if (wanted.size === 0) return false;
  let revealed = false;
  for (let round = 0; round < 64; round += 1) {
    const hidden = api.getAllCollapsedChildrenRecursively().nodes();
    if (hidden.empty()) return revealed;
    const parentOf = new Map<string, string>();
    hidden.forEach((node) => {
      const parent: unknown = node.data('parent');
      if (typeof parent === 'string') parentOf.set(node.id(), parent);
    });
    const holders = new Set<string>();
    hidden.forEach((node) => {
      const index: unknown = node.data('index');
      if (typeof index !== 'number' || !wanted.has(index)) return;
      let cursor = parentOf.get(node.id());
      const seen = new Set<string>();
      while (cursor !== undefined && !seen.has(cursor)) {
        seen.add(cursor);
        if (cy.getElementById(cursor).nonempty()) {
          holders.add(cursor);
          return;
        }
        cursor = parentOf.get(cursor);
      }
    });
    if (holders.size === 0) return revealed;
    let opened = false;
    for (const id of holders) {
      const node = cy.getElementById(id);
      if (node.nonempty() && api.isExpandable(node)) {
        api.expand(node);
        opened = true;
      }
    }
    if (!opened) return revealed;
    revealed = true;
  }
  return revealed;
}

function applyData(cy: cytoscape.Core, api: cytoscape.ExpandCollapseApi, elements: GraphElements): void {
  const nodes = new Map(elements.nodes.map((node) => [node.data.id, node.data]));
  const edges = new Map(elements.edges.map((edge) => [edge.data.id, edge.data]));
  const hidden = api.getAllCollapsedChildrenRecursively();
  writeNodeData(cy.nodes(), nodes);
  writeNodeData(hidden.nodes(), nodes);
  writeEdgeData(cy.edges(), edges);
  writeEdgeData(hidden.edges(), edges);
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
  return selected
    .union(selected.nodes().closedNeighborhood())
    .union(selected.edges().connectedNodes().closedNeighborhood());
}

function elementSignature(elements: GraphElements): string {
  const nodes = elements.nodes.map((node) => `${node.data.id}:${node.data.parent ?? ''}:${node.data.side ?? ''}`).join(',');
  const edges = elements.edges.map((edge) => `${edge.data.id}:${edge.data.kind}`).join(',');
  return `${nodes}|${edges}`;
}
