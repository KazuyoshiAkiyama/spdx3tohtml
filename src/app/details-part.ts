// The details panel of the page on the kernel: what it asks for the selected element, and the edits of its fields.
import { consequenceText } from './delete-dialog.ts';
import { focusField, renderDetails } from './details-panel.ts';
import { rememberFocusTarget, tabStopsOf } from './focus.ts';
import { text } from './i18n.ts';
import { NO_NODE_ACTIONS, NO_RELATED } from './node-actions.ts';
import type { PageContext, tablePart } from './table-part.ts';
import { primaryType } from '../model/classify.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { hasPropertyCandidates } from '../model/suggest.ts';
import { nodeLabel } from '../model/tabs.ts';
import { candidatesOf, copyOf, detailsOf, impactOf } from '../kernel/index.ts';

const NO_ELEMENTS = { root: { '@graph': [] } };

export function detailsPart(section: HTMLElement, page: PageContext, { goTo, remove }: ReturnType<typeof tablePart>, licenseTexts: LicenseTexts | null) {
  const { side, edits, state, user } = page;
  // What the panel shows, and the label of its bar.
  let drawn = '', label = '';
  // The Tab key commits a field, and the commit draws the panel anew before the focus arrives.
  let leaving: (() => HTMLElement | null) | null = null;
  section.addEventListener('keydown', (event) => {
    leaving = null;
    if (event.key !== 'Tab') return;
    const stops = tabStopsOf(section).filter((stop) => stop.tabIndex >= 0), at = stops.findIndex((stop) => stop === event.target);
    const next = at < 0 ? undefined : stops[at + (event.shiftKey ? -1 : 1)];
    if (next) leaving = rememberFocusTarget(next);
  }, true);
  section.addEventListener('focusin', () => { leaving = null; });

  // A field whose edit is refused shows the stored value again.
  const apply = (make: () => boolean): void => {
    if (!page.allowEdit() || !state.edit(make)) drawn = '';
    page.render();
  };

  return {
    focusField: (key: string): void => focusField(section, key),
    leaving: (): HTMLElement | null => leaving?.() ?? null,
    // Gives the label.
    draw(): string {
      const { selected } = state.view(), lang = page.lang(), mode = page.screen().mode.kind, now = [side.facts().version, selected, lang, mode].join();
      if (now === drawn) return label;
      drawn = now;
      const { shown, related, loops } = selected === null ? { shown: null, related: NO_RELATED, loops: [] } : detailsOf(side, selected, licenseTexts);
      label = shown ? `${nodeLabel(shown.element)} · ${primaryType(shown.element)}` : text(lang, 'noneSelected');
      renderDetails(section, shown, NO_NODE_ACTIONS, related, {
        changes: [],
        copyOf: (node) => copyOf(side, node, loops),
        warning(node) {
          const impact = impactOf(side, node);
          return [consequenceText(impact, lang), impact.properties > 0 ? text(lang, 'propertiesAsk', { properties: impact.properties }) : ''].filter((part) => part !== '').join(' ');
        },
        taken: edits.isTaken,
        // Most values answer without a question about all elements.
        candidates: (type, key, value) => (typeof value === 'string' && (hasPropertyCandidates(NO_ELEMENTS, type, key, value) || candidatesOf(side, type, key).length > 0) ? () => candidatesOf(side, type, key) : undefined),
      }, lang, mode, {
        set: (key, value) => apply(() => edits.set({ index: selected!, key }, value)),
        removeKey: (key) => apply(() => edits.unset(selected!, key)),
        removeObject: page.drawing(remove),
        attempt: page.allowEdit,
        copy: page.copies.copy,
        related: user(goTo),
        select: user(state.select),
      });
      return label;
    },
  };
}
