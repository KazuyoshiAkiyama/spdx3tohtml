import { elementId, renderUntilHeld, type StoredDocument } from '../model/document.ts';
import { positionsOf, relationshipRowCount, typeCounts } from '../model/facts.ts';
import { panelOf, type PanelSection } from '../model/tables.ts';
import { TAB_IDS, type TabId } from '../model/tabs.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';
import { panelView, tabBar, tabPanel } from './table-page.ts';

async function storedPanel(doc: StoredDocument): Promise<readonly PanelSection[]> {
  const at = doc.facts.tabRows.document[0];
  const { value, hold } = await renderUntilHeld(doc, (read) => panelOf({
    root: doc.root,
    document: at === undefined ? undefined : read(at),
    firstById(id) {
      for (const position of positionsOf(doc.facts, id)) {
        const obj = read(position);
        if (obj !== undefined && elementId(obj) === id) return { at: position, obj };
      }
      return undefined;
    },
    typeCounts: typeCounts(doc.facts),
  }));
  hold.release();
  return value;
}

export async function mountLarge(root: HTMLElement, doc: StoredDocument, options: { lang: Lang; diff: boolean }): Promise<void> {
  const { lang } = options;
  const owner = root.ownerDocument;
  const counts: Partial<Record<TabId, number>> = { ...Object.fromEntries(TAB_IDS.map((id) => [id, doc.facts.tabRows[id].length])), relationships: relationshipRowCount(doc.facts), vulnerabilities: undefined };
  const panel = await storedPanel(doc).catch((error: unknown) => {
    console.error(error);
    return null;
  });
  const page = owner.createElement('div');
  page.className = 'table-page';
  const notice = owner.createElement('p');
  notice.className = 'table-status';
  notice.setAttribute('role', 'status');
  const body = tabPanel(owner);
  const tabs = tabBar(owner, body, show);
  const tooLarge = (): void => {
    notice.textContent = text(lang, 'tooLargeYet');
  };
  function show(id: TabId): void {
    tabs.draw(lang, id, counts);
    const notes: string[] = [];
    if (options.diff) notes.push(text(lang, 'diffTooLargeYet'));
    if (id !== 'document') notes.push(text(lang, 'tooLargeYet'));
    else if (panel === null) notes.push(text(lang, 'panelFailed'));
    notice.textContent = notes.join(' ');
    body.replaceChildren(...(id === 'document' && panel !== null ? [panelView(owner, lang, panel, null, tooLarge)] : []));
  }
  page.append(tabs.element, notice, body);
  root.replaceChildren(page);
  show('document');
}
