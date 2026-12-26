// The start of the page on the kernel, which scripts/kernel-page.mjs writes. The page of the command starts in main.ts.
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
  try {
    // The task that compiles this script has little time left for more.
    await turn();
    const opened = await openKernel(say);
    await turn();
    mount({ root, ...opened, title: document.title, notices: parseNotices(document.getElementById('license-notices')!.textContent), lang, grid: mountTabulator, clipboard: () => navigator.clipboard, hash: location.hash });
  } catch (error) {
    console.error(error);
    say(error);
  }
}

void start(document.getElementById('app')!);
