// Opens the kernel that the page contains, in tasks that end soon.
import { imageOf, type PackedKernel } from './exported-files.ts';
import type { OlderDocument } from './page-context.ts';
import { ALL_TEXTS_ID, IMAGE_ID, KERNEL_ID } from '../html/documents.ts';
import { comparison, opening, openingOlder, readFindings, seedHashes, type Bytes, type Findings, type Kernel, type Report } from '../kernel/index.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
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

const inflated = (gzipText: string): Response => new Response(fromBase64(gzipText).pipeThrough(new DecompressionStream('gzip')));

// Every text of the SPDX License List, which only a page with an adapter contains.
export async function allLicenseTexts(): Promise<LicenseTexts | null> {
  const script = take(ALL_TEXTS_ID);
  return script && await inflated(script.textContent).json() as LicenseTexts;
}

export async function startKernel(): Promise<PackedKernel> {
  const packed = takeText(KERNEL_ID), module = await WebAssembly.compile(await inflated(packed).arrayBuffer());
  return { packed, start: () => WebAssembly.instantiate(module) };
}

type Opens = (kernel: PackedKernel, onTrap: (error: unknown) => void) => Promise<{ side: Kernel; readReport?: Report }>;

// Works once, because takeText removes the image from the page.
export const openImage: Opens = async (kernel, onTrap) => {
  const instance = await kernel.start(), text = takeText(IMAGE_ID.main);
  seedHashes(instance);
  return { side: await inTurns(await filled(opening(instance, lengthInside(text), onTrap), text)) };
};

function* encoded(text: string): Generator<Bytes> {
  const encoder = new TextEncoder(), PIECE = 1 << 18;
  for (let at = 0, end; at < text.length; at = end) {
    end = at + PIECE;
    // A piece does not end between the two halves of a character.
    if (/[\ud800-\udbff]/.test(text.charAt(end - 1))) end += 1;
    yield encoder.encode(text.slice(at, end));
  }
}

export const openText = (text: string): Opens => async (kernel, onTrap) => {
  const pieces: Bytes[] = [], reading = imageOf(encoded(text), kernel, turn);
  let read;
  while (!(read = await reading.next()).done) pieces.push(read.value);
  const instance = await kernel.start(), image = opening(instance, pieces.reduce((sum, { length }) => sum + length, 0), onTrap);
  seedHashes(instance);
  for (const piece of pieces) image.add(piece);
  await turn();
  return { side: await inTurns(image.steps()), readReport: read.value };
};

export interface Opened {
  side: Kernel;
  findings: Findings;
  older: OlderDocument | undefined;
  kernel: PackedKernel;
  readReport: Report | undefined;
}

export async function openKernel(kernel: PackedKernel, open: Opens, statements: readonly VexStatement[], onTrap: (error: unknown) => void, say: (stage: typeof STAGES[number], step: number, steps: number) => void): Promise<Opened> {
  const base = document.getElementById(IMAGE_ID.base), steps = base ? 4 : 2;
  let step = 0;
  const onStage = (): void => { say(STAGES[step]!, step += 1, steps); };
  onStage();
  const { side, readReport } = await open(kernel, onTrap);
  onStage();
  await turn();
  const findings = await inTurns(readFindings(side, statements));
  await turn();
  const older = base ? await openOlder(base, side, statements, onStage) : undefined;
  base?.remove();
  return { side, findings, older, kernel, readReport };
}
