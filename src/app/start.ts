// The start of the page on the kernel, which is in the page that src/convert/kernel-stream.ts writes. The page of today starts in main.ts.
import { parseNotices } from '../notice/notices.ts';
import { initialLang, text } from './i18n.ts';
import { messageOf, openKernel, turn } from './open-kernel.ts';
import { mount } from './page.ts';
import { mountTabulator } from './table.ts';

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  const say = (error: unknown): void => { root.textContent = text(lang, messageOf(error)); };
  if (typeof DecompressionStream === 'undefined') {
    root.textContent = text(lang, 'oldBrowser');
    return;
  }
  try {
    // The script, the opening and the first drawing are tasks of their own, so that none of them is long.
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
