// The details panel of the page: what it asks for the selected element, and the edits of its fields.
import { consequenceText } from './delete-dialog.ts';
import { focusField, renderDetails, type JudgedPackage } from './details-panel.ts';
import { rememberFocusTarget, tabStopsOf } from './focus.ts';
import { text } from './i18n.ts';
import { NO_RELATED, nodeActionsKey, type NodeActions, type NodeHandlers } from './node-actions.ts';
import type { EditsPart } from './edits-part.ts';
import type { PageContext } from './page-context.ts';
import { changeLines } from '../model/diff-rows.ts';
import { primaryType } from '../model/classify.ts';
import type { LicenseTexts } from '../model/license-texts.ts';
import { elementId } from '../model/document.ts';
import { nodeLabel } from '../model/tabs.ts';
import { copyOf, detailsOf, elementAt, hasCandidates, impactOf } from '../kernel/index.ts';

export function detailsPart(section: HTMLElement, page: PageContext, licenseTexts: LicenseTexts | null, editor: Pick<EditsPart, 'set' | 'removeSelected' | 'judge' | 'judgeInChosenPackage'>, graph: (Pick<NodeHandlers, 'expand' | 'collapse'> & { openNeighbors(node: number): void }) | null) {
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
    if (!editor.set(make)) drawnKey = '';
    page.render();
  };

  function judgmentsOfVulnerability(selected: number | null): { packages: readonly JudgedPackage[]; addJudgment: (() => void) | undefined } {
    const { groups, flaws } = edits.given(), group = selected === null ? undefined : [...groups].find(([, { nodes }]) => nodes.includes(selected))?.[0], canEdit = page.screen().mode.kind !== 'viewOnly';
    if (group === undefined) return { packages: [], addJudgment: undefined };
    const found = [...flaws].flatMap(([node, own]) => own.filter((flaw) => flaw.group === group).map(({ said }): JudgedPackage => ({
      node, name: nodeLabel(elementAt(side, node)), said, judge: canEdit && edits.canJudge(group, node) ? page.drawing(() => editor.judge(group, node)) : undefined,
    })));
    const first = new Map(found.map(({ name, node }) => [name, node])), twice = new Set(found.filter(({ name, node }) => first.get(name) !== node).map(({ name }) => name));
    const packages = found.map((one) => (!twice.has(one.name) ? one : { ...one, name: `${one.name} (${elementId(elementAt(side, one.node)) ?? '?'})` }));
    return { packages, addJudgment: canEdit && edits.canName(group) ? page.drawing(() => editor.judgeInChosenPackage(group)) : undefined };
  }

  return {
    focusField: (key: string): void => focusField(section, key),
    leaving: (): HTMLElement | null => leaving?.() ?? null,
    draw(actions: NodeActions): string {
      const { selected } = state.view(), changes = side.changes(), lang = page.lang(), mode = page.screen().mode.kind, now = [side.facts().version, selected, lang, mode, JSON.stringify(nodeActionsKey(actions))].join();
      if (now === drawnKey) return label;
      drawnKey = now;
      const { shown, related } = selected === null ? { shown: null, related: NO_RELATED } : detailsOf(side, selected, licenseTexts);
      label = shown ? `${nodeLabel(shown.element)} · ${primaryType(shown.element)}` : text(lang, 'noneSelected');
      renderDetails(section, shown, actions, related, {
        changes: changes && selected !== null ? changeLines(changes, selected) : [],
        ...judgmentsOfVulnerability(selected),
        copyOf: (node) => copyOf(side, node),
        warning(node) {
          const impact = impactOf(side, node);
          return [consequenceText(impact, lang), impact.properties > 0 ? text(lang, 'propertiesAsk', { properties: impact.properties }) : ''].filter((part) => part !== '').join(' ');
        },
        taken: edits.isTaken,
        candidates: (type, key, value) => (typeof value === 'string' && hasCandidates(side, type, key, value) ? () => edits.candidates(type, key) : undefined),
      }, lang, mode, {
        set: (key, value) => apply(() => edits.set({ index: selected!, key }, value)),
        removeKey: (key) => apply(() => edits.unset(selected!, key)),
        removeObject: page.drawing(editor.removeSelected),
        attempt: page.allowEdit,
        copy: page.copies.copy,
        ...(graph && {
          graph: {
            openNeighbors: user(() => {
              graph.openNeighbors(selected!);
              page.showView('graph');
            }),
            expand: graph.expand,
            collapse: graph.collapse,
          },
        }),
        related: page.goTo,
        select: user((node: number) => state.select(node)),
      });
      return label;
    },
  };
}
