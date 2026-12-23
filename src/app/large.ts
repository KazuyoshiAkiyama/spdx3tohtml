import { elementAt, elementId, resolved, type StoredDocument } from '../model/document.ts';
import { positionsOf, relationshipRows } from '../model/facts.ts';
import { panelOf, type PanelSection } from '../model/tables.ts';
import { TAB_IDS, type TabId } from '../model/tabs.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';
import { panelView, TAB_LABEL } from './table-page.ts';

function storedPanel(doc: StoredDocument): Promise<readonly PanelSection[]> {
  const typeCounts = new Map<string, number>();
  const perCode = new Float64Array(doc.facts.typeNames.length);
  for (const code of doc.facts.type) perCode[code] = (perCode[code] ?? 0) + 1;
  doc.facts.typeNames.forEach((name, code) => {
    if (perCode[code]) typeCounts.set(name, perCode[code]);
  });
  const at = doc.facts.tabRows.document[0];
  const render = (): readonly PanelSection[] => panelOf({
    root: doc.root,
    document: at === undefined ? undefined : elementAt(doc, at),
    element(id) {
      for (const position of positionsOf(doc.facts, id)) {
        const obj = elementAt(doc, position);
        if (elementId(obj) === id) return { at: position, obj };
      }
      return undefined;
    },
    typeCounts,
  });
  return resolved(doc, render).then(({ value, hold }) => {
    hold.release();
    return value;
  });
}

// Until each feature reads the store (U3 to U11), a document past the heap guard shows its tab counts and the Document panel, and every other view says that it is not available yet.
export async function mountLarge(root: HTMLElement, doc: StoredDocument, lang: Lang): Promise<void> {
  const owner = root.ownerDocument;
  const number = new Intl.NumberFormat(lang);
  // The rows of the Vulnerabilities tab come from VEX, which this view does not read yet.
  const counts: Partial<Record<TabId, number>> = { ...Object.fromEntries(TAB_IDS.map((id) => [id, doc.facts.tabRows[id].length])), relationships: relationshipRows(doc.facts), vulnerabilities: undefined };
  const panel = await storedPanel(doc);
  const page = owner.createElement('div');
  page.className = 'table-page';
  const tabs = owner.createElement('div');
  tabs.className = 'tab-bar';
  tabs.setAttribute('role', 'tablist');
  const notice = owner.createElement('p');
  notice.className = 'table-status';
  notice.setAttribute('role', 'status');
  const body = owner.createElement('div');
  body.className = 'table-body';
  body.id = 'table-panel';
  body.setAttribute('role', 'tabpanel');
  const unavailable = (): void => {
    notice.textContent = text(lang, 'tooLargeYet');
  };
  const buttons = TAB_IDS.map((id) => {
    const tab = owner.createElement('button');
    tab.type = 'button';
    tab.className = 'tab';
    tab.id = `tab-${id}`;
    tab.dataset['tab'] = id;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', body.id);
    const label = owner.createElement('span');
    label.textContent = text(lang, TAB_LABEL[id]);
    tab.append(label);
    const count = counts[id];
    if (count !== undefined) {
      const shown = owner.createElement('span');
      shown.className = 'tab-count';
      shown.textContent = number.format(count);
      tab.append(shown);
    }
    tab.addEventListener('click', () => show(id));
    tabs.append(tab);
    return tab;
  });
  function show(id: TabId): void {
    for (const tab of buttons) tab.setAttribute('aria-selected', tab.dataset['tab'] === id ? 'true' : 'false');
    body.setAttribute('aria-labelledby', `tab-${id}`);
    notice.textContent = id === 'document' ? '' : text(lang, 'tooLargeYet');
    body.replaceChildren(...(id === 'document' ? [panelView(owner, lang, panel, null, unavailable)] : []));
  }
  page.append(tabs, notice, body);
  root.replaceChildren(page);
  show('document');
}
