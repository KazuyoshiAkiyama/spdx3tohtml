// The start of the page on the kernel. The page of today starts in main.ts.
import { resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { parseNotices } from '../notice/notices.ts';
import { afterPaint } from './after-paint.ts';
import { graphAttach } from './graph-script.ts';
import { initialLang, text } from './i18n.ts';
import { messageOf, openKernel, turn } from './open-kernel.ts';
import { mount } from './page.ts';
import { mountTabulator } from './table.ts';
import { validatorLoader } from './validator-script.ts';
import { GRAPH_SCRIPT, VALIDATOR_SCRIPT } from '../html/page.ts';

// Tabulator creates its rows in a timeout, so they are in the second frame.
const afterRows = (work: () => void): void => afterPaint(() => afterPaint(work));

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  const say = (error: unknown): void => { root.textContent = text(lang, messageOf(error)); };
  if (typeof DecompressionStream === 'undefined') {
    root.textContent = text(lang, 'oldBrowser');
    return;
  }
  const textOf = (id: string): string => document.getElementById(id)?.textContent ?? '';
  const columns = textOf('column-config'), licenseTexts = textOf('license-texts');
  const view = root.getAttribute('data-view');
  try {
    // The script, the opening and the first drawing are tasks of their own, so that none of them is long.
    await turn();
    const opened = await openKernel(say);
    await turn();
    mount({ root, ...opened, title: document.title, icon: document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '', notices: parseNotices(document.getElementById('license-notices')!.textContent), lang, ...(root.getAttribute('data-edit') === 'off' && { mode: 'viewOnly' as const }), ...((view === 'table' || view === 'graph') && { views: view }), attachGraph: graphAttach(textOf(GRAPH_SCRIPT.id)), loadValidator: validatorLoader(textOf(VALIDATOR_SCRIPT.id)), turn, schedule: { soon: (task) => setTimeout(task, 0), afterPaint: afterRows }, grid: mountTabulator, clipboard: () => navigator.clipboard, ...(columns && { layout: resolveLayout(JSON.parse(columns) as ColumnConfig) }), ...(licenseTexts && { licenseTexts: JSON.parse(licenseTexts) as LicenseTexts }) });
  } catch (error) {
    console.error(error);
    say(error);
  }
}

void start(document.getElementById('app')!);
