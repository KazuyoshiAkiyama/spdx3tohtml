// Reads the documents and writes the page around them, in the form of today. kernel-stream.ts does it with the kernel.
import type { Assets } from '../assets.ts';
import { graphOf, type SpdxDocument } from '../model/document.ts';
import { textCollector } from '../model/license-texts.ts';
import { oneLine } from '../model/one-line.ts';
import { unmatchedProducts, type UnmatchedProduct, type VexStatement } from '../model/vex.ts';
import { pageHead, pageTail, spdxWriter, type PageInput } from '../html/page.ts';
import { gzipBase64PackLevel9 } from '../parts/node.ts';
import { inputWarnings, readDocument, reading, readInput, StreamError, writing, type ChunkSource, type InputProblems, type Put } from './input.ts';

export { CONTENT_SECURITY_POLICY as PAGE_POLICY } from '../html/page.ts';

export type StreamAssets = Pick<Assets, 'kernel' | 'licenseTexts'>;

export type Base = { name: string; document: SpdxDocument };

export async function readBase(name: string, source: ChunkSource, _assets: StreamAssets): Promise<{ base: Base; warnings: string[] }> {
  const prefix = `${oneLine(name)}: `;
  const { document, problems } = await readDocument(source).catch((error: unknown) => {
    throw error instanceof StreamError ? new StreamError(`${prefix}${error.message}`) : error;
  });
  return { base: { name, document }, warnings: inputWarnings(problems, 'the page', prefix) };
}

export interface PageStream {
  source: ChunkSource;
  page: Omit<PageInput, 'licenseTexts'>;
  diff?: Base;
  assets: StreamAssets;
  licenseTexts: boolean;
  vex: readonly VexStatement[];
  put: Put;
  partCharacters?: number;
}

export async function streamPage(input: PageStream): Promise<{ problems: InputProblems; unmatched: UnmatchedProduct[] }> {
  const { page, put: write } = input;
  const collector = input.licenseTexts ? textCollector(input.assets.licenseTexts) : null;
  const unmatched = unmatchedProducts(input.vex);
  await write(pageHead(page));
  const writer = spdxWriter('main', gzipBase64PackLevel9, write, input.partCharacters);
  const { root, problems, problem } = await readInput(input.source, async (element) => {
    collector?.add(element);
    reading(() => unmatched.add(element));
    await writing('An item of @graph', writer.add(element));
  });
  await writing('The root without @graph', writer.end(root));
  if (problem !== null) throw new StreamError(problem);
  if (input.diff !== undefined) {
    const { name, document } = input.diff;
    const prefix = `${oneLine(name)}: `;
    const base = spdxWriter('base', gzipBase64PackLevel9, write);
    for (const element of graphOf(document)) await writing(`${prefix}An item of @graph`, base.add(element));
    await writing(`${prefix}The root without @graph`, base.end(document.root, { 'data-name': name }));
  }
  const texts = collector?.texts() ?? null;
  await write(pageTail(texts === null ? page : { ...page, licenseTexts: JSON.stringify(texts) }));
  return { problems, unmatched: unmatched.products() };
}
