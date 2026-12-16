import type { NavHost } from '../../src/app/nav-history.ts';

const ANOTHER_DOCUMENT = '<another document>';

// The entries of one browser tab: their hashes, the positions that the page wrote in their state, and the entry that is shown.
// It runs the listener before go() returns, where a browser runs it later.
// With `keepsState: false` it is the fallback to the hash of the location, which keeps no state and has no go().
export function fakeHistory(initial = '', options: { keepsState?: boolean } = {}) {
  const keepsState = options.keepsState !== false;
  const entries = [initial];
  const positions: (number | null)[] = [null];
  const goes: number[] = [];
  let index = 0;
  let left = 0;
  let onChange: ((hash: string) => void) | null = null;
  let onRestore: (() => void) | null = null;
  const add = (hash: string, position: number | null): void => {
    entries.splice(index + 1);
    positions.splice(index + 1);
    entries.push(hash);
    positions.push(position);
    index += 1;
  };
  const traverse = (to: number): void => {
    const out = to < 0 || to >= entries.length || entries[to] === ANOTHER_DOCUMENT;
    const back = entries[index] === ANOTHER_DOCUMENT;
    if (to >= 0 && to < entries.length) index = to;
    if (out) left += 1;
    // The page comes back from the back-forward cache with the state that it had when it was left.
    else if (back) onRestore?.();
    else onChange?.(entries[index] ?? '');
  };
  const host: NavHost = {
    hash: () => entries[index] ?? '',
    position: () => (keepsState ? positions[index] ?? null : null),
    push: (hash, position) => add(hash, position),
    replace(hash, position) {
      entries[index] = hash;
      positions[index] = position;
    },
    ...(keepsState ? {
      go(delta: number) {
        goes.push(delta);
        traverse(index + delta);
      },
    } : {}),
    listen(change, restore) {
      onChange = change;
      onRestore = restore;
      return () => {
        onChange = null;
        onRestore = null;
      };
    },
  };
  return {
    host,
    entries,
    positions,
    goes,
    at: () => index,
    go: traverse,
    back: () => traverse(index - 1),
    forward: () => traverse(index + 1),
    left: () => left,
    rewrite(at: number, hash: string): void {
      entries[at] = hash;
    },
    // A hash typed in the address or an in-page link: a new entry with no state.
    typed(hash: string): void {
      add(hash, null);
      onChange?.(hash);
    },
    // A link to another document, which cuts the entries after the one shown.
    leave(): void {
      add(ANOTHER_DOCUMENT, null);
    },
    listening: () => onChange !== null,
  };
}

export type FakeHistory = ReturnType<typeof fakeHistory>;
