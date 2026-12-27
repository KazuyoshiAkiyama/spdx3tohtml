import { readFileSync } from 'node:fs';
import type { PackedKernel } from '../../src/app/kernel-page.ts';
import type { Mounted, MountOptions } from '../../src/app/mount.ts';
import { mount as mountPage } from '../../src/app/page.ts';
import { exportPieces, perVersion, readFindings, type Kernel } from '../../src/kernel/index.ts';
import { newInstance, openText, runThrough } from '../../src/kernel/node.ts';
import { parseDocument, type SpdxDocument } from '../../src/model/document.ts';
import { indented, repoPath } from '../fixture.ts';

let page: ReturnType<typeof mountPage> | undefined;

export const PACKED_KERNEL: PackedKernel = { packed: readFileSync(repoPath('dist', 'kernel.wasm.gz'), 'base64'), start: async () => newInstance() };

const exported = (side: Kernel): SpdxDocument => parseDocument(Buffer.concat([...exportPieces(side)]).toString());

// Stands in for src/app/mount.ts with PAGE=kernel. The options that the page on the kernel does not have yet are left out.
export function mount({ root, document, parts, lang = 'en', mode = 'view', vex, grid, clipboard, host, now, searchDelay, layout, licenseTexts, nav, page: start, attachGraph, loadValidator, schedule }: MountOptions): Mounted {
  page?.unmount();
  const side = openText(indented(document)), read = perVersion<SpdxDocument>(side);
  page = mountPage({
    root, side, findings: runThrough(readFindings(side, vex)), kernel: PACKED_KERNEL, parts, lang, mode, grid, attachGraph, loadValidator,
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
