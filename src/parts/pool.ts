import { PartsError } from './format.ts';
import type { PartReply, PartRequest } from './worker.ts';

// The pool cannot start or keep its workers, as when a Content-Security-Policy forbids them.
export class WorkerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerError';
  }
}

export interface RunReply<Result> {
  keys: Uint32Array;
  bytes: Uint8Array<ArrayBuffer> | undefined;
  result: Result;
}

export interface PartPool {
  readonly size: number;
  run<Task, Result>(part: string | Uint8Array<ArrayBuffer>, count: number, task: Task, signal?: AbortSignal): Promise<RunReply<Result>>;
  inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string>;
  close(): void;
}

interface Job {
  ask: PartRequest<unknown>;
  signal: AbortSignal | undefined;
  settle(reply: PartReply<unknown>): void;
  fail(error: unknown): void;
}

export function partPool(source: string, size: number): PartPool {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const workers: Worker[] = [];
  const idle: Worker[] = [];
  const busy = new Map<Worker, Job>();
  const queue: Job[] = [];
  let broken: WorkerError | null = null;

  function breakPool(error: WorkerError): void {
    broken ??= error;
    const jobs = [...busy.values(), ...queue.splice(0)];
    busy.clear();
    for (const job of jobs) job.fail(broken);
  }

  function start(): void {
    let worker: Worker;
    try {
      worker = new Worker(url);
    } catch (error) {
      breakPool(new WorkerError(error instanceof Error ? error.message : String(error)));
      return;
    }
    workers.push(worker);
    worker.onmessage = ({ data }: MessageEvent<PartReply<unknown>>) => {
      busy.get(worker)?.settle(data);
      done(worker);
    };
    worker.onmessageerror = () => {
      busy.get(worker)?.fail(new WorkerError('A worker sent a reply that the page cannot read'));
      done(worker);
    };
    // The error event belongs to no request, as when the worker script fails to load.
    worker.onerror = (event) => {
      event.preventDefault();
      breakPool(new WorkerError(event.message || 'A worker failed'));
    };
    idle.push(worker);
  }

  function done(worker: Worker): void {
    if (broken) return;
    busy.delete(worker);
    idle.push(worker);
    pump();
  }

  function pump(): void {
    for (let job = queue[0]; job !== undefined && !broken; job = queue[0]) {
      if (job.signal?.aborted) {
        queue.shift();
        job.fail(job.signal.reason);
        continue;
      }
      // A worker that cannot start breaks the pool, which fails the queue.
      if (idle.length === 0 && workers.length < size) start();
      const worker = idle.pop();
      if (worker === undefined) return;
      queue.shift();
      busy.set(worker, job);
      worker.postMessage(job.ask satisfies PartRequest<unknown>);
    }
  }

  function ask(question: PartRequest<unknown>, signal: AbortSignal | undefined): Promise<PartReply<unknown>> {
    return new Promise((resolve, reject) => {
      if (broken) {
        reject(broken);
        return;
      }
      const settle = (reply: PartReply<unknown>): void => {
        if (reply.op === 'error') reject(reply.parts ? new PartsError(reply.message) : new Error(reply.message));
        else if (signal?.aborted) reject(signal.reason);
        else resolve(reply);
      };
      queue.push({ ask: question, signal, settle, fail: reject });
      pump();
    });
  }

  return {
    size,
    async run<Task, Result>(part: string | Uint8Array<ArrayBuffer>, count: number, task: Task, signal?: AbortSignal) {
      const reply = (await ask({ op: 'run', part, count, task }, signal)) as Extract<PartReply<Result>, { op: 'run' }>;
      return { keys: reply.keys, bytes: reply.bytes, result: reply.result };
    },
    async inflate(bytes) {
      const reply = (await ask({ op: 'inflate', bytes }, undefined)) as Extract<PartReply<unknown>, { op: 'inflate' }>;
      return new TextDecoder().decode(reply.text);
    },
    close() {
      breakPool(new WorkerError('The pool is closed'));
      for (const worker of workers.splice(0)) worker.terminate();
      idle.length = 0;
      URL.revokeObjectURL(url);
    },
  };
}
