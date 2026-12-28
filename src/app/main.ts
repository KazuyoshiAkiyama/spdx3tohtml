import { resolveLayout } from '../config/columns.ts';
import type { ColumnConfig } from '../config/schema.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { NO_VEX, type VexStatement } from '../model/vex.ts';
import { afterPaint } from './after-paint.ts';
import { graphAttach } from './graph-script.ts';
import { END_ID } from '../html/page.ts';
import { initialLang, text } from './i18n.ts';
import { messageOf, openKernel, turn } from './open.ts';
import { mount } from './page.ts';
import { pagePartsIn } from './page-parts.ts';
import { mountTabulator } from './table.ts';
import { validatorLoader } from './validator-script.ts';
import 'tabulator-tables/dist/css/tabulator.min.css';
import './style.css';

// Tabulator creates its rows in a timeout, so they are in the second frame.
const afterRows = (work: () => void): void => afterPaint(() => afterPaint(work));

async function start(root: HTMLElement): Promise<void> {
  const lang = initialLang(document);
  const say = (error: unknown): void => { root.textContent = text(lang, messageOf(error)); };
  if (typeof DecompressionStream === 'undefined' || typeof CompressionStream === 'undefined') {
    root.textContent = text(lang, 'oldBrowser');
    return;
  }
  const status = root.querySelector('[role="status"]')!;
  // A stopped load gives no DOMContentLoaded.
  if (document.readyState === 'loading') await new Promise((read) => document.addEventListener('readystatechange', read, { once: true }));
  try {
    if (!document.getElementById(END_ID)) throw new Error('The page is cut off');
    const parts = pagePartsIn(document), { columns, licenseTexts, vex } = parts;
    // The script, the opening and the first drawing are tasks of their own, so that none of them is long.
    await turn();
    const opened = await openKernel(vex ? JSON.parse(vex) as VexStatement[] : NO_VEX, say, (stage, step, steps) => { status.textContent = text(lang, 'opening', { stage: text(lang, stage), step, steps }); });
    await turn();
    mount({ root, ...opened, parts, lang, attachGraph: graphAttach(parts.graph), loadValidator: validatorLoader(parts.validator), turn, schedule: { soon: (task) => setTimeout(task, 0), afterPaint: afterRows }, grid: mountTabulator, clipboard: () => navigator.clipboard, ...(columns && { layout: resolveLayout(JSON.parse(columns) as ColumnConfig) }), ...(licenseTexts && { licenseTexts: JSON.parse(licenseTexts) as LicenseTexts }) });
  } catch (error) {
    console.error(error);
    say(error);
  }
}

void start(document.getElementById('app')!);
