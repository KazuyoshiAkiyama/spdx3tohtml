import { readFileSync } from 'node:fs';
import type { PackedKernel } from '../../src/app/exported-files.ts';
import type { ClipboardApi } from '../../src/app/clipboard.ts';
import { mount as mountPage, type PageOptions } from '../../src/app/page.ts';
import type { ViewName } from '../../src/app/screen.ts';
import { exportPieces, perVersion, readFindings, type Kernel } from '../../src/kernel/index.ts';
import { newInstance, openText, runThrough } from '../../src/kernel/node.ts';
import { parseDocument, type SpdxDocument } from '../../src/model/document.ts';
import type { VexStatement } from '../../src/model/vex.ts';
import { indented, repoPath } from '../fixture.ts';
import { compareWith } from './kernel-older.ts';
import type { DiffBase } from '../today/diff-rows.ts';

export interface MountOptions extends Pick<PageOptions, 'root' | 'parts' | 'attachGraph' | 'loadValidator' | 'grid'>, Partial<Pick<PageOptions, 'lang' | 'mode' | 'layout' | 'licenseTexts' | 'host' | 'now' | 'searchDelay' | 'schedule' | 'nav' | 'turn'>> {
  document: SpdxDocument;
  vex?: readonly VexStatement[];
  diff?: DiffBase;
  clipboard?: ClipboardApi | null;
  page?: ViewName;
}

let page: ReturnType<typeof mountPage> | undefined;

export const PACKED_KERNEL: PackedKernel = { packed: readFileSync(repoPath('dist', 'kernel.wasm.gz'), 'base64'), start: async () => newInstance() };

const exported = (side: Kernel): SpdxDocument => parseDocument(Buffer.concat([...exportPieces(side)]).toString());

export function mount({ root, document, parts, lang = 'en', mode = 'view', vex, grid, clipboard, host, now, searchDelay, layout, licenseTexts, nav, page: start, diff, attachGraph, loadValidator, schedule, turn }: MountOptions): { getDocument(): SpdxDocument } {
  page?.unmount();
  const side = openText(indented(document)), findings = runThrough(readFindings(side, vex)), read = perVersion<SpdxDocument>(side);
  const older = diff && { name: diff.name, given: compareWith(side, indented(diff.doc), vex) };
  page = mountPage({
    root, side, findings, older, kernel: PACKED_KERNEL, parts, lang, mode, grid, attachGraph, loadValidator,
    clipboard: () => clipboard ?? undefined, ...(searchDelay !== undefined && { searchDelay }), ...(layout && { layout }), ...(licenseTexts && { licenseTexts }), ...(nav !== undefined && { nav }),
    ...(start && { start }), ...(host && { host }), ...(now && { now }), ...(schedule && { schedule }), ...(turn && { turn }),
  });
  read.set(document);
  return {
    // The document that was given until the first edit, and then one object for each version.
    getDocument() {
      const known = read.get() ?? exported(side);
      read.set(known);
      return known;
    },
  };
}
