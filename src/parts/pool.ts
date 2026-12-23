import { PartsError } from './format.ts';
import type { PartReply, PartRequest } from './worker.ts';

export interface RunOptions {
  // onText gets the JSON of the part before the task ends. What it throws fails the run.
  onText?: ((text: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}

export interface RunReply<Result> {
  keys: Uint32Array;
  bytes: Uint8Array<ArrayBuffer> | undefined;
  result: Result;
}

export interface PartPool {
  readonly size: number;
  run<Task, Result>(part: string | Uint8Array<ArrayBuffer>, count: number, task: Task, options?: RunOptions): Promise<RunReply<Result>>;
  inflate(bytes: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<string>;
}

interface Job {
  ask: PartRequest<unknown>;
  signal: AbortSignal | undefined;
  text(text: string): void;
  settle(reply: PartReply<unknown>): void;
  fail(error: unknown): void;
}

// Workers start when work waits for them, except the first, which starts at once so that its start overlaps the page setup.
export function partPool(source: string, size: number): PartPool {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const idle: Worker[] = [];
  const busy = new Map<Worker, Job>();
  const queue: Job[] = [];
  let started = 0;
  let broken: Error | null = null;

  function start(): void {
    started += 1;
    const worker = new Worker(url);
    worker.onmessage = ({ data }: MessageEvent<PartReply<unknown>>) => {
      if (data.op === 'text') return busy.get(worker)?.text(data.text);
      busy.get(worker)?.settle(data);
      done(worker);
    };
    // A worker that fails outside a request, as when its script does not load, fails every request from then on.
    worker.onerror = (event) => {
      event.preventDefault();
      broken = new Error(event.message || 'A worker failed');
      for (const job of [...busy.values(), ...queue.splice(0)]) job.fail(broken);
    };
    idle.push(worker);
  }

  function done(worker: Worker): void {
    busy.delete(worker);
    idle.push(worker);
    pump();
  }

  function pump(): void {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
      if (job.signal?.aborted) {
        job.fail(job.signal.reason);
        continue;
      }
      if (idle.length === 0 && started < size) start();
      const worker = idle.pop();
      if (worker === undefined) {
        queue.unshift(job);
        return;
      }
      busy.set(worker, job);
      worker.postMessage(job.ask satisfies PartRequest<unknown>);
    }
  }

  function ask(question: PartRequest<unknown>, signal: AbortSignal | undefined, onText?: (text: string) => void): Promise<PartReply<unknown>> {
    return new Promise((resolve, reject) => {
      const job: Job = {
        ask: question,
        signal,
        text(text) {
          try {
            onText?.(text);
          } catch (error) {
            reject(error);
          }
        },
        settle: (reply) => (reply.op === 'error' ? reject(reply.parts ? new PartsError(reply.message) : new Error(reply.message)) : signal?.aborted ? reject(signal.reason) : resolve(reply)),
        fail: reject,
      };
      if (broken) return reject(broken);
      queue.push(job);
      pump();
    });
  }

  start();
  return {
    size,
    async run<Task, Result>(part: string | Uint8Array<ArrayBuffer>, count: number, task: Task, { onText, signal }: RunOptions = {}) {
      const reply = (await ask({ op: 'run', part, count, task, text: onText !== undefined }, signal, onText)) as Extract<PartReply<Result>, { op: 'run' }>;
      return { keys: reply.keys, bytes: reply.bytes, result: reply.result };
    },
    async inflate(bytes, signal) {
      const reply = (await ask({ op: 'inflate', bytes }, signal)) as Extract<PartReply<unknown>, { op: 'inflate' }>;
      return new TextDecoder().decode(reply.text);
    },
  };
}
