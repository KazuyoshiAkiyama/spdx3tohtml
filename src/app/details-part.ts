// The details panel of the page on the kernel: what it asks for the selected element, and the edits of its fields.
import { consequenceText } from './delete-dialog.ts';
import { focusField, renderDetails } from './details-panel.ts';
import { rememberFocusTarget, tabStopsOf } from './focus.ts';
import { text } from './i18n.ts';
import { NO_NODE_ACTIONS, NO_RELATED } from './node-actions.ts';
import type { PageContext } from './page-context.ts';
import { primaryType } from '../model/classify.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { nodeLabel } from '../model/tabs.ts';
import { candidatesOf, copyOf, detailsOf, hasCandidates, impactOf } from '../kernel/index.ts';

export function detailsPart(section: HTMLElement, page: PageContext, licenseTexts: LicenseTexts | null) {
  const { side, edits, state, user } = page;
  let drawnKey = '', label = '';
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
    if (!page.allowEdit() || !state.edit(make)) drawnKey = '';
    page.render();
  };

  return {
    focusField: (key: string): void => focusField(section, key),
    leaving: (): HTMLElement | null => leaving?.() ?? null,
    draw(): string {
      const { selected } = state.view(), lang = page.lang(), mode = page.screen().mode.kind, now = [side.facts().version, selected, lang, mode].join();
      if (now === drawnKey) return label;
      drawnKey = now;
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
        candidates: (type, key, value) => (typeof value === 'string' && hasCandidates(side, type, key, value) ? () => candidatesOf(side, type, key) : undefined),
      }, lang, mode, {
        set: (key, value) => apply(() => edits.set({ index: selected!, key }, value)),
        removeKey: (key) => apply(() => edits.unset(selected!, key)),
        removeObject: page.drawing(page.remove),
        attempt: page.allowEdit,
        copy: page.copies.copy,
        related: user(page.goTo),
        select: user(state.select),
      });
      return label;
    },
  };
}
