import { MultiDirectedGraph } from 'graphology';
import Sigma from 'sigma';
import { extremityArrow, layerDashed, layerPlain, pathCurved, pathLine, pathLoop } from 'sigma/rendering';
import { levelOpacity, LABEL_DEPTH } from '../model/depth.ts';
import type { GraphElements } from '../model/presentation.ts';
import type { ConnectHooks, GraphAttach, GraphBinding, GraphLook, GraphView } from './graph-binding.ts';
import type { MouseCoords } from 'sigma/types';
import { indexesInRect, isClick, isDragPress, nearestNode, layoutPlace, nodeDrag, nodeUnder, PICK_PADDING, type DragEnd, type PlacedNode, type Point } from './hit.ts';
import { chooseLabels, comparePriority, LABEL_EDGE, LABEL_SIZE, type LabelBox, type LabelCandidate, type LabelSide } from './labels.ts';
import { flowDirection, layoutPositions, type FlowDirection } from './layout.ts';
import { DASH, FADED, HALO_COLOR, labelDepth, STAGE_INSET_LEFT } from './paint.ts';
import { graphColors, haloFill, nodeColor } from './theme.ts';
import { NODE_SHAPES, shapeName, SVG_NS } from './shapes.ts';

const STAGE_PADDING = 28;
const BADGE_MIN_RADIUS = 7;
const LABEL_ROOM = 16;

interface Extent {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const NO_EXTENT: Extent = { left: Infinity, right: -Infinity, top: -Infinity, bottom: Infinity };

function grown(extent: Extent, at: Point, size: number): Extent {
  return { left: Math.min(extent.left, at.x - size), right: Math.max(extent.right, at.x + size), top: Math.max(extent.top, at.y + size), bottom: Math.min(extent.bottom, at.y - size - LABEL_ROOM) };
}

interface NodeAttributes {
  x: number;
  y: number;
  size: number;
  color: string;
  label: string;
  shape: string;
  index: number;
  external: string | null;
  depth: number;
  degree: number;
  badge: number;
  shownByExpansion: boolean;
  key: string;
  home: Point;
}

interface EdgeAttributes {
  size: number;
  color: string;
  dash: number;
  gap: number;
  index: number;
}

type Hooks = Parameters<GraphAttach> extends [HTMLElement, ...infer Rest] ? Rest : never;

interface Moved {
  droppedByKey: Map<string, Point>;
  reached: Extent | null;
}

// So few that a step takes about 1 ms.
const BATCH = 50;

function* batches<T>(items: readonly T[]): Generator<T[]> {
  for (let at = 0; at < items.length; at += BATCH) yield items.slice(at, at + BATCH);
}

const START_VIEW: GraphView = { x: 0.5, y: 0.5, ratio: 1 };
const FIRST_FRAME_MS = 100;
// Each frame draws the whole graph, so frames get at most a quarter of the time.
const FRAME_REST = 3;
// A painting blocks the page if the user can see it. So a computer without a graphics processor paints the rest out of sight.
const SLOW_PAINT_MS = 40;

function stageOf(host: HTMLElement, elements: GraphElements, layout: string, start: GraphLook, view: GraphView, moved: Moved, [onSelect, onBox, , connect, onDirectionChange]: Hooks) {
  const container = host.ownerDocument.createElement('div');
  container.className = 'graph-stage';
  container.inert = true;
  host.append(container);
  const { droppedByKey } = moved;
  const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes>();
  let direction = directionOf(host);
  let positions: ReadonlyMap<string, Point> = new Map();
  let look = start;
  // Null until every node and edge has the look.
  let shownLook: string | null = null;
  let selectedNodes = new Set<string>();
  let selectedEdges = new Set<string>();
  let focus = new Set<string>();
  let labelLimit = LABEL_DEPTH;
  let labelBoxes: LabelBox[] = [];
  let labelsShown = new Map<string, ShownLabel>();
  let hovered: string | null = null;
  let labelOrder: string[] = [];
  const measure = textMeasure(container);
  const shorten = labelShortener(measure);
  const clarity = (attributes: NodeAttributes): number => {
    if (attributes.shownByExpansion || attributes.depth < 0) return 1;
    return levelOpacity(attributes.depth, look.fade);
  };
  const edgeClarity = (key: string): number => Math.min(...graph.extremities(key).map((end) => clarity(graph.getNodeAttributes(end))));

  const owner = container.ownerDocument;
  const colors = graphColors(owner);
  mark();

  const sigma = new Sigma(graph, container, {
    primitives: {
      nodes: {
        shapes: [...NODE_SHAPES],
        label: { color: colors.ink, font: { size: LABEL_SIZE } },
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
          gapColor: stageColor(host),
          dashSize: { attribute: 'dash', default: 0, mode: 'pixels' },
          gapSize: { attribute: 'gap', default: 0, mode: 'pixels' },
        })],
      },
    },
    styles: {
      nodes: {
        x: { attribute: 'x' },
        y: { attribute: 'y' },
        size: { attribute: 'size' },
        color: { attribute: 'color' },
        label: { attribute: 'label' },
        labelSize: LABEL_SIZE,
        labelColor: colors.ink,
        shape: { attribute: 'shape', defaultValue: 'ellipse' },
        labelPosition: 'below',
        labelBackgroundColor: haloFill(colors.halo),
        labelBackgroundPadding: 2,
        backdropColor: colors.selected,
        backdropPadding: 5,
      },
      edges: {
        size: { attribute: 'size' },
        color: { attribute: 'color' },
        dash: { attribute: 'dash' },
        gap: { attribute: 'gap' },
        parallelPath: 'curved',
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
      renderEdgeLabels: false,
      nodePickingPadding: PICK_PADDING,
      labelRenderedSizeThreshold: 5,
      minCameraRatio: 0.02,
      maxCameraRatio: 4,
    },
    nodeReducer(key, data, attributes, state) {
      const clear = clarity(attributes);
      if (clear < 1) return { ...data, opacity: clear, labelVisibility: 'hidden', label: '', backdropVisibility: 'hidden' };
      // 'visible' takes the label out of Sigma's own grid, which does not avoid
      // collisions. Sigma prepares the letters of a hidden label too, hence the empty text.
      const shown = labelsShown.get(key);
      const label = shown === undefined ? { labelVisibility: 'hidden' as const, label: '' } : { labelVisibility: 'visible' as const, labelPosition: shown.side, label: shown.text };
      if (focus.has(key)) return { ...data, ...label, backdropVisibility: selectedNodes.has(key) ? 'visible' : data.backdropVisibility ?? 'hidden' };
      if (state.isHovered) return { ...data, ...label, backdropVisibility: 'hidden' };
      if (focus.size > 0) return { ...data, opacity: FADED, labelVisibility: 'hidden', label: '', backdropVisibility: 'hidden' };
      return { ...data, ...label };
    },
    edgeReducer(key, data, _attrs, _state, _graphState, source) {
      const clear = edgeClarity(key);
      if (clear < 1) return { ...data, opacity: clear };
      const lit = selectedEdges.has(key) || source.extremities(key).some((end) => selectedNodes.has(end));
      if (lit) return { ...data, zIndex: 1 };
      if (focus.size > 0) return { ...data, opacity: FADED };
      return data;
    },
  });
  sigma.getCamera().setState({ ...view, angle: 0 });
  // Sigma schedules a frame after each change, and a step must draw none.
  let isQuiet = false, fitting: Promise<void> | null = null, isPainting = (): boolean => false;
  const scheduleRender = sigma.scheduleRender.bind(sigma);
  sigma.scheduleRender = () => (isQuiet ? sigma : scheduleRender());

  const dragLayer = nodeDragLayer(sigma, graph, droppedByKey, (id) => clarity(graph.getNodeAttributes(id)) >= 1);
  sigma.on('clickNode', ({ node }) => {
    if (dragLayer.ended() !== 'dragged') choose(node);
  });
  sigma.on('clickEdge', ({ edge }) => {
    const index = graph.getEdgeAttribute(edge, 'index');
    if (index >= 0 && edgeClarity(edge) >= 1) onSelect(index, 'edge');
  });
  sigma.on('clickStage', () => onSelect(null, 'background'));
  sigma.on('resize', () => {
    frame();
    // Whoever resized Sigma still uses this graph after this event, and onDirectionChange can destroy it.
    if (host.clientWidth > 0 && directionOf(host) !== direction) queueMicrotask(onDirectionChange);
  });
  sigma.on('enterNode', ({ node }) => {
    hovered = node;
    relabel();
  });
  sigma.on('leaveNode', ({ node }) => {
    if (hovered === node) hovered = null;
    relabel();
  });

  sigma.getCamera().on('updated', ({ ratio }) => {
    labelLimit = labelDepth(LABEL_DEPTH, ratio);
  });

  const badges = badgeLayer(container, () => graph.reduceNodes<Badge[]>((found, _id, attributes) => {
    if (attributes.badge <= 0) return found;
    found.push({ ...onScreen(attributes), count: attributes.badge, opacity: clarity(attributes) });
    return found;
  }, []));
  const locate = (index: number): Located | null => {
    const id = graph.findNode((_node, attributes) => attributes.index === index);
    return id === undefined ? null : onScreen(graph.getNodeAttributes(id));
  };
  const linker = connectLayer(container, connect, locate, placed);
  const testProbes = {
    labelBoxes: () => labelBoxes.map((box) => ({ ...box })),
    nodeAt: locate,
    nodePlaces: () => graph.mapNodes((_id, attributes) => ({ index: attributes.index, x: attributes.x, y: attributes.y })),
    edgeLabels: () => ({
      rendered: sigma.getSetting('renderEdgeLabels'),
      labelled: graph.filterEdges((_edge, attributes) => 'label' in attributes).length,
    }),
    depthLevels: () => {
      const levels = new Map<number, { depth: number; nodes: number; opacity: number; edges: number; edgeOpacity: number }>();
      const at = (depth: number) => {
        const level = levels.get(depth) ?? { depth, nodes: 0, opacity: 1, edges: 0, edgeOpacity: 1 };
        levels.set(depth, level);
        return level;
      };
      graph.forEachNode((id, attributes) => {
        const level = at(attributes.depth);
        level.nodes += 1;
        level.opacity = Math.min(level.opacity, sigma.getNodeDisplayData(id)?.opacity ?? 1);
      });
      graph.forEachEdge((id, _attributes, _source, _target, from, to) => {
        const level = at(Math.max(from.depth, to.depth));
        level.edges += 1;
        level.edgeOpacity = Math.min(level.edgeOpacity, sigma.getEdgeDisplayData(id)?.opacity ?? 1);
      });
      return [...levels.values()].sort((left, right) => left.depth - right.depth);
    },
  };
  sigma.on('afterRender', () => {
    relabel();
    badges.draw();
    linker.place();
  });

  const Observer = owner.defaultView?.ResizeObserver;
  const watcher = Observer ? new Observer(fitToSize) : null;
  watcher?.observe(container);

  const box = boxLayer(container, placed, choose, () => onSelect(null, 'background'), onBox, dragLayer);

  return {
    elements, layout, testProbes, fill, show,
    direction: () => direction,
    keepLayout() { direction = directionOf(host); },
    open() {
      // The user can move a node of the former graph until here.
      if (droppedByKey.size > 0) graph.forEachNode((id, { key, x, y }) => {
        const at = droppedByKey.get(key);
        if (at && (at.x !== x || at.y !== y)) graph.mergeNodeAttributes(id, at);
      });
      container.inert = false;
      container.classList.add('shown');
    },
    center(index: number) {
      const node = graph.findNode((_node, attributes) => attributes.index === index);
      const edge = node === undefined ? graph.findEdge((_edge, attributes) => attributes.index === index) : undefined;
      const ends = node !== undefined ? [node] : edge !== undefined ? graph.extremities(edge) : [];
      const shown = ends.flatMap((id) => sigma.getNodeDisplayData(id) ?? []);
      if (shown.length === 0) return;
      const middle = (axis: 'x' | 'y'): number => shown.reduce((sum, at) => sum + at[axis], 0) / shown.length;
      sigma.getCamera().setState({ x: middle('x'), y: middle('y') });
    },
    setBoxSelect(enabled: boolean) {
      box.enable(enabled);
    },
    setNodeDrag(enabled: boolean) {
      dragLayer.enable(enabled);
    },
    setConnect(source: number | null) {
      linker.setSource(source);
    },
    resize: fitToSize,
    zoom(kind: 'in' | 'out' | 'fit') {
      const camera = sigma.getCamera();
      if (kind === 'fit') {
        moved.reached = graph.reduceNodes((box, _id, attributes) => (droppedByKey.has(attributes.key) ? grown(box, attributes, attributes.size) : box), moved.reached ?? NO_EXTENT);
        frame();
        sigma.refresh({ partialGraph: {} });
        const move = camera.animate({ ...START_VIEW, angle: 0 }, { duration: 200 });
        fitting = move;
        void move.then(() => { if (fitting === move) fitting = null; });
      } else if (kind === 'in') void camera.zoomIn({ factor: 1.4, duration: 150 });
      else void camera.zoomOut({ factor: 1.4, duration: 150 });
    },
    // A drawing can end during the move to the whole graph, so the end of the move counts.
    view(): GraphView {
      if (fitting) return START_VIEW;
      const { x, y, ratio } = sigma.getCamera().getState();
      return { x, y, ratio };
    },
    setView(view: GraphView) {
      sigma.getCamera().setState({ x: view.x, y: view.y, ratio: view.ratio, angle: 0 });
    },
    destroy() {
      watcher?.disconnect();
      badges.remove();
      linker.remove();
      box.remove();
      container.remove();
      isQuiet = true;
      // An end during a painting would block the page until it is over.
      const end = (): void => { if (isPainting()) setTimeout(end, 50); else sigma.kill(); };
      end();
    },
  };

  function quietly(work: () => void): void {
    isQuiet = true;
    work();
    isQuiet = false;
  }

  // Without a `partialGraph`, Sigma computes every node and edge again.
  function render(): void {
    sigma.refresh({ partialGraph: {}, skipIndexation: true });
  }

  // The graph opens only when the graphics processor is done, because its use would block the page before that.
  function paint(): () => boolean {
    render();
    const gl = sigma.getWebGLContext(), sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    return () => sync !== null && gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED;
  }

  function fitToSize(): void {
    sigma.resize();
    render();
  }

  function* fill(grows: boolean): Generator<void, void> {
    positions = layoutPositions(elements, layout, direction);
    yield;
    sigma.resize();
    frame();
    // An empty graph already gives Sigma the places on the screen, which the labels need before the one large painting.
    quietly(render);
    let due = performance.now() + FIRST_FRAME_MS, frameStart: number | null = null, painted = 0;
    const add = function* <T>(items: readonly T[], one: (item: T) => void): Generator<void, void> {
      for (const some of batches(items)) {
        quietly(() => some.forEach(one));
        // Sigma would compute the ends of each new edge again, but no edge changes their look.
        sigma['stateManager'].clearDirtyTracking();
        yield;
        if (!grows || isPainting()) continue;
        const now = performance.now();
        if (frameStart !== null) {
          grows = now - painted <= SLOW_PAINT_MS;
          container.classList.toggle('shown', grows);
          due = now + Math.max(FIRST_FRAME_MS, (now - frameStart) * FRAME_REST);
          frameStart = null;
        }
        if (!grows || now < due) continue;
        frameStart = now;
        isPainting = paint();
        painted = performance.now();
        yield;
      }
    };
    yield* add(elements.nodes, ({ data }) => {
      if (graph.hasNode(data.id)) return;
      const home = homeOf(data.id);
      graph.addNode(data.id, {
        ...(droppedByKey.get(data.key) ?? home),
        size: data.size / 2,
        color: nodeColor(owner, data.color),
        label: data.label,
        shape: shapeName(data.shape),
        index: data.index,
        external: data.external ?? null,
        depth: data.depth ?? -1,
        degree: data.degree,
        badge: data.badge ?? 0,
        shownByExpansion: data.zone === 'expanded-child',
        key: data.key,
        home,
      });
      measure(data.label);
    });
    yield* add(elements.edges, ({ data }) => {
      if (graph.hasEdge(data.id) || !graph.hasNode(data.source) || !graph.hasNode(data.target)) return;
      graph.addEdgeWithKey(data.id, data.source, data.target, {
        size: 1.4,
        color: data.color,
        index: data.index ?? -1,
        ...DASH[data.kind],
      });
    });
    labelOrder = priorityOrder(graph);
    yield;
    quietly(() => relabel(true));
    isPainting = paint();
    shownLook = keyOf(look);
    do yield; while (isPainting());
  }

  function* show(next: GraphLook): Generator<void, void> {
    if (keyOf(next) === shownLook) return;
    shownLook = null;
    look = next;
    mark();
    for (const nodes of batches(graph.nodes())) {
      quietly(() => sigma.refresh({ partialGraph: { nodes }, schedule: true }));
      yield;
    }
    for (const edges of batches(graph.edges())) {
      quietly(() => sigma.refresh({ partialGraph: { edges }, schedule: true }));
      yield;
    }
    render();
    shownLook = keyOf(next);
  }

  function homeOf(id: string): Point {
    return layoutPlace(positions.get(id));
  }

  function choose(node: string): void {
    if (clarity(graph.getNodeAttributes(node)) < 1) return;
    const external = graph.getNodeAttribute(node, 'external');
    if (external !== null) {
      onSelect(null, 'node', external);
      return;
    }
    const index = graph.getNodeAttribute(node, 'index');
    if (index >= 0) onSelect(index, 'node');
  }

  function relabel(areNodesNew = false): void {
    const { width, height } = sigma.getDimensions();
    const origin = sigma.graphToViewport({ x: 0, y: 0 });
    const unitX = sigma.graphToViewport({ x: 1, y: 0 });
    const unitY = sigma.graphToViewport({ x: 0, y: 1 });
    const scale = Math.abs(unitX.x - origin.x);
    const candidates: LabelCandidate[] = [];
    const offer = (id: string): void => {
      const attributes = graph.getNodeAttributes(id);
      if (attributes.label === '' || clarity(attributes) < 1) return;
      const x = origin.x + attributes.x * (unitX.x - origin.x) + attributes.y * (unitY.x - origin.x);
      const y = origin.y + attributes.x * (unitX.y - origin.y) + attributes.y * (unitY.y - origin.y);
      const radius = attributes.size * scale;
      if (y + radius < -LABEL_SIZE * 2 || y - radius > height || x < -LABEL_REACH || x > width + LABEL_REACH) return;
      const labelWidth = measure(attributes.label);
      if (x + labelWidth / 2 < 0 || x - labelWidth / 2 > width) return;
      candidates.push({ id, x, y, radius, width: labelWidth });
    };
    const special = new Set<string>();
    const first = (ids: Iterable<string>): void => {
      for (const id of ids) {
        if (special.has(id) || !graph.hasNode(id)) continue;
        special.add(id);
        offer(id);
      }
    };
    first(selectedNodes);
    if (hovered !== null) first([hovered]);
    first(labelOrder.filter((id) => focus.has(id)));
    if (focus.size === 0) {
      for (const id of labelOrder) {
        if (!special.has(id) && graph.getNodeAttribute(id, 'depth') <= labelLimit) offer(id);
      }
    }
    labelBoxes = chooseLabels(candidates, { left: STAGE_INSET_LEFT + LABEL_EDGE, right: width - LABEL_EDGE });
    const next = new Map(labelBoxes.map((box): [string, ShownLabel] => [box.id, { side: box.side, text: shorten(graph.getNodeAttribute(box.id, 'label'), box.width) }]));
    const changed = [...next].filter(([id, shown]) => {
      const before = labelsShown.get(id);
      return before?.side !== shown.side || before.text !== shown.text;
    }).map(([id]) => id);
    for (const id of labelsShown.keys()) {
      if (!next.has(id) && graph.hasNode(id)) changed.push(id);
    }
    labelsShown = next;
    if (changed.length > 0) sigma.scheduleRefresh({ partialGraph: { nodes: changed }, skipIndexation: !areNodesNew });
  }

  // Reads `elements`, because `graph` has no nodes at the first call.
  function mark(): void {
    const indexes = new Set(look.picked);
    selectedNodes = new Set(elements.nodes.flatMap(({ data }) => (indexes.has(data.index) ? [data.id] : [])));
    selectedEdges = new Set();
    focus = new Set(selectedNodes);
    for (const { data: { id, index, source, target } } of elements.edges) {
      const isSelected = indexes.has(index ?? -1);
      if (isSelected) selectedEdges.add(id);
      if (isSelected || selectedNodes.has(source)) focus.add(target);
      if (isSelected || selectedNodes.has(target)) focus.add(source);
    }
  }

  function onScreen(attributes: NodeAttributes): Located {
    const at = sigma.graphToViewport({ x: attributes.x, y: attributes.y });
    const edge = sigma.graphToViewport({ x: attributes.x + attributes.size, y: attributes.y });
    return { x: at.x, y: at.y, radius: Math.abs(edge.x - at.x) };
  }

  function placed(): PlacedNode[] {
    return graph.filterNodes((_id, attributes) => clarity(attributes) >= 1).map((id) => ({ id, index: graph.getNodeAttribute(id, 'index'), ...onScreen(graph.getNodeAttributes(id)) }));
  }

  function frame(): void {
    const { width, height } = sigma.getDimensions();
    const fullWidth = Math.max(1, width - STAGE_PADDING * 2);
    const innerWidth = Math.max(1, fullWidth - STAGE_INSET_LEFT);
    const innerHeight = Math.max(1, height - STAGE_PADDING * 2);
    const { left, right, top, bottom } = elements.nodes.reduce((box, { data }) => grown(box, homeOf(data.id), data.size / 2), moved.reached ?? NO_EXTENT);
    if (!Number.isFinite(left) || !Number.isFinite(top)) {
      sigma.setCustomBBox(null);
      return;
    }
    const scale = Math.max(1, (right - left) / innerWidth, (top - bottom) / innerHeight);
    const start = left - STAGE_INSET_LEFT * scale;
    sigma.setCustomBBox({ x: [start, start + fullWidth * scale], y: [top - innerHeight * scale, top] });
  }
}

const isSameView = (a: GraphView, b: GraphView | undefined): boolean => a.x === b?.x && a.y === b.y && a.ratio === b.ratio;
const keyOf = ({ picked, fade }: GraphLook): string => `${fade} ${picked.join()}`;

type Stage = ReturnType<typeof stageOf>;

export const attachSigma: GraphAttach = (container, ...hooks): GraphBinding => {
  const moved: Moved = { droppedByKey: new Map(), reached: null }, [, , onDepthWheel] = hooks;
  let shown: Stage | null = null, pending: { stage: Stage; steps: Generator<void, void>; from: GraphView | undefined } | null = null;
  const isFor = (stage: Stage | undefined | null, elements: GraphElements, layout: string): boolean => stage?.elements === elements && stage.layout === layout && stage.direction() === directionOf(container);
  const cancel = (): void => {
    pending?.stage.destroy();
    pending = null;
  };

  const onWheel = (event: WheelEvent): void => {
    if (!event.altKey || event.deltaY === 0) return;
    event.preventDefault();
    event.stopPropagation();
    onDepthWheel(event.deltaY < 0 ? 1 : -1);
  };
  container.addEventListener('wheel', onWheel, { capture: true, passive: false });

  return {
    *draw(elements, layout, look, { view, grows }) {
      if (isFor(shown, elements, layout)) return cancel();
      if (!isFor(pending?.stage, elements, layout)) {
        cancel();
        const stage = stageOf(container, elements, layout, look, view ?? (shown?.layout === layout ? shown.view() : START_VIEW), moved, hooks);
        pending = { stage, steps: stage.fill(grows), from: shown?.view() };
      }
      const { stage, steps, from } = pending!;
      while (!steps.next().done) yield;
      pending = null;
      // The user can move the former graph until here.
      const now = shown?.view();
      if (now && shown?.layout === layout && !isSameView(now, from)) stage.setView(now);
      shown?.destroy();
      shown = stage;
      stage.open();
      for (const [name, value] of Object.entries(stage.testProbes)) Object.defineProperty(container, name, { value, configurable: true });
    },
    cancel() {
      cancel();
      // Otherwise the next draw would replace the former graph if the screen has turned.
      shown?.keepLayout();
    },
    *show(look) { if (shown) yield* shown.show(look); },
    center: (index) => shown?.center(index),
    setBoxSelect: (enabled) => shown?.setBoxSelect(enabled),
    setNodeDrag: (enabled) => shown?.setNodeDrag(enabled),
    setConnect: (source) => shown?.setConnect(source),
    resize: () => shown?.resize(),
    zoom: (kind) => shown?.zoom(kind),
    view: () => shown?.view() ?? START_VIEW,
    setView: (view) => shown?.setView(view),
    destroy() {
      container.removeEventListener('wheel', onWheel, { capture: true });
      cancel();
      shown?.destroy();
    },
  };
};

function stageColor(container: HTMLElement): string {
  const view = container.ownerDocument.defaultView;
  const panel = view?.getComputedStyle(container).getPropertyValue('--panel').trim() ?? '';
  return /^#[0-9a-f]{6}$/i.test(panel) ? panel : HALO_COLOR;
}

function directionOf(container: HTMLElement): FlowDirection {
  return flowDirection(container.clientWidth, container.clientHeight);
}

const LABEL_REACH = 600;

function priorityOrder(graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes>): string[] {
  return graph.mapNodes((id, attributes) => ({ id, depth: Math.max(0, attributes.depth), degree: attributes.degree })).sort(comparePriority).map((entry) => entry.id);
}

// Measures label text in the font Sigma draws it in.
function textMeasure(container: HTMLElement): (label: string) => number {
  const context = container.ownerDocument.createElement('canvas').getContext('2d');
  if (context) context.font = `${LABEL_SIZE}px sans-serif`;
  const known = new Map<string, number>();
  return (label) => {
    const cached = known.get(label);
    if (cached !== undefined) return cached;
    const width = Math.min(LABEL_REACH, context ? context.measureText(label).width : label.length * LABEL_SIZE * 0.6);
    known.set(label, width);
    return width;
  };
}

interface ShownLabel {
  side: LabelSide;
  text: string;
}

const SHORTEN_STEP = 8;

function labelShortener(measure: (label: string) => number): (label: string, width: number) => string {
  const known = new Map<string, string>();
  return (label, width) => {
    if (measure(label) <= width) return label;
    const room = Math.floor(width / SHORTEN_STEP) * SHORTEN_STEP;
    const key = `${room}\n${label}`;
    const cached = known.get(key);
    if (cached !== undefined) return cached;
    const letters = [...label];
    const cut = (kept: number): string => `${letters.slice(0, Math.ceil(kept / 2)).join('')}…${letters.slice(letters.length - Math.floor(kept / 2)).join('')}`;
    let low = 0;
    let high = letters.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (measure(cut(middle)) <= room) low = middle;
      else high = middle - 1;
    }
    const short = cut(low);
    known.set(key, short);
    return short;
  };
}

interface Badge extends Point {
  radius: number;
  count: number;
  opacity: number;
}

function badgeLayer(container: HTMLElement, badges: () => Badge[]): { draw(): void; remove(): void } {
  const owner = container.ownerDocument;
  const colors = graphColors(owner);
  const canvas = owner.createElement('canvas');
  canvas.className = 'badge-layer';
  container.append(canvas);
  return {
    draw() {
      const context = canvas.getContext('2d');
      if (!context) return;
      const scale = owner.defaultView?.devicePixelRatio ?? 1;
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, width, height);
      context.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      for (const badge of badges()) {
        context.globalAlpha = badge.opacity;
        if (badge.radius < BADGE_MIN_RADIUS) {
          context.fillStyle = colors.badge;
          context.beginPath();
          context.arc(badge.x + badge.radius + 2, badge.y - badge.radius - 2, 2.5, 0, Math.PI * 2);
          context.fill();
          continue;
        }
        const label = `+${badge.count}`;
        const wide = Math.max(16, context.measureText(label).width + 8);
        const x = badge.x + badge.radius * 0.7 + wide / 2 - 4;
        const y = badge.y - badge.radius * 0.7 - 3;
        context.fillStyle = colors.badge;
        context.beginPath();
        context.roundRect(x - wide / 2, y - 7, wide, 14, 7);
        context.fill();
        context.fillStyle = colors.badgeInk;
        context.fillText(label, x, y + 0.5);
      }
      context.globalAlpha = 1;
    },
    remove() {
      canvas.remove();
    },
  };
}

interface Located extends Point {
  radius: number;
}

interface NodeDragLayer {
  enable(on: boolean): void;
  press(id: string, at: Point): void;
  carry(to: Point): void;
  held(): boolean;
  release(): DragEnd;
  ended(): DragEnd;
}

function nodeDragLayer(
  sigma: Sigma<NodeAttributes, EdgeAttributes>,
  graph: MultiDirectedGraph<NodeAttributes, EdgeAttributes>,
  droppedByKey: Map<string, Point>,
  grabbable: (id: string) => boolean,
): NodeDragLayer {
  const drag = nodeDrag((at) => sigma.viewportToGraph(at));
  let on = false;
  const press = (id: string, at: Point): void => {
    if (!on || !grabbable(id)) return;
    const { x, y } = graph.getNodeAttributes(id);
    drag.press(id, at, { x, y });
  };
  const carry = (to: Point): void => {
    const step = drag.move(to);
    if (!step) return;
    droppedByKey.set(graph.getNodeAttribute(step.id, 'key'), step.at);
    graph.mergeNodeAttributes(step.id, step.at);
  };
  const down = (event: MouseCoords, node?: string): void => {
    drag.release();
    if (node !== undefined && isDragPress(event.original)) press(node, event);
  };
  sigma.on('downNode', ({ node, event }) => down(event, node));
  sigma.on('downStage', ({ event }) => down(event));
  sigma.on('moveBody', ({ event }) => {
    if (!drag.held()) return;
    event.preventSigmaDefault();
    carry(event);
  });
  sigma.on('upNode', () => drag.release());
  sigma.on('upEdge', () => drag.release());
  sigma.on('upStage', () => drag.release());
  return {
    enable(next) {
      on = next;
      if (!next) drag.release();
    },
    press,
    carry,
    held: drag.held,
    release: drag.release,
    ended: drag.ended,
  };
}

function connectLayer(
  container: HTMLElement,
  hooks: ConnectHooks,
  locate: (index: number) => Located | null,
  placed: () => PlacedNode[],
): { setSource(index: number | null): void; place(): void; remove(): void } {
  const owner = container.ownerDocument;
  const handle = owner.createElement('button');
  handle.type = 'button';
  handle.className = 'connect-handle';
  handle.dataset['role'] = 'connect-handle';
  handle.hidden = true;
  const layer = owner.createElement('div');
  layer.className = 'connect-layer';
  layer.dataset['role'] = 'connect-layer';
  layer.hidden = true;
  const svg = owner.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'connect-line');
  const line = owner.createElementNS(SVG_NS, 'line');
  svg.append(line);
  const ring = owner.createElement('div');
  ring.className = 'connect-ring';
  ring.dataset['role'] = 'connect-ring';
  ring.hidden = true;
  const note = owner.createElement('div');
  note.className = 'connect-note';
  note.hidden = true;
  layer.append(svg, ring, note);
  container.append(layer, handle);
  let source: number | null = null;
  let pending = false;
  let pressed: Point | null = null;

  const pointOf = (event: MouseEvent): Point => {
    const bounds = container.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  const targetAt = (at: Point): PlacedNode | undefined => nearestNode(placed().filter((node) => node.index >= 0 && node.index !== source), at);
  const stop = (): void => {
    pending = false;
    pressed = null;
    layer.hidden = true;
    ring.hidden = true;
    note.hidden = true;
    handle.removeAttribute('data-pending');
    owner.removeEventListener('keydown', onKey, true);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    stop();
  };
  const start = (): void => {
    pending = true;
    layer.hidden = false;
    handle.setAttribute('data-pending', 'true');
    owner.addEventListener('keydown', onKey, true);
  };
  const track = (at: Point): void => {
    const from = source === null ? null : locate(source);
    if (!from) return;
    line.setAttribute('x1', String(from.x));
    line.setAttribute('y1', String(from.y));
    line.setAttribute('x2', String(at.x));
    line.setAttribute('y2', String(at.y));
    const target = targetAt(at);
    ring.hidden = target === undefined;
    note.hidden = true;
    if (!target || source === null) return;
    const legal = hooks.probe(source, target.index);
    const size = Math.max(14, (locate(target.index)?.radius ?? 0) + 8);
    ring.dataset['state'] = legal ? 'legal' : 'illegal';
    ring.style.left = `${target.x - size}px`;
    ring.style.top = `${target.y - size}px`;
    ring.style.width = `${size * 2}px`;
    ring.style.height = `${size * 2}px`;
    if (legal) return;
    note.hidden = false;
    note.textContent = hooks.label('cannotConnect');
    note.style.left = `${target.x + size + 4}px`;
    note.style.top = `${target.y - 10}px`;
  };
  const finish = (at: Point): void => {
    const from = source;
    const target = targetAt(at);
    stop();
    if (from === null || !target || !hooks.probe(from, target.index)) return;
    hooks.complete(from, target.index, at);
  };

  handle.addEventListener('pointerdown', (event) => {
    if (source === null || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (pending) {
      stop();
      return;
    }
    pressed = pointOf(event);
    handle.setPointerCapture(event.pointerId);
    start();
    track(pressed);
  });
  // It comes only without a pointerdown, which cancels it. WebKit sends none for the first press after a drag from the palette.
  handle.addEventListener('mousedown', (event) => {
    if (source === null || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (pending) {
      stop();
      return;
    }
    start();
    track(pointOf(event));
  });
  handle.addEventListener('pointermove', (event) => {
    if (pending && pressed) track(pointOf(event));
  });
  handle.addEventListener('pointerup', (event) => {
    if (!pending || !pressed) return;
    const at = pointOf(event);
    const from = pressed;
    pressed = null;
    if (!isClick(from, at)) finish(at);
  });
  handle.addEventListener('pointercancel', stop);
  layer.addEventListener('pointermove', (event) => {
    if (pending && !pressed) track(pointOf(event));
  });
  layer.addEventListener('pointerup', (event) => {
    if (pending && !pressed) finish(pointOf(event));
  });

  const place = (): void => {
    const at = source === null ? null : locate(source);
    handle.hidden = at === null;
    if (!at) {
      if (pending) stop();
      return;
    }
    const label = hooks.label('connect');
    handle.title = label;
    handle.setAttribute('aria-label', label);
    handle.style.left = `${at.x + Math.max(8, at.radius * 0.75)}px`;
    handle.style.top = `${at.y - Math.max(8, at.radius * 0.75) - 22}px`;
  };

  return {
    setSource(index) {
      if (index !== source && pending) stop();
      source = index;
      place();
    },
    place,
    remove() {
      stop();
      layer.remove();
      handle.remove();
    },
  };
}

function boxLayer(
  container: HTMLElement,
  placed: () => PlacedNode[],
  onNode: (id: string) => void,
  onCanvas: () => void,
  onBox: (indexes: number[]) => void,
  drag: Pick<NodeDragLayer, 'press' | 'carry' | 'held' | 'release'>,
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
    const node = nodeUnder(placed(), start);
    if (node) drag.press(node.id, start);
  });
  layer.addEventListener('pointermove', (event) => {
    if (!start) return;
    const now = at(event);
    if (drag.held()) {
      drag.carry(now);
      return;
    }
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
    if (drag.release() === 'dragged') return;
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
    drag.release();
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
