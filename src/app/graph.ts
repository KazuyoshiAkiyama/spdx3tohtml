import { MultiDirectedGraph } from 'graphology';
import Sigma from 'sigma';
import { extremityArrow, layerDashed, layerPlain, pathCurved, pathLine, pathLoop } from 'sigma/rendering';
import type { GraphElements } from '../model/presentation.ts';
import type { GraphAttach, GraphBinding, GraphSelect } from './graph-binding.ts';
import { indexesInRect, isClick, nearestNode, type PlacedNode, type Point } from './hit.ts';
import { flowDirection, layoutPositions, type FlowDirection } from './layout.ts';
import { DASH, FADED, HALO, HALO_COLOR, INK, SELECTED_BACKDROP } from './paint.ts';
import { NODE_SHAPES, shapeName } from './shapes.ts';

const STAGE_PADDING = 28;
interface NodeAttributes {
  x: number;
  y: number;
  size: number;
  color: string;
  label: string;
  shape: string;
  index: number;
  external: string | null;
}

interface EdgeAttributes {
  size: number;
  color: string;
  label: string;
  dash: number;
  gap: number;
  index: number;
}

export const attachSigma: GraphAttach = (container, elements, layout, onSelect, onBox) => {
  const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes>();
  let current = elements;
  let layoutName = layout;
  let direction = directionOf(container);
  let selectedNodes = new Set<string>();
  let selectedEdges = new Set<string>();
  let focus = new Set<string>();
  let wanted: readonly number[] = [];

  fill(graph, current, layoutName, direction);

  const sigma = new Sigma(graph, container, {
    primitives: {
      nodes: {
        shapes: [...NODE_SHAPES],
        label: { color: INK, font: { size: 11 } },
      },
      edges: {
        paths: [pathLine(), pathCurved(), pathLoop()],
        extremities: [extremityArrow()],
        defaultHead: 'arrow',
        variables: {
          dash: { type: 'number', default: 0 },
          gap: { type: 'number', default: 0 },
        },
        layers: [layerPlain(), layerDashed({
          gapColor: stageColor(container),
          dashSize: { attribute: 'dash', default: 0, mode: 'pixels' },
          gapSize: { attribute: 'gap', default: 0, mode: 'pixels' },
        })],
        label: { color: INK },
      },
    },
    styles: {
      nodes: {
        x: { attribute: 'x' },
        y: { attribute: 'y' },
        size: { attribute: 'size' },
        color: { attribute: 'color' },
        label: { attribute: 'label' },
        shape: { attribute: 'shape', defaultValue: 'ellipse' },
        labelPosition: 'below',
        labelBackgroundColor: HALO,
        labelBackgroundPadding: 2,
        backdropColor: SELECTED_BACKDROP,
        backdropPadding: 5,
      },
      edges: {
        size: { attribute: 'size' },
        color: { attribute: 'color' },
        label: { attribute: 'label' },
        dash: { attribute: 'dash' },
        gap: { attribute: 'gap' },
        parallelPath: 'curved',
        labelBackgroundColor: HALO,
        labelBackgroundPadding: 2,
      },
    },
    settings: {
      allowInvalidContainer: true,
      stagePadding: STAGE_PADDING,
      zoomToSizeRatioFunction: (ratio) => ratio,
      itemSizesReference: 'positions',
      enableCameraRotation: false,
      enableCameraMouseRotation: false,
      enableEdgeEvents: true,
      renderEdgeLabels: true,
      nodePickingPadding: 6,
      labelRenderedSizeThreshold: 5,
      minCameraRatio: 0.02,
      maxCameraRatio: 4,
    },
    nodeReducer(key, data) {
      const selected = selectedNodes.has(key);
      if (focus.size > 0 && !focus.has(key)) return { ...data, opacity: FADED, labelVisibility: 'hidden', backdropVisibility: 'hidden' };
      if (focus.has(key)) return { ...data, labelVisibility: 'visible', backdropVisibility: selected ? 'visible' : data.backdropVisibility ?? 'hidden' };
      return data;
    },
    edgeReducer(key, data, _attrs, _state, _graphState, source) {
      const lit = selectedEdges.has(key) || source.extremities(key).some((end) => selectedNodes.has(end));
      if (lit) return { ...data, labelVisibility: 'visible', zIndex: 1 };
      if (focus.size > 0) return { ...data, opacity: FADED, labelVisibility: 'hidden' };
      return { ...data, labelVisibility: 'hidden' };
    },
  });
  frame();

  sigma.on('clickNode', ({ node }) => choose(node));
  sigma.on('clickEdge', ({ edge }) => {
    const index = graph.getEdgeAttribute(edge, 'index');
    if (index >= 0) onSelect(index, 'edge');
  });
  sigma.on('clickStage', () => onSelect(null, 'canvas'));
  sigma.on('resize', () => {
    const next = directionOf(container);
    if (next !== direction) {
      direction = next;
      fill(graph, current, layoutName, direction);
      mark();
    }
    frame();
  });

  const Observer = container.ownerDocument.defaultView?.ResizeObserver;
  const watcher = Observer ? new Observer(() => {
    sigma.resize();
    sigma.refresh();
  }) : null;
  watcher?.observe(container);

  const box = boxLayer(container, () => placed(), choose, () => onSelect(null, 'canvas'), onBox);

  return {
    update(next, nextLayout) {
      const layoutChanged = nextLayout !== layoutName;
      current = next;
      layoutName = nextLayout;
      fill(graph, current, layoutName, direction);
      mark();
      frame();
      if (layoutChanged) sigma.getCamera().setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
      sigma.refresh();
    },
    show(indexes) {
      wanted = [...indexes];
      mark();
      sigma.refresh({ skipIndexation: true });
    },
    setBoxSelect(enabled) {
      box.enable(enabled);
    },
    resize() {
      sigma.resize();
      frame();
      sigma.refresh();
    },
    zoom(kind) {
      const camera = sigma.getCamera();
      if (kind === 'fit') void camera.animate({ x: 0.5, y: 0.5, ratio: 1, angle: 0 }, { duration: 200 });
      else if (kind === 'in') void camera.zoomIn({ factor: 1.4, duration: 150 });
      else void camera.zoomOut({ factor: 1.4, duration: 150 });
    },
    view() {
      const { x, y, ratio } = sigma.getCamera().getState();
      return { x, y, ratio };
    },
    setView(view) {
      sigma.getCamera().setState({ x: view.x, y: view.y, ratio: view.ratio, angle: 0 });
    },
    destroy() {
      watcher?.disconnect();
      box.remove();
      sigma.kill();
    },
  };

  function choose(node: string): void {
    const external = graph.getNodeAttribute(node, 'external');
    if (external !== null) {
      onSelect(null, 'node', external);
      return;
    }
    const index = graph.getNodeAttribute(node, 'index');
    if (index >= 0) onSelect(index, 'node');
  }

  function mark(): void {
    const indexes = new Set(wanted);
    selectedNodes = new Set(graph.filterNodes((_node, attributes) => indexes.has(attributes.index)));
    selectedEdges = new Set(graph.filterEdges((_edge, attributes) => indexes.has(attributes.index)));
    focus = new Set(selectedNodes);
    for (const node of selectedNodes) {
      for (const neighbor of graph.neighbors(node)) focus.add(neighbor);
    }
    for (const edge of selectedEdges) {
      for (const end of graph.extremities(edge)) focus.add(end);
    }
  }

  function placed(): PlacedNode[] {
    return graph.mapNodes((id, attributes) => {
      const at = sigma.graphToViewport({ x: attributes.x, y: attributes.y });
      return { id, index: attributes.index, x: at.x, y: at.y };
    });
  }

  function frame(): void {
    const { width, height } = sigma.getDimensions();
    const innerWidth = Math.max(1, width - STAGE_PADDING * 2);
    const innerHeight = Math.max(1, height - STAGE_PADDING * 2);
    let left = Infinity;
    let right = -Infinity;
    let top = -Infinity;
    let bottom = Infinity;
    graph.forEachNode((_node, attributes) => {
      left = Math.min(left, attributes.x - attributes.size);
      right = Math.max(right, attributes.x + attributes.size);
      top = Math.max(top, attributes.y + attributes.size);
      bottom = Math.min(bottom, attributes.y - attributes.size - 16);
    });
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      sigma.setCustomBBox(null);
      return;
    }
    const scale = Math.max(1, (right - left) / innerWidth, (top - bottom) / innerHeight);
    sigma.setCustomBBox({ x: [left, left + innerWidth * scale], y: [top - innerHeight * scale, top] });
  }
};

function stageColor(container: HTMLElement): string {
  const view = container.ownerDocument.defaultView;
  const panel = view?.getComputedStyle(container).getPropertyValue('--panel').trim() ?? '';
  return /^#[0-9a-f]{6}$/i.test(panel) ? panel : HALO_COLOR;
}

function directionOf(container: HTMLElement): FlowDirection {
  return flowDirection(container.clientWidth, container.clientHeight);
}

function fill(graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes>, elements: GraphElements, layout: string, direction: FlowDirection): void {
  graph.clear();
  const positions = layoutPositions(elements, layout, direction);
  for (const node of elements.nodes) {
    const data = node.data;
    if (graph.hasNode(data.id)) continue;
    const at = positions.get(data.id) ?? { x: 0, y: 0 };
    graph.addNode(data.id, {
      x: at.x,
      y: -at.y,
      size: data.size / 2,
      color: data.color,
      label: data.label,
      shape: shapeName(data.shape),
      index: data.index,
      external: data.external ?? null,
    });
  }
  for (const edge of elements.edges) {
    const data = edge.data;
    if (graph.hasEdge(data.id) || !graph.hasNode(data.source) || !graph.hasNode(data.target)) continue;
    graph.addEdgeWithKey(data.id, data.source, data.target, {
      size: 1.4,
      color: data.color,
      label: data.label,
      index: data.index ?? -1,
      ...DASH[data.kind],
    });
  }
}

function boxLayer(
  container: HTMLElement,
  placed: () => PlacedNode[],
  onNode: (id: string) => void,
  onCanvas: () => void,
  onBox: (indexes: number[]) => void,
): { enable(on: boolean): void; remove(): void } {
  const owner = container.ownerDocument;
  const layer = owner.createElement('div');
  layer.className = 'box-layer';
  layer.hidden = true;
  const band = owner.createElement('div');
  band.className = 'box-band';
  band.hidden = true;
  layer.append(band);
  container.append(layer);
  let start: Point | null = null;

  const at = (event: PointerEvent): Point => {
    const bounds = layer.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  layer.addEventListener('pointerdown', (event) => {
    start = at(event);
    layer.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  layer.addEventListener('pointermove', (event) => {
    if (!start) return;
    const now = at(event);
    band.hidden = isClick(start, now);
    band.style.left = `${Math.min(start.x, now.x)}px`;
    band.style.top = `${Math.min(start.y, now.y)}px`;
    band.style.width = `${Math.abs(now.x - start.x)}px`;
    band.style.height = `${Math.abs(now.y - start.y)}px`;
  });
  const finish = (event: PointerEvent): void => {
    if (!start) return;
    const from = start;
    const to = at(event);
    start = null;
    band.hidden = true;
    const nodes = placed();
    if (!isClick(from, to)) {
      onBox(indexesInRect(nodes, from, to));
      return;
    }
    const hit = nearestNode(nodes, to);
    if (hit) onNode(hit.id);
    else onCanvas();
  };
  layer.addEventListener('pointerup', finish);
  layer.addEventListener('pointercancel', () => {
    start = null;
    band.hidden = true;
  });

  return {
    enable(on) {
      layer.hidden = !on;
    },
    remove() {
      layer.remove();
    },
  };
}

export type { GraphBinding, GraphSelect };
