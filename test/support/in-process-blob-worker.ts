import { resolveObjectURL } from 'node:buffer';

export class InProcessBlobWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  onerror: ((event: { message: string; preventDefault(): void }) => void) | null = null;
  terminated = false;
  readonly #scope = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: (data: unknown, transfer: Transferable[] = []): void => {
      const copy = structuredClone(data, { transfer });
      setTimeout(() => {
        if (!this.terminated) this.onmessage?.({ data: copy });
      });
    },
  };
  readonly #ready: Promise<void>;

  constructor(url: string) {
    const blob = resolveObjectURL(url);
    if (blob === undefined) throw new Error(`No blob at ${url}`);
    this.#ready = blob.text().then((source) => {
      new Function('globalThis', source)(this.#scope);
    });
  }

  postMessage(data: unknown, transfer: Transferable[] = []): void {
    const copy = structuredClone(data, { transfer });
    void this.#ready.then(() => this.#scope.onmessage?.({ data: copy }));
  }

  terminate(): void {
    this.terminated = true;
  }
}
