import type { Mounted, MountOptions } from '../../src/app/mount.ts';
import { mount as mountPage } from '../../src/app/page.ts';
import { exportPieces, perVersion, readFindings, type Kernel } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import { parseDocument, type SpdxDocument } from '../../src/model/document.ts';
import { parseNotices } from '../../src/notice/notices.ts';
import { indented } from '../fixture.ts';

let page: ReturnType<typeof mountPage> | undefined;

const exported = (side: Kernel): SpdxDocument => parseDocument(Buffer.concat([...exportPieces(side)]).toString());

// Stands in for src/app/mount.ts with PAGE=kernel. The options that the page on the kernel does not have yet are left out.
export function mount({ root, document, parts, lang = 'en', mode = 'view', grid, clipboard, searchDelay, layout, licenseTexts, nav, page: start, attachGraph, loadValidator, schedule }: MountOptions): Mounted {
  page?.unmount();
  const side = openText(indented(document)), read = perVersion<SpdxDocument>(side);
  page = mountPage({
    root, side, findings: runThrough(readFindings(side)), title: parts.title, ...(parts.icon && { icon: parts.icon }), notices: parseNotices(parts.notices), lang, mode: parts.edit === false ? 'viewOnly' : mode, grid, attachGraph, loadValidator,
    clipboard: () => clipboard ?? undefined, ...(searchDelay !== undefined && { searchDelay }), ...(layout && { layout }), ...(licenseTexts && { licenseTexts }), ...(nav !== undefined && { nav }),
    ...(start && { start }), ...(parts.view && { views: parts.view }), ...(schedule && { schedule }),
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
