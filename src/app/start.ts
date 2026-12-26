// The start of the page on the kernel, which scripts/kernel-page.mjs writes. The page of the command starts in main.ts.
import { resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import { parseNotices } from '../notice/notices.ts';
import { initialLang, text } from './i18n.ts';
import { openKernel, turn } from './open-kernel.ts';
import { mount } from './page.ts';
import { mountTabulator } from './table.ts';

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  // A browser of before the content security policy knew WebAssembly refuses the module as a CompileError.
  const say = (error: unknown): void => { root.textContent = text(lang, error instanceof WebAssembly.CompileError ? 'oldBrowser' : 'unreadable'); };
  if (typeof DecompressionStream === 'undefined' || typeof WebAssembly === 'undefined') {
    root.textContent = text(lang, 'oldBrowser');
    return;
  }
  const columns = document.getElementById('column-config')?.textContent ?? '';
  try {
    // The script, the opening and the first drawing are tasks of their own, so that none of them is long.
    await turn();
    const opened = await openKernel(say);
    await turn();
    mount({ root, ...opened, title: document.title, notices: parseNotices(document.getElementById('license-notices')!.textContent), lang, ...(root.getAttribute('data-edit') === 'off' && { mode: 'viewOnly' as const }), grid: mountTabulator, clipboard: () => navigator.clipboard, ...(columns && { layout: resolveLayout(JSON.parse(columns) as ColumnConfig) }) });
  } catch (error) {
    console.error(error);
    say(error);
  }
}

void start(document.getElementById('app')!);
