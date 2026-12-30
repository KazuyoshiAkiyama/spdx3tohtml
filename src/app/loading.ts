// The screen before the document of an adapter is open: what the page waits for, and the button that cancels or tries again.
import type { Lang } from '../html/page.ts';
import { AdapterError, reasonOf, type Adapter, type Loaded } from './adapter.ts';
import { el } from './dom.ts';
import { text } from './i18n.ts';

export async function loadWith<T>(load: NonNullable<Adapter['load']>, name: string, open: (loaded: Loaded) => Promise<T>, { root, status, lang }: { root: HTMLElement; status: Element; lang: Lang }): Promise<T> {
  const button = el(document, 'button', { dataRole: 'adapter-button' });
  button.type = 'button';
  // A key that stays down would cancel and try again in turn.
  button.addEventListener('keydown', (event) => { if (event.repeat) event.preventDefault(); });
  root.append(button);
  const onPress = (key: 'cancel' | 'retry', act: () => void, signal: AbortSignal): void => {
    button.textContent = text(lang, key);
    // The second click of a double click would undo the first one.
    button.addEventListener('click', ({ detail }) => { if (!(detail > 1)) act(); }, { signal });
  };
  for (;;) {
    const ending = new AbortController(), request = new AbortController();
    let hadFocus = false;
    status.textContent = text(lang, 'adapterLoading', { name });
    const cancelled = new Promise<never>((_, reject) => {
      const cancel = (): void => {
        reject(new AdapterError('adapterCancelled'));
        request.abort();
      };
      onPress('cancel', cancel, ending.signal);
      // The browser can show this page again on Back.
      window.addEventListener('pagehide', cancel, { signal: ending.signal });
    });
    try {
      const loaded = await Promise.race([load(request.signal), cancelled]);
      hadFocus = document.activeElement === button;
      button.hidden = true;
      return await open(loaded).catch((error: unknown) => {
        // A trap of the kernel, whose own message means nothing to a reader.
        throw error instanceof WebAssembly.RuntimeError ? new AdapterError('stopped') : error;
      });
    } catch (error) {
      console.error(error);
      status.textContent = reasonOf(error, lang);
    } finally {
      ending.abort();
    }
    button.hidden = false;
    if (hadFocus) button.focus();
    const retrying = new AbortController();
    await new Promise<void>((retry) => onPress('retry', retry, retrying.signal));
    retrying.abort();
  }
}
