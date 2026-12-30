// The graph of the page: its questions, what the user does in it, and what stands around it. What a step of undo keeps is in View of page-state.ts.
import { depthSlider } from './depth-control.ts';
import type { GraphAttach, GraphBinding, GraphLook, GraphSelectOrigin, GraphView } from './graph-binding.ts';
import { renderBreadcrumb, renderEmpty, renderLegend, renderPopup, renderScope, type EmptyReason } from './graph-chrome.ts';
import { text } from './i18n.ts';
import { layoutEngine } from './layout.ts';
import { NO_NODE_ACTIONS, NO_RELATED, nodeActionsKey, type NodeActions } from './node-actions.ts';
import type { EditsPart } from './edits-part.ts';
import type { PageContext } from './page-context.ts';
import { adopted, chosen, NO_NEIGHBORS, START_DEPTH, type View } from './page-state.ts';
import { lastAnswer, questions } from './questions.ts';
import { popupOpen } from './screen.ts';
import type { GraphHosts } from './shell.ts';
import { isReadOnly, primaryType } from '../model/classify.ts';
import { collapseAt, expandMore, NO_EXPANSION, startLimitOf, withoutFadingNodes, type Expansion, type ExpansionLink } from '../model/depth.ts';
import { draws, type GraphElements, type GraphStyle } from '../model/presentation.ts';
import { objectMatches } from '../model/query.ts';
import { displayName, nodeLabel, type TabId } from '../model/tabs.ts';
import { askGraph, detailsOf, drawsElement, elementAt, inlineObjectsOf, matchesOf, neighborsOf, pinsFor, popupOf, type DrawnGraph } from '../kernel/index.ts';

// The way back to the table from the graph of a package, and the graph that was behind that table.
interface TableReturn { to: string | null; tab: TabId; version: number; view: GraphView | null; backView: GraphView | null; graphState: Partial<View> }

interface Drawing { graph: DrawnGraph; matching: number; inline: number }

const startState = (scope: string | null, selected: number | null) => ({ ...START_DEPTH, ...adopted(selected), scope }) satisfies Partial<View>;

export function graphPart(hosts: GraphHosts, attach: GraphAttach, page: PageContext, editor: Pick<EditsPart, 'connect' | 'connectSource'>, turn: (() => Promise<void>) | undefined) {
  const { side, state, user, drawing } = page;
  const { view } = state, question = questions(turn), looks = questions(turn);
  const levelsOf = lastAnswer<readonly number[]>(), matchingOf = lastAnswer<number>(), inlineOf = lastAnswer<number>(), graphOf = lastAnswer<DrawnGraph>();
  let binding: GraphBinding | null = null, hasFailed = false, isDrawing = false;
  let savedView: GraphView | null = null, pendingView: GraphView | null = null, tableReturn: TableReturn | null = null;
  let boxSelect = false;
  let levels: readonly number[] = [];
  let drawn: GraphElements = { nodes: [], edges: [] }, drawnScope: string | null = null, counts = '', popupKey = '', drawnVersion = 0;
  // What the next drawing takes out of the selection if it does not draw it.
  let check: 'selection' | 'picked' | null = null;
  let afterDrawn: (() => void)[] = [];
  let wayBack: (() => boolean) | null = null;
  let canceledQuestion: readonly unknown[] | null = null;

  // A long question about an edited document leaves the former graph on the screen, and its nodes can be gone.
  const isCurrent = (): boolean => drawnVersion === side.facts().version;
  const ifCurrent = <A extends unknown[]>(action: (...args: A) => void) => (...args: A): void => { if (isCurrent()) action(...args); };

  const center = (): number | null => view().breadcrumb.at(-1) ?? null;
  const setPopup = (popup: 'none' | 'element' | 'external'): void => page.send({ type: 'popup', popup });
  // An element that stays selected keeps its row.
  const choose = (node: number | null) => ({ ...chosen(node), ...(node === view().selected && { selectedRow: view().selectedRow }) });
  const clearSelection = (): void => {
    state.show(chosen(null));
    setPopup('none');
  };

  const depth = depthSlider({
    state: view,
    lang: page.lang,
    max: () => Math.max(0, levels.length - 1),
    centerOf: center,
    choose: (limit, isStep) => {
      (isStep ? state.change : state.show)({ depthLimit: limit, expansion: NO_EXPANSION, toPin: [] });
      check = 'selection';
      page.render();
    },
    render: page.render,
    setFade: showLook,
  });
  depth.place(hosts.depthHost);

  function* withPins(expansion: Expansion, nodes: readonly number[]): Generator<void, Expansion> {
    const { depthLimit } = view(), scope = state.scope();
    for (const node of depthLimit === null ? [] : nodes) {
      const pins = yield* pinsFor(side, { scope, depth: depthLimit, expansion }, node);
      if (pins.length > 0) expansion = { counts: expansion.counts, pinned: new Set([...expansion.pinned, ...pins]) };
      yield;
    }
    return expansion;
  }

  // Asks for the depths of the scope, and gives the view the limit and the pins that wait for them.
  function* settleDepth(): Generator<void, void> {
    const scope = state.scope();
    levels = yield* levelsOf([side.facts().made, scope], function* () { return (yield* askGraph(side, { scope, depth: 0, most: 0 })).levels; });
    const { depthAuto, selected } = view();
    if (depthAuto) state.show({ depthAuto: false, depthLimit: startLimitOf(levels), toPin: selected === null ? [] : [selected] });
    const { depthLimit, expansion, toPin } = view(), pinned = yield* withPins(expansion, toPin);
    state.show({ expansion: pinned, toPin: [], depthLimit: depthLimit !== null && depthLimit >= levels.length - 1 ? null : depthLimit });
  }

  const layoutOf = (): string => (center() === null ? view().layout : 'neighbors');

  function* drawingOf(): Generator<void, Drawing> {
    const { made } = side.facts(), scope = state.scope(), { graphStyle: style, query, type } = view(), at = center();
    // The full graph has a node for each element.
    const matching = query.trim() === '' && type === '' ? page.elementCount() : yield* matchingOf([made, query, type], function* () { return (yield* matchesOf(side, { style: 'full', query, type })).length; });
    yield* settleDepth();
    const inline = yield* inlineOf([made], () => inlineObjectsOf(side, { scope }));
    const fade = depth.fade(), { expansion } = view();
    const graph = yield* graphOf([made, at, ...(at === null ? [scope, style, query, type, fade, expansion] : [])], function* () {
      return at === null ? yield* askGraph(side, { style, scope, query, type, depth: fade, expansion }) : neighborsOf(side, at);
    });
    yield* drawBinding(graph.elements, layoutOf());
    return { graph, matching, inline };
  }

  const lookOf = (fade = depth.fade()): GraphLook => ({ picked: view().picked, fade: center() === null ? fade : null });
  function showLook(fade?: number | null): void {
    if (binding) looks.ask(binding.show(lookOf(fade)), () => {}, dropBinding);
  }

  function dropBinding(): void {
    hasFailed = true;
    try {
      binding?.destroy();
    } catch {
      // It is replaced by a new one.
    }
    binding = null;
    hosts.graphHost.replaceChildren();
  }

  function* drawBinding(elements: GraphElements, layout: string): Generator<void, void> {
    try {
      binding ??= attach(hosts.graphHost, ifCurrent(pick), ifCurrent(applyBox), depth.step, { ...editor.connect, probe: (source, target) => isCurrent() && editor.connect.probe(source, target), complete: ifCurrent(editor.connect.complete) }, page.render);
      // After an edit the former graph is nearly right, so it stays in view.
      yield* binding.draw(elements, layout, lookOf(), { view: pendingView, grows: wayBack === null || isCurrent() });
      hasFailed = false;
    } catch {
      dropBinding();
    }
  }

  function setUpBinding(): void {
    if (!binding) return;
    try {
      binding.setBoxSelect(boxSelect);
      binding.setNodeDrag(page.screen().mode.kind === 'edit');
      binding.setConnect(editor.connectSource());
      if (pendingView) binding.setView(pendingView);
      pendingView = null;
    } catch {
      dropBinding();
    }
    showLook();
  }

  // The graph style and the depth can take the selected element out of the graph.
  function keepDrawn(elements: GraphElements): void {
    const { selected, externalId, picked } = view();
    if (check === 'picked') {
      const nodes = new Set(elements.nodes.map(({ data }) => data.index));
      state.show({ picked: picked.filter((node) => nodes.has(node)) });
    } else if (check === 'selection' && center() === null) {
      if (externalId !== null ? elements.nodes.some(({ data }) => data.external === externalId) : selected === null || elements.nodes.some(({ data }) => data.index === selected)) return;
      if (selected !== null && draws(elements, selected)) setPopup('none');
      else clearSelection();
    }
  }

  function emptyReason(elements: GraphElements): EmptyReason | null {
    if (page.elementCount() === 0) return { kind: 'document' };
    if (elements.nodes.length > 0 || center() !== null) return null;
    const filter = [view().query.trim(), view().type].filter((part) => part !== '').join(' · ');
    return filter === '' ? null : { kind: 'filter', filter };
  }

  function countsLine(shown: GraphElements, matching: number, inline: number, isReplaced: boolean): string {
    const lang = page.lang(), { depthLimit } = view(), nodes = shown.nodes.length, total = levels.reduce((sum, count) => sum + count, 0);
    return [
      text(lang, 'counts', { nodes, edges: shown.edges.length }),
      text(lang, 'showing', { shown: matching, total: page.elementCount() }),
      ...(depth.active() && depthLimit !== null && nodes < total ? [text(lang, 'depthCount', { shown: nodes, total, depth: depthLimit })] : []),
      ...(isReplaced ? [text(lang, 'layoutReplaced')] : []),
      ...(inline > 0 ? [text(lang, 'inlineNotice', { count: inline })] : []),
      ...(hasFailed ? [text(lang, 'graphFailed')] : []),
    ].join(' · ');
  }

  function actions(): NodeActions {
    const { selected } = view(), data = selected === null ? undefined : drawn.nodes.find((node) => node.data.index === selected)?.data;
    return data && page.screen().page.kind === 'graph' ? { count: data.collapsed ?? 0, links: data.collapsedBy ?? [], expanded: data.expanded === true } : NO_NODE_ACTIONS;
  }

  function drawPopup(): void {
    const { selected, externalId } = view(), lang = page.lang(), mode = page.screen().mode.kind, isOpen = popupOpen(page.screen()), now = actions();
    const key = JSON.stringify([side.facts().version, selected, externalId, lang, mode, isOpen, nodeActionsKey(now)]);
    if (key === popupKey) return;
    popupKey = key;
    const isElement = isOpen && selected !== null;
    renderPopup(hosts.popupHost, isElement ? popupOf(side, selected) : null, selected, isOpen, externalId, now, isElement ? detailsOf(side, selected, null).related : NO_RELATED, lang, {
      close: drawing(closePopup),
      openNeighbors: ifCurrent(drawing(openNeighbors)),
      ...(page.screen().views === 'both' && { table: user(showInTable) }),
      ...(page.screen().views === 'both' && isElement && page.isPackage(selected) && { packages: user(() => page.showInPackages(selected)) }),
      expand: drawing(expand),
      collapse: drawing(collapse),
      related: ifCurrent(page.goTo),
      ...(mode !== 'viewOnly' && !(isElement && isReadOnly(elementAt(side, selected))) && { edit: page.editSelected }),
    });
  }

  function place({ graph, matching, inline }: Drawing): void {
    const lang = page.lang(), at = center();
    isDrawing = false;
    drawnVersion = side.facts().version;
    drawn = withoutFadingNodes(graph.elements);
    keepDrawn(drawn);
    check = null;
    depth.update();
    renderLegend(hosts.legendHost, drawn, at === null ? graph.types : null, lang, at === null ? view().type : null, user((type) => state.change({ type: view().type === type ? '' : type })));
    renderEmpty(hosts.emptyHost, emptyReason(drawn), lang, user(() => state.change({ query: '', type: '' })));
    setUpBinding();
    drawPopup();
    counts = countsLine(drawn, matching, inline, layoutEngine(layoutOf(), graph.elements) === 'columns');
    const tasks = afterDrawn;
    afterDrawn = [];
    for (const task of tasks) task();
    const back = state.wayBack(), keepAnswer = graphOf.keep(), views = [savedView, tableReturn] as const;
    wayBack = () => {
      if (!back()) return false;
      keepAnswer();
      [savedView, tableReturn] = views;
      return true;
    };
  }

  const asked = (): readonly unknown[] => {
    const { scope, graphStyle, query, type, layout, depthLimit, expansion, breadcrumb } = view();
    return [side.facts().version, scope, graphStyle, query, type, layout, depthLimit, expansion, breadcrumb];
  };

  function cancel(): void {
    question.drop();
    binding?.cancel();
    isDrawing = false;
    afterDrawn = [];
    check = pendingView = null;
    depth.forget();
    page.report(null);
    const goBack = wayBack;
    wayBack = null;
    // After an edit there is no way back, because the shown graph is of the former document.
    if (goBack?.()) return;
    canceledQuestion = asked();
    counts = '';
    hosts.legendHost.replaceChildren();
    pendingView = binding?.view() ?? null;
    binding?.destroy();
    binding = null;
  }

  // The answer can come at once, in the drawing that asks, or after it.
  function ask(): void {
    let isLater = false;
    isDrawing = true;
    question.ask(drawingOf(), (answer) => (isLater ? page.drawLater(() => place(answer)) : place(answer)));
    isLater = true;
  }

  function draw(): void {
    question.drop();
    looks.drop();
    const { scope } = view(), scopeNode = state.scope();
    if (tableReturn && tableReturn.to !== scope) tableReturn = null;
    if (scope !== drawnScope) depth.forget();
    drawnScope = scope;
    renderScope(hosts.scopeHost, scopeNode === null ? null : displayName(elementAt(side, scopeNode)), page.lang(), drawing(() => state.setScope(null)), tableReturn ? user(returnToTable) : null);
    renderBreadcrumb(hosts.breadcrumbHost, view().breadcrumb.map((node) => nodeLabel(elementAt(side, node))), page.lang(), drawing(leaveTo));
    isDrawing = false;
    if (page.screen().page.kind !== 'graph') {
      afterDrawn = [];
      canceledQuestion = null;
      return;
    }
    if (canceledQuestion !== null && asked().every((part, at) => part === canceledQuestion?.[at])) {
      return renderEmpty(hosts.emptyHost, { kind: 'stopped' }, page.lang(), drawing(() => { canceledQuestion = null; }));
    }
    canceledQuestion = null;
    ask();
    // The user can select a node of the former graph until the new one is complete.
    if (isDrawing && isCurrent()) {
      drawPopup();
      showLook();
    }
  }

  function closePopup(): void {
    setPopup('none');
    state.show({ externalId: null });
  }

  function select(node: number | null, origin: GraphSelectOrigin, externalId?: string): void {
    page.report(null);
    if (externalId) {
      state.show({ ...chosen(null), externalId });
      return setPopup('external');
    }
    if (origin === 'background' || node === null) return clearSelection();
    if (origin === 'node' && boxSelect) {
      const before = view().picked, picked = before.includes(node) ? before.filter((other) => other !== node) : [...before, node].sort((a, b) => a - b);
      const selected = picked.includes(node) ? node : picked[0] ?? null;
      state.show({ ...chosen(selected), picked });
      return setPopup(selected === null ? 'none' : 'element');
    }
    state.show(chosen(node));
    setPopup(origin === 'edge' ? 'none' : 'element');
  }

  function pick(node: number | null, origin: GraphSelectOrigin, externalId?: string): void {
    (origin === 'node' && boxSelect ? drawing : user)(select)(node, origin, externalId);
  }

  function applyBox(nodes: number[]): void {
    page.report(null);
    const picked = [...new Set(nodes)].filter((node) => node >= 0).sort((a, b) => a - b), { selected } = view();
    const isKept = selected !== null && picked.includes(selected);
    state.show({ picked, externalId: null, ...(!isKept && { selected: picked[0] ?? null, selectedRow: null }) });
    if (!isKept) setPopup('none');
    page.render();
  }

  function openNeighbors(node: number): void {
    const { breadcrumb, selected } = view(), known = breadcrumb.indexOf(node);
    if (breadcrumb.length === 0) savedView = binding?.view() ?? null;
    (center() === node ? state.show : state.change)({
      ...(breadcrumb.length === 0 && { savedSelection: selected }),
      ...choose(node),
      breadcrumb: known >= 0 ? breadcrumb.slice(0, known + 1) : [...breadcrumb, node],
    });
    setPopup('element');
  }

  function leaveTo(level: number): void {
    const { breadcrumb, savedSelection } = view();
    if (level >= breadcrumb.length) return;
    const left = breadcrumb.slice(0, Math.max(0, level)), next = left.at(-1);
    state.change({ breadcrumb: left, ...(next === undefined ? { ...choose(savedSelection), savedSelection: null } : choose(next)) });
    setPopup(next === undefined ? page.popupOfSelection() : 'element');
    if (next !== undefined) return;
    pendingView = savedView;
    savedView = null;
  }

  function expand(node: number, link: ExpansionLink | null): void {
    state.change({ expansion: expandMore(view().expansion, `n${node}`, link ?? undefined) });
  }

  function collapse(node: number): void {
    state.change({ expansion: collapseAt(view().expansion, `n${node}`) });
    check = 'picked';
  }

  function openPackageGraph(node: number): void {
    const graphState = view(), camera = pendingView ?? binding?.view() ?? null, scope = state.idOf(node);
    pendingView = null;
    tableReturn = { to: scope, tab: page.screen().tab, version: side.facts().version, view: camera, backView: savedView, graphState };
    state.change(startState(scope, node));
    page.report(null);
    page.showView('graph', 'none');
  }

  // Gives back the graph that was behind the table. False if the user has left the scope of the package.
  function leavePackageGraph(keepsSelection: boolean): boolean {
    const saved = tableReturn;
    tableReturn = null;
    if (!saved || saved.to !== view().scope) return false;
    const { selected, picked, externalId, query, type, graphStyle, layout } = view(), isSame = saved.version === side.facts().version;
    if (isSame) savedView = saved.backView;
    state.change({ ...(isSame ? saved.graphState : startState(saved.graphState.scope ?? null, null)), query, type, graphStyle, layout, selectedRow: null, ...(keepsSelection && { selected, picked, externalId }) });
    depth.forget();
    page.report(null);
    pendingView = saved.view;
    return true;
  }

  function returnToTable(): void {
    const tab = tableReturn?.tab;
    if (tab === undefined || !leavePackageGraph(false)) return;
    page.send({ type: 'tab', tab });
    page.showView('table');
  }

  function showInTable(): void {
    leavePackageGraph(true);
    const { selected } = view();
    if (selected !== null) page.reveal(selected);
    page.showView('table');
  }

  // Selects the element and shows it in the graph, without the scope if that leaves it out.
  function showInGraph(node: number | null): void {
    const { graphStyle: style } = view(), scope = state.scope();
    question.ask(function* () {
      return node === null || scope === null || (yield* drawsElement(side, { style, scope }, node));
    }(), user((isInScope: boolean) => {
      if (node !== view().selected) state.select(node);
      if (!isInScope) state.setScope(null);
      page.showView('graph');
    }));
  }

  // Shows an element where the page shows elements, in one step of undo. `next` runs before the drawing.
  function goTo(node: number, next: () => void): void {
    const isGraph = page.screen().page.kind === 'graph';
    const otherOf = (style: GraphStyle): GraphStyle => (style === 'simplified' ? 'full' : 'simplified');
    question.ask(function* () {
      if (view().toPin.length > 0) yield* settleDepth();
      const { graphStyle: style, query, type, expansion } = view(), scope = state.scope(), at = center();
      const isInScope = !isGraph || (yield* drawsElement(side, { style, scope }, node));
      const isInDocument = isInScope || (scope !== null && (yield* drawsElement(side, { style }, node)));
      return {
        isInScope, isInDocument,
        isInOther: !isInDocument && (yield* drawsElement(side, { style: otherOf(style) }, node)),
        isNeighbor: at !== null && draws(neighborsOf(side, at).elements, node),
        isFiltered: isGraph && (query.trim() !== '' || type !== '') && !(yield* drawsElement(side, { style, scope: isInScope ? scope : null, query, type }, node)),
        pinned: yield* withPins(expansion, [node]),
      };
    }(), user(({ isInScope, isInDocument, isInOther, isNeighbor, isFiltered, pinned }) => {
      state.asOneStep(() => {
        state.select(node);
        const { expansion, graphStyle: style } = view();
        if (pinned !== expansion) state.change({ expansion: pinned });
        state.show({ toPin: [] });
        if (!isGraph) {
          page.reveal(node);
          return page.showView('table');
        }
        if (!isInDocument) return page.report({ kind: 'notDrawn', type: primaryType(elementAt(side, node)), here: style, other: isInOther ? otherOf(style) : null });
        if (!isInScope) state.setScope(null);
        if (center() !== null && !isNeighbor) state.change(NO_NEIGHBORS);
        depth.forget();
        if (center() === null && isFiltered) state.change({ query: '', type: '' });
        afterDrawn.push(() => binding?.center(node));
      });
      next();
    }));
  }

  // Goes from the selected element to the next one that the search and the type find.
  function showMatch(step: 1 | -1): void {
    question.ask(function* () {
      const { graphStyle: style, query, type } = view(), at = center();
      if (at === null) return yield* matchesOf(side, { style, scope: state.scope(), query, type });
      const nodes = neighborsOf(side, at).elements.nodes.flatMap(({ data }) => (data.index < 0 ? [] : [data.index]));
      return Uint32Array.from(nodes.filter((node) => objectMatches(elementAt(side, node), { query, type })));
    }(), drawing((found: Uint32Array) => {
      const { selected } = view(), at = selected === null ? -1 : found.indexOf(selected);
      const place = at < 0 ? (step === 1 ? 0 : found.length - 1) : (at + step + found.length) % found.length, node = found[place];
      if (node === undefined) return page.report({ kind: 'noMatch' });
      state.select(node);
      const element = elementAt(side, node);
      page.report({ kind: 'found', at: place + 1, count: found.length, name: `${nodeLabel(element)} · ${primaryType(element)}` });
      afterDrawn.push(() => binding?.center(node));
    }));
  }

  return {
    draw, actions, goTo, showMatch, showInGraph, showInTable, openPackageGraph, leavePackageGraph, openNeighbors, closePopup,
    expand: drawing(expand),
    collapse: drawing(collapse),
    back: () => leaveTo(view().breadcrumb.length - 1),
    counts: () => counts,
    boxSelect: () => boxSelect,
    setBoxSelect(isOn: boolean): void { boxSelect = isOn; },
    chooseStyle(style: GraphStyle): void {
      if (style === view().graphStyle) return;
      state.change({ graphStyle: style });
      check = 'selection';
    },
    zoom: (kind: 'in' | 'out' | 'fit'): void => binding?.zoom(kind),
    // Fits the drawing to its place after the next drawing.
    resize(): void { afterDrawn.push(() => binding?.resize()); },
    // After a step of undo.
    forgetViews(): void {
      depth.forget();
      savedView = pendingView = check = null;
    },
    returnsToTable: () => tableReturn !== null,
    // What an address of the page names.
    open(breadcrumb: readonly number[], returnsToTable: boolean, tab: TabId): void {
      const { scope } = view();
      if (!returnsToTable || scope === null || page.screen().views !== 'both') tableReturn = null;
      else tableReturn ??= { to: scope, tab, version: side.facts().version, view: null, backView: null, graphState: startState(null, state.scope()) };
      if (breadcrumb.join() === view().breadcrumb.join()) return;
      state.show(NO_NEIGHBORS);
      savedView = null;
      breadcrumb.forEach(openNeighbors);
    },
    cancel,
    isDrawing: () => isDrawing,
    stop(): void {
      question.drop();
      looks.drop();
    },
  };
}
