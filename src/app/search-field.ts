export interface SearchField {
  type(value: string, apply: (value: string) => void): void;
  now(value: string, apply: (value: string) => void): void;
  flush(): void;
  stop(): void;
  pending(): string | null;
}

// An empty value applies at once; any other value waits for typing to pause for `delay` ms.
export function searchField(delay: number): SearchField {
  let held: { value: string; apply: (value: string) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  const stop = (): void => {
    if (held) clearTimeout(held.timer);
    held = null;
  };
  const now = (value: string, apply: (value: string) => void): void => {
    stop();
    apply(value);
  };
  const flush = (): void => {
    if (held) now(held.value, held.apply);
  };
  return {
    type(value, apply) {
      if (value === '' || delay <= 0) now(value, apply);
      else {
        stop();
        held = { value, apply, timer: setTimeout(flush, delay) };
      }
    },
    now,
    flush,
    stop,
    pending: () => held?.value ?? null,
  };
}
