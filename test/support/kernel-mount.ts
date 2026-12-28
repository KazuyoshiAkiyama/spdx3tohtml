import { readFileSync } from 'node:fs';
import type { PackedKernel } from '../../src/app/kernel-page.ts';
import type { Mounted, MountOptions } from '../../src/app/mount.ts';
import { mount as mountPage } from '../../src/app/page.ts';
import { exportPieces, perVersion, readFindings, type Kernel } from '../../src/kernel/index.ts';
import { newInstance, openText, runThrough } from '../../src/kernel/node.ts';
import { parseDocument, type SpdxDocument } from '../../src/model/document.ts';
import { indented, repoPath } from '../fixture.ts';
import { compareWith } from './kernel-older.ts';

let page: ReturnType<typeof mountPage> | undefined;

export const PACKED_KERNEL: PackedKernel = { packed: readFileSync(repoPath('dist', 'kernel.wasm.gz'), 'base64'), start: async () => newInstance() };

const exported = (side: Kernel): SpdxDocument => parseDocument(Buffer.concat([...exportPieces(side)]).toString());

// Stands in for src/app/mount.ts with PAGE=kernel.
export function mount({ root, document, parts, lang = 'en', mode = 'view', vex, grid, clipboard, host, now, searchDelay, layout, licenseTexts, nav, page: start, diff, attachGraph, loadValidator, schedule }: MountOptions): Mounted {
  page?.unmount();
  const side = openText(indented(document)), findings = runThrough(readFindings(side, vex)), read = perVersion<SpdxDocument>(side);
  const older = diff && { name: diff.name, given: compareWith(side, indented(diff.doc), vex) };
  page = mountPage({
    root, side, findings, older, kernel: PACKED_KERNEL, parts, lang, mode, grid, attachGraph, loadValidator,
    clipboard: () => clipboard ?? undefined, ...(searchDelay !== undefined && { searchDelay }), ...(layout && { layout }), ...(licenseTexts && { licenseTexts }), ...(nav !== undefined && { nav }),
    ...(start && { start }), ...(host && { host }), ...(now && { now }), ...(schedule && { schedule }),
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
