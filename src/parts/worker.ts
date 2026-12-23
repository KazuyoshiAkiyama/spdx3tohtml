import { base64Bytes, inflated } from './codec.ts';
import { checkedPart, notEncoded, PartsError, type CheckedPart } from './format.ts';

// A worker takes one request at a time, so a reply needs no id.
// With text, a run first sends the JSON of the part in a reply of its own, so that the main thread can parse it while the worker runs the task.
export type PartRequest<Task> =
  | { op: 'run'; part: string | Uint8Array<ArrayBuffer>; count: number; task: Task; text: boolean }
  | { op: 'inflate'; bytes: Uint8Array<ArrayBuffer> };

export type PartReply<Result> =
  | { op: 'text'; text: string }
  | { op: 'run'; keys: Uint32Array; bytes?: Uint8Array<ArrayBuffer>; result: Result }
  | { op: 'inflate'; text: Uint8Array<ArrayBuffer> }
  | { op: 'error'; message: string; parts: boolean };

interface WorkerScope {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
}

const inflate = (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> => inflated(bytes).catch(notEncoded);

function decoded(data: string): Uint8Array<ArrayBuffer> {
  try {
    return base64Bytes(data);
  } catch {
    return notEncoded();
  }
}

export function servePartWorker<Task, Result>(handle: (part: CheckedPart, task: Task) => Result | Promise<Result>, transfer: (result: Result) => Transferable[]): void {
  const scope = globalThis as unknown as WorkerScope;
  async function answer(request: PartRequest<Task>): Promise<[PartReply<Result>, Transferable[]]> {
    if (request.op === 'inflate') {
      const text = await inflate(request.bytes);
      return [{ op: 'inflate', text }, [text.buffer]];
    }
    const encoded = typeof request.part === 'string';
    const bytes = typeof request.part === 'string' ? decoded(request.part) : request.part;
    const text = new TextDecoder().decode(await inflate(bytes));
    if (request.text) scope.postMessage({ op: 'text', text } satisfies PartReply<Result>, []);
    const part = checkedPart(text, request.count);
    const result = await handle(part, request.task);
    const reply: PartReply<Result> = { op: 'run', keys: part.keys, result, ...(encoded ? { bytes } : {}) };
    return [reply, [part.keys.buffer, ...transfer(result), ...(encoded ? [bytes.buffer] : [])]];
  }
  scope.onmessage = ({ data }: MessageEvent<PartRequest<Task>>) => {
    answer(data).then(
      ([reply, moved]) => scope.postMessage(reply, moved),
      (error: unknown) => scope.postMessage({ op: 'error', message: error instanceof Error ? error.message : String(error), parts: error instanceof PartsError }, []),
    );
  };
}
