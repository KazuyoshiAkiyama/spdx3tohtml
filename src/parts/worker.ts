import { base64Bytes, inflated } from './codec.ts';
import { checkedPart, notEncoded, PartsError, type CheckedPart } from './format.ts';

// A worker takes one request at a time, so a reply needs no id.
export type PartRequest<Task, Input> =
  | { op: 'run'; part: string; count: number; task: Task }
  | { op: 'finish'; input: Input }
  | { op: 'inflate'; bytes: Uint8Array<ArrayBuffer> };

export type PartReply<Result, Output> =
  | { op: 'run'; keys: Uint32Array; bytes: Uint8Array<ArrayBuffer>; result: Result }
  | { op: 'finish'; output: Output }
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

interface PartWork<Task, Result, Input, Output> {
  run(part: CheckedPart, task: Task): Result;
  runBuffers(result: Result): Transferable[];
  finish(input: Input): Output;
  finishBuffers(output: Output): Transferable[];
}

export function servePartWorker<Task, Result, Input, Output>(work: PartWork<Task, Result, Input, Output>): void {
  const scope = globalThis as unknown as WorkerScope;
  async function answer(request: PartRequest<Task, Input>): Promise<[PartReply<Result, Output>, Transferable[]]> {
    if (request.op === 'inflate') {
      const text = await inflate(request.bytes);
      return [{ op: 'inflate', text }, [text.buffer]];
    }
    if (request.op === 'finish') {
      const output = work.finish(request.input);
      return [{ op: 'finish', output }, work.finishBuffers(output)];
    }
    const bytes = decoded(request.part);
    const text = new TextDecoder().decode(await inflate(bytes));
    const part = checkedPart(text, request.count);
    const result = work.run(part, request.task);
    return [{ op: 'run', keys: part.keys, bytes, result }, [part.keys.buffer, bytes.buffer, ...work.runBuffers(result)]];
  }
  scope.onmessage = ({ data }: MessageEvent<PartRequest<Task, Input>>) => {
    answer(data).then(
      ([reply, moved]) => scope.postMessage(reply, moved),
      (error: unknown) => scope.postMessage({ op: 'error', message: error instanceof Error ? error.message : String(error), parts: error instanceof PartsError }, []),
    );
  };
}
