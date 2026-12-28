// Opens the kernel that the page contains, in tasks that end soon.
import type { PackedKernel } from './exported-files.ts';
import type { OlderDocument } from './page-context.ts';
import { IMAGE_ID, KERNEL_ID } from '../html/documents.ts';
import { comparison, opening, openingOlder, readFindings, seedHashes, type Findings, type Kernel } from '../kernel/index.ts';
import type { VexStatement } from '../model/vex.ts';
import { base64Bytes } from './base64.ts';

function take(id: string): HTMLElement | null {
  const script = document.getElementById(id);
  script?.remove();
  return script;
}
const takeText = (id: string): string => take(id)!.textContent;

// The last four bytes of gzip are the length of what it holds. Deflate makes nothing more than 1032 times smaller, so a larger number is that of a damaged text.
export function lengthInside(gzipText: string): number {
  const end = base64Bytes(gzipText.slice(-8)), length = new DataView(end.buffer).getUint32(end.length - 4, true);
  if (length > gzipText.length * 1032) throw new Error('The length of the data of the page is damaged');
  return length;
}

export function messageOf(error: unknown): 'noWebAssembly' | 'stopped' | 'unreadable' {
  // A content security policy without 'wasm-unsafe-eval', and a browser that does not know it, refuse the module as a CompileError.
  if (typeof WebAssembly === 'undefined' || error instanceof WebAssembly.CompileError) return 'noWebAssembly';
  return error instanceof WebAssembly.RuntimeError ? 'stopped' : 'unreadable';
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

async function filled<T>(image: { add(chunk: Uint8Array): void; steps(): Generator<void, T> }, gzipText: string): Promise<Generator<void, T>> {
  const reader = fromBase64(gzipText).pipeThrough(new DecompressionStream('gzip')).getReader();
  for (let read; !(read = await reader.read()).done;) image.add(read.value);
  await turn();
  return image.steps();
}

async function openOlder(script: HTMLElement, side: Kernel, statements: readonly VexStatement[], onStage: () => void): Promise<OlderDocument> {
  onStage();
  const text = script.textContent;
  await inTurns(await filled(openingOlder(side, lengthInside(text)), text));
  onStage();
  await turn();
  const { given } = await inTurns(readFindings(side, statements, 'before'));
  await turn();
  await inTurns(comparison(side, statements));
  return { name: script.dataset['name'] ?? '', given };
}

const STAGES = ['openRead', 'openPrepare', 'openReadOlder', 'openCompare'] as const;

export async function openKernel(statements: readonly VexStatement[], onTrap: (error: unknown) => void, say: (stage: typeof STAGES[number], step: number, steps: number) => void): Promise<{ side: Kernel; findings: Findings; older: OlderDocument | undefined; kernel: PackedKernel }> {
  const base = take(IMAGE_ID.base), steps = base ? 4 : 2;
  let step = 0;
  const onStage = (): void => { say(STAGES[step]!, step += 1, steps); };
  onStage();
  const packed = takeText(KERNEL_ID), { instance, module } = await WebAssembly.instantiate(await new Response(new Blob([base64Bytes(packed)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), text = takeText(IMAGE_ID.main);
  seedHashes(instance);
  const side = await inTurns(await filled(opening(instance, lengthInside(text), onTrap), text));
  onStage();
  await turn();
  const findings = await inTurns(readFindings(side, statements));
  await turn();
  return { side, findings, older: base ? await openOlder(base, side, statements, onStage) : undefined, kernel: { packed, start: () => WebAssembly.instantiate(module) } };
}
