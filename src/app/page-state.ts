// What the page on the kernel shows beside the document, and the steps of undo over both.
import { elementAt, firstNodeOfId, idOfNode, Refused, SCOPE_TABS, type Kernel } from '../kernel/index.ts';
import { gridTabFor, type TabId } from '../model/tabs.ts';

const HISTORY_LIMIT = 100;

// It is never changed in place, so a step of undo keeps it as it is.
export interface View {
  readonly query: string;
  readonly type: string;
  // An id, because an edit or its undo can take the node away.
  readonly scope: string | null;
  readonly selected: number | null;
  // The row chosen by its key, because an element can have several.
  readonly selectedRow: { readonly tab: TabId; readonly key: string } | null;
}

export type PageState = ReturnType<typeof pageState>;

// `refused` gets the reason of the kernel. `selectionChanges` runs before another element is selected, but not in a step of undo or redo.
export function pageState(side: Kernel, refused: (reason: string) => void, selectionChanges: () => void) {
  let view: View = { query: '', type: '', scope: null, selected: null, selectedRow: null };
  type Step = { view: View; version: number };
  let past: Step[] = [], future: Step[] = [];
  const now = (): Step => ({ view, version: side.facts().version });
  const record = (before: Step): void => {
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
    nodeOfScope,
    scope,
    setScope(node: number | null): void {
      const id = idOf(node);
      if (nodeOfScope(id) !== scope()) change({ scope: id });
    },
    select: (node: number | null): void => show({ selected: node, selectedRow: null }),
    asOneStep(work: () => void): void {
      const before = now(), earlier = past;
      work();
      if (past !== earlier) past = [...earlier, before].slice(-HISTORY_LIMIT);
    },
    // A change that the kernel refuses changes nothing, and the user reads why.
    edit(make: () => boolean | void): boolean {
      const before = now();
      try {
        if (make() === false) return false;
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        refused(error.message);
        return false;
      }
      record(before);
      show({ selectedRow: null });
      return true;
    },
    canStep: (isForward: boolean): boolean => (isForward ? future : past).length > 0,
    step(isForward: boolean): void {
      const [from, to] = isForward ? [future, past] : [past, future], saved = from.pop();
      if (!saved) return;
      to.push(now());
      while (side.facts().version !== saved.version) side.step(isForward);
      ({ view } = saved);
    },
  };
}
