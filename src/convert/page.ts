import { constants } from 'node:buffer';
import { graphOf, indentedPieces, stringLimit, type SpdxDocument } from '../model/document.ts';
import { textCollector, type LicenseTexts } from '../model/license-texts.ts';
import { unmatchedProducts, type UnmatchedProduct, type VexStatement } from '../model/vex.ts';
import { pageHead, pageTail, spdxWriter, type Lang, type PageInput, type Views } from '../html/page.ts';
import { themeCss, type ThemeName } from '../html/themes.ts';
import { gzipBase64PackLevel9 } from '../parts/node.ts';
import { fromInput, readInput, StreamError, type ChunkSource, type InputFacts } from './input.ts';
import { oneLine } from '../model/one-line.ts';

export async function streamPage(input: { source: ChunkSource; page: Omit<PageInput, 'licenseTexts'>; diff?: { name: string; document: SpdxDocument }; list: (() => LicenseTexts) | null; vex: readonly VexStatement[]; put: (text: string) => void | Promise<void>; partCharacters?: number }): Promise<{ facts: InputFacts; unmatched: UnmatchedProduct[] }> {
  const { page, put: write } = input;
  const collector = input.list === null ? null : textCollector(input.list);
  const unmatched = unmatchedProducts(input.vex);
  await write(pageHead(page));
  const writer = spdxWriter('main', gzipBase64PackLevel9, write, input.partCharacters);
  const { root, facts, problem } = await readInput(input.source, async (element) => {
    collector?.add(element);
    fromInput(() => unmatched.add(element));
    await writing('An element of @graph', writer.add(element));
  });
  await writing('The root without @graph', writer.end(root));
  if (problem !== null) throw new StreamError(problem);
  if (input.diff !== undefined) {
    const { name, document } = input.diff;
    const prefix = `${oneLine(name)}: `;
    const base = spdxWriter('base', gzipBase64PackLevel9, write);
    for (const element of graphOf(document)) await writing(`${prefix}An element of @graph`, base.add(element));
    await writing(`${prefix}The root without @graph`, base.end(document.root, { 'data-name': name }));
  }
  const texts = collector?.texts() ?? null;
  await write(pageTail(texts === null ? page : { ...page, licenseTexts: JSON.stringify(texts) }));
  return { facts, unmatched: unmatched.products() };
}

export const writeDocument = (document: SpdxDocument, put: (text: string) => Promise<void>): Promise<void> => writing('An element of @graph or the root without @graph', (async () => {
  for (const piece of indentedPieces(document)) await put(piece);
})());

const writing = <T>(what: string, work: Promise<T>): Promise<T> => work.catch((error: unknown) => {
  throw error instanceof RangeError ? new StreamError(`${what} is too large to write as one string. ${stringLimit(constants.MAX_STRING_LENGTH)}`) : error;
});

export interface Extras {
  icon: string | null;
  columns: string | null;
  vex: readonly VexStatement[];
}

export function pageInput(options: { title: string; theme: ThemeName; lang: Lang; edit: boolean; view: Views }, assets: Pick<PageInput, 'css' | 'js' | 'graph' | 'notices'>, { icon, columns, vex }: Extras): Omit<PageInput, 'licenseTexts'> {
  return {
    title: options.title,
    css: `${assets.css}${themeCss(options.theme)}`,
    js: assets.js,
    graph: assets.graph,
    notices: assets.notices,
    lang: options.lang,
    ...(icon === null ? {} : { icon }),
    ...(options.edit ? {} : { edit: false }),
    ...(options.view === 'both' ? {} : { view: options.view }),
    ...(columns === null ? {} : { columns }),
    ...(vex.length === 0 ? {} : { vex: JSON.stringify(vex) }),
  };
}

export function inputWarnings({ replaced, inexactNumbers }: InputFacts, holder: string, prefix: string): string[] {
  return [
    ...(replaced ? [`${prefix}the input held invalid UTF-8, and those bytes were replaced with U+FFFD`] : []),
    ...(inexactNumbers > 0 ? [`${prefix}${inexactNumbers} ${inexactNumbers === 1 ? 'number' : 'numbers'} in the input cannot be carried exactly, and ${holder} holds a different value`] : []),
  ];
}

export function unmatchedWarnings(unmatched: readonly UnmatchedProduct[]): string[] {
  return [...new Set(unmatched.map(({ source, label }) => `${source}: ${label === '' ? 'a product without a package URL' : oneLine(label)} matches no package`))];
}
