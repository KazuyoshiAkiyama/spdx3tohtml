// What the page shows beside the document, and the steps of undo over both.
import { elementAt, firstNodeOfId, idOfNode, Refused, SCOPE_TABS, type Kernel } from '../kernel/index.ts';
import { NO_EXPANSION, type Expansion } from '../model/depth.ts';
import type { GraphStyle } from '../model/presentation.ts';
import { gridTabFor, type TabId } from '../model/tabs.ts';
import type { PopupContent } from './screen.ts';
import type { LayoutName } from './shell.ts';

const HISTORY_LIMIT = 100;

// It is never changed in place, so a step of undo keeps it as it is. The kernel stops at a node that the document does not have, so an edit that removes one shows adopted(null).
export interface View {
  readonly query: string;
  readonly type: string;
  // An id, because an edit or its undo can take the node away.
  readonly scope: string | null;
  readonly selected: number | null;
  // The row chosen by its key, because an element can have several.
  readonly selectedRow: { readonly tab: TabId; readonly key: string } | null;
  // The nodes chosen in the graph. More than one only with the box select.
  readonly picked: readonly number[];
  // The chosen node of the graph that has no element.
  readonly externalId: string | null;
  readonly graphStyle: GraphStyle;
  readonly layout: LayoutName;
  // With depthAuto the next drawing chooses the limit.
  readonly depthLimit: number | null;
  readonly depthAuto: boolean;
  readonly expansion: Expansion;
  // Chosen outside of the graph. The next drawing pins those that the depth hides.
  readonly toPin: readonly number[];
  // The last one is the center of the neighbor graph.
  readonly breadcrumb: readonly number[];
  // What was selected before the first neighbor graph.
  readonly savedSelection: number | null;
}

export const NO_NEIGHBORS = { breadcrumb: [], savedSelection: null } as const satisfies Partial<View>;
export const START_DEPTH = { depthLimit: null, depthAuto: true, expansion: NO_EXPANSION, toPin: [] } as const satisfies Partial<View>;

export const chosen = (node: number | null) => ({ selected: node, selectedRow: null, picked: node === null ? [] : [node], externalId: null }) satisfies Partial<View>;
// After an edit that made the node, or removed the selected one.
export const adopted = (node: number | null) => ({ ...chosen(node), ...NO_NEIGHBORS }) satisfies Partial<View>;

const START: View = { query: '', type: '', scope: null, graphStyle: 'simplified', layout: 'dagre', ...START_DEPTH, ...adopted(null) };

interface StateHooks {
  // Gets the reason of the kernel.
  refused(reason: string): void;
  // Runs after an edit that changed the document.
  edited(): void;
  // Runs before another element is selected, but not in a step of undo or redo.
  selectionChanges(): void;
  // Runs when something is selected from outside of the graph, also the same element again.
  selected(): void;
  // The popup of the screen, which a step of undo keeps too.
  popup(): PopupContent;
  showPopup(popup: PopupContent): void;
}

export type PageState = ReturnType<typeof pageState>;

export function pageState(side: Kernel, { refused, edited, selectionChanges, selected, popup, showPopup }: StateHooks) {
  let view = START;
  type Step = { view: View; version: number; popup: PopupContent };
  let past: Step[] = [], future: Step[] = [], isQuiet = false, edits = 0;
  const now = (): Step => ({ view, version: side.facts().version, popup: popup() });
  const record = (before: Step): void => {
    if (isQuiet) return;
    past = [...past, before].slice(-HISTORY_LIMIT);
    future = [];
  };

  // Shows something else without a step of undo.
  const show = (patch: Partial<View>): void => {
    if (patch.selected !== undefined && patch.selected !== view.selected) selectionChanges();
    view = { ...view, ...patch };
  };
  const change = (patch: Partial<View>): void => {
    record(now());
    show(patch);
  };
  const idOf = (node: number | null): string | null => (node === null ? null : idOfNode(side, node));
  function nodeOfScope(id: string | null): number | null {
    const node = firstNodeOfId(side, id);
    return node !== null && SCOPE_TABS.includes(gridTabFor(elementAt(side, node))) ? node : null;
  }
  const scope = (): number | null => nodeOfScope(view.scope);
  return {
    view: () => view,
    show,
    change,
    idOf,
    scope,
    setScope(node: number | null): void {
      const id = idOf(node);
      if (nodeOfScope(id) !== scope()) change({ scope: id, ...NO_NEIGHBORS, ...START_DEPTH });
    },
    // Selects from outside of the graph.
    select(node: number | null, selectedRow: View['selectedRow'] = null): void {
      const { depthLimit, toPin } = view, isPinned = node === null || depthLimit === null || toPin.includes(node);
      show({ ...chosen(node), selectedRow, ...(!isPinned && { toPin: [...toPin, node] }) });
      selected();
    },
    // Going back in the browser is no step of undo.
    quietly(work: () => void): void {
      isQuiet = true;
      try {
        work();
      } finally {
        isQuiet = false;
      }
    },
    asOneStep(work: () => void): void {
      const before = now(), earlier = past;
      work();
      if (past !== earlier) past = [...earlier, before].slice(-HISTORY_LIMIT);
    },
    // Gives what the edit says of itself, or null if the kernel refused it, and then the user reads why. An edit that changed nothing is no step of undo.
    edit<T>(make: () => T, hasChanged: (result: T) => boolean): T | null {
      const before = now();
      let result: T;
      try {
        result = make();
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        refused(error.message);
        return null;
      }
      if (hasChanged(result)) {
        edits += 1;
        record(before);
        show({ selectedRow: null });
        edited();
      }
      return result;
    },
    // The way back says false after an edit, also one that was undone: the version is the former one again, but the steps to redo are others.
    wayBack(): () => boolean {
      const saved = now(), steps = [past, future] as const, editsBefore = edits;
      return () => {
        if (edits !== editsBefore || side.facts().version !== saved.version) return false;
        ({ view } = saved);
        [past, future] = steps;
        showPopup(saved.popup);
        return true;
      };
    },
    canStep: (isForward: boolean): boolean => (isForward ? future : past).length > 0,
    step(isForward: boolean): void {
      const saved = (isForward ? future : past).at(-1);
      if (!saved) return;
      if (isForward) [past, future] = [[...past, now()], future.slice(0, -1)];
      else [past, future] = [past.slice(0, -1), [...future, now()]];
      while (side.facts().version !== saved.version) side.step(isForward);
      ({ view } = saved);
      showPopup(saved.popup);
    },
  };
}
