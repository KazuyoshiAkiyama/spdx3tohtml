// Opens the kernel that the page contains, in tasks that end soon.
import { opening, readFindings, seedHashes, type Findings, type Kernel } from '../kernel/index.ts';
import { base64Bytes, inflated } from '../parts/index.ts';

function takeText(id: string): { text: string; length: number } {
  const script = document.getElementById(id)!;
  script.remove();
  return { text: script.textContent, length: Number(script.dataset['length']) };
}

// Ends the task, so that the browser can draw and answer. A timer in a long chain of timers waits at least 4 ms.
export const turn = (): Promise<void> => new Promise((done) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); done(); };
  port2.postMessage(null);
});

async function inTurns<T>(steps: Generator<void, T>): Promise<T> {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
    await turn();
  }
}

// The bytes of a base64 text, in pieces with a turn between them.
export function fromBase64(text: string): ReadableStream<Uint8Array<ArrayBuffer>> {
  const PIECE = 1 << 18;
  let at = 0;
  return new ReadableStream({
    async pull(controller) {
      await turn();
      if (at >= text.length) controller.close();
      else controller.enqueue(base64Bytes(text.slice(at, at += PIECE)));
    },
  });
}

export async function openKernel(onTrap: (error: unknown) => void): Promise<{ side: Kernel; findings: Findings }> {
  const { instance } = await WebAssembly.instantiate(await inflated(base64Bytes(takeText('kernel').text))), { text, length } = takeText('image');
  seedHashes(instance);
  const image = opening(instance, length, onTrap), reader = fromBase64(text).pipeThrough(new DecompressionStream('gzip')).getReader();
  for (let read; !(read = await reader.read()).done;) image.add(read.value);
  await turn();
  const side = await inTurns(image.steps());
  await turn();
  return { side, findings: await inTurns(readFindings(side)) };
}
