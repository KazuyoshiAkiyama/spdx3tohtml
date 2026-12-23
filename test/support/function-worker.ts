import { resolveObjectURL } from 'node:buffer';

// A stand-in for the browser's Worker: it runs the source of a blob URL in a function with a scope object of its own as globalThis, and copies each message as the browser does.
export class FunctionWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string; preventDefault(): void }) => void) | null = null;
  readonly #scope = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: (data: unknown, transfer: Transferable[] = []): void => {
      const copy = structuredClone(data, { transfer });
      setTimeout(() => this.onmessage?.({ data: copy }));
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

  postMessage(data: unknown): void {
    const copy = structuredClone(data);
    void this.#ready.then(() => this.#scope.onmessage?.({ data: copy }));
  }

  terminate(): void {}
}
