import { PartsError } from './format.ts';
import type { PartReply, PartRequest } from './worker.ts';

export class WorkerError extends Error {
  readonly answered: boolean;
  constructor(message: string, answered: boolean) {
    super(message);
    this.name = 'WorkerError';
    this.answered = answered;
  }
}

interface RunReply<Result> {
  keys: Uint32Array;
  bytes: Uint8Array<ArrayBuffer>;
  result: Result;
}

export interface PartPool<Task, Result> {
  readonly size: number;
  run(part: string, count: number, task: Task, signal?: AbortSignal): Promise<RunReply<Result>>;
  inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string>;
  close(): void;
}

interface FinishingPool<Task, Result, Input, Output> extends PartPool<Task, Result> {
  // Work of one worker on the results of all parts. The moved buffers leave the caller.
  finish(input: Input, moved: Transferable[]): Promise<Output>;
}

interface Job<Task, Result, Input, Output> {
  ask: PartRequest<Task, Input>;
  moved: Transferable[];
  signal: AbortSignal | undefined;
  settle(reply: PartReply<Result, Output>): void;
  fail(error: unknown): void;
}

export function partPool<Task, Result, Input, Output>(source: string, size: number): FinishingPool<Task, Result, Input, Output> {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const workers: Worker[] = [];
  const idle: Worker[] = [];
  const busy = new Map<Worker, Job<Task, Result, Input, Output>>();
  const queue: Job<Task, Result, Input, Output>[] = [];
  const answered = new WeakSet<Worker>();
  let broken: WorkerError | null = null;

  function breakPool(error: WorkerError): void {
    broken ??= error;
    const jobs = [...busy.values(), ...queue.splice(0)];
    busy.clear();
    for (const job of jobs) job.fail(broken);
  }

  function started(): Worker | WorkerError {
    let worker: Worker;
    try {
      worker = new Worker(url);
    } catch (error) {
      return new WorkerError(error instanceof Error ? error.message : String(error), false);
    }
    worker.onmessage = ({ data }: MessageEvent<PartReply<Result, Output>>) => {
      answered.add(worker);
      busy.get(worker)?.settle(data);
      done(worker);
    };
    worker.onmessageerror = () => {
      busy.get(worker)?.fail(new WorkerError('A worker sent a reply that the page cannot read', true));
      done(worker);
    };
    // The error event belongs to no request. Before the first reply it is the script that failed to load.
    worker.onerror = (event) => {
      event.preventDefault();
      breakPool(new WorkerError(event.message || 'A worker failed', answered.has(worker)));
    };
    return worker;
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
      if (idle.length === 0 && workers.length < size) {
        const worker = started();
        if (worker instanceof WorkerError) return breakPool(worker);
        workers.push(worker);
        idle.push(worker);
      }
      const worker = idle.pop();
      if (worker === undefined) return;
      queue.shift();
      busy.set(worker, job);
      worker.postMessage(job.ask, job.moved);
    }
  }

  function ask(question: PartRequest<Task, Input>, signal: AbortSignal | undefined, moved: Transferable[] = []): Promise<PartReply<Result, Output>> {
    return new Promise((resolve, reject) => {
      if (broken) {
        reject(broken);
        return;
      }
      const settle = (reply: PartReply<Result, Output>): void => {
        if (reply.op === 'error') reject(reply.parts ? new PartsError(reply.message) : new Error(reply.message));
        else if (signal?.aborted) reject(signal.reason);
        else resolve(reply);
      };
      queue.push({ ask: question, moved, signal, settle, fail: reject });
      pump();
    });
  }

  return {
    size,
    async run(part, count, task, signal) {
      const reply = (await ask({ op: 'run', part, count, task }, signal)) as Extract<PartReply<Result, Output>, { op: 'run' }>;
      return { keys: reply.keys, bytes: reply.bytes, result: reply.result };
    },
    async finish(input, moved) {
      const reply = (await ask({ op: 'finish', input }, undefined, moved)) as Extract<PartReply<Result, Output>, { op: 'finish' }>;
      return reply.output;
    },
    async inflate(bytes) {
      const reply = (await ask({ op: 'inflate', bytes }, undefined)) as Extract<PartReply<Result, Output>, { op: 'inflate' }>;
      return new TextDecoder().decode(reply.text);
    },
    close() {
      breakPool(new WorkerError('The pool is closed', true));
      for (const worker of workers.splice(0)) worker.terminate();
      idle.length = 0;
      URL.revokeObjectURL(url);
    },
  };
}
