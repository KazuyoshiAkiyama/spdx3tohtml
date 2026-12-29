// The colors of the package tree: what the vulnerabilities mean for each card, and how far the chosen one reaches.
import { action, el, selectedOption } from './dom.ts';
import { text, type CopyKey } from './i18n.ts';
import type { PageContext } from './page-context.ts';
import { impactOf, IMPACTS, mostSevere, spreads, type Impact } from '../model/impact.ts';
import { groupLabel } from '../model/vex.ts';
import { cardsAbove, cardsOf, type Flaw } from '../kernel/index.ts';

// `reached` is a card that needs or contains a package with the chosen vulnerability, at any depth.
type Mark = Impact | 'reached';
const LABEL: Record<Mark, CopyKey> = {
  affected: 'impactAffected', investigated: 'impactInvestigated', unassessed: 'impactUnassessed', fixed: 'impactFixed',
  unexplained: 'impactUnexplained', mitigated: 'impactMitigated', unreachable: 'impactUnreachable', absent: 'impactAbsent', reached: 'impactReached',
};

// A vulnerability of the element `node`.
export interface CardFlaw extends Flaw { node: number; impact: Impact }

export function cardImpacts(page: PageContext, host: HTMLElement, onChoose: (group: string) => void) {
  const { side, edits } = page, owner = host.ownerDocument;
  const say = (key: CopyKey, vars?: Record<string, string | number>): string => text(page.lang(), key, vars);
  const field = el(owner, 'label', { className: 'impact-field' }), title = el(owner, 'span'), select = el(owner, 'select', { dataRole: 'impact-choice' });
  const legend = el(owner, 'span', { className: 'impact-legend', dataRole: 'impact-legend' });
  field.append(title, select);
  const outside = el(owner, 'span', { dataRole: 'impacts-outside' }), toTable = action(owner, 'impacts-to-table', '', page.user(() => {
    page.send({ type: 'tab', tab: 'vulnerabilities' });
    page.showView('table');
  }), 'link');
  host.append(field, legend, outside, toTable);
  select.addEventListener('change', () => onChoose(selectedOption(select)?.value ?? ''));

  // The impacts of each vulnerability by card, under its `group`.
  let byGroup = new Map<string, Map<number, Impact[]>>();
  // `wanted` stays while an edit has removed the vulnerability, for an Undo.
  let wanted = '', chosen = '', reached = new Set<number>();
  // The options of the field, which are many in a large document, and their language. Another version makes them anew.
  let options = new Map<string, HTMLOptionElement>(), optionsLang = '';
  let present = new Set<Impact>(), all = new Map<number, CardFlaw[]>();

  const chip = (mark: Mark, count?: number): HTMLElement => {
    const made = el(owner, 'span', { className: 'impact', text: [say(LABEL[mark]), count].filter((part) => part !== undefined).join(' ') });
    made.dataset['impact'] = mark;
    return made;
  };
  // The cards of the chosen vulnerability, first those from which it spreads.
  const sources = (): { card: number; isSpreading: boolean }[] => Array.from(byGroup.get(chosen) ?? [], ([card, impacts]) => ({ card, isSpreading: impacts.some(spreads) }))
    .sort((a, b) => Number(b.isSpreading) - Number(a.isSpreading));

  function drawOptions(): void {
    const found = Array.from(byGroup, ([group, cards]) => ({ group, label: groupLabel(group), impact: mostSevere([...cards.values()].flat())! }));
    found.sort((a, b) => IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact) || (a.label < b.label ? -1 : 1));
    const rest = edits.given().flawCount - found.length;
    host.hidden = found.length + rest === 0;
    field.hidden = found.length === 0;
    outside.hidden = toTable.hidden = rest === 0;
    outside.textContent = say('impactOutside', { count: rest });
    toTable.textContent = say('impactToTable');
    title.textContent = say('tabVulnerabilities');
    const labels = [['', say('impactAll', { count: found.length })], ...found.map(({ group, label, impact }) => [group, `${label} · ${say(LABEL[impact])}`])] as const;
    options = new Map(labels.map(([group, label]) => {
      const made = el(owner, 'option', { text: label! });
      made.value = group!;
      return [group!, made];
    }));
    select.replaceChildren(...options.values());
    optionsLang = page.lang();
  }

  function choose(group: string): void {
    wanted = group;
    chosen = byGroup.has(group) ? group : '';
    reached = new Set(chosen === '' ? [] : cardsAbove(side, sources().flatMap(({ card, isSpreading }) => (isSpreading ? [card] : []))));
  }

  return {
    choose, sources,
    chosen: (): string => chosen,
    // The vulnerabilities of a card, the most severe first.
    of: (card: number): CardFlaw[] => [...all.get(card) ?? []].sort((a, b) => IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact)),
    // Another version of the document has other cards and can have other findings.
    settle(): void {
      const { flaws } = edits.given(), cards = cardsOf(side, [...flaws.keys()]);
      optionsLang = '';
      byGroup = new Map();
      all = new Map();
      for (const [at, [node, ofNode]] of [...flaws].entries()) {
        for (const card of cards[at]!) {
          for (const flaw of ofNode) {
            const { group } = flaw, impact = impactOf(flaw.status, flaw.justification), own = byGroup.get(group) ?? new Map<number, Impact[]>();
            const ofGroup = own.get(card) ?? [], ofCard = all.get(card) ?? [];
            ofGroup.push(impact);
            own.set(card, ofGroup);
            byGroup.set(group, own);
            ofCard.push({ ...flaw, node, impact });
            all.set(card, ofCard);
          }
        }
      }
      present = new Set([...all.values()].flat().map(({ impact }) => impact));
      choose(wanted);
    },
    mark(card: number, box: HTMLElement): void {
      const flaws = (all.get(card) ?? []).filter(({ group }) => chosen === '' || group === chosen), worst = mostSevere(flaws.map(({ impact }) => impact));
      const isReached = reached.has(card) && (worst === undefined || !spreads(worst));
      const mark = isReached ? 'reached' : worst;
      if (mark === undefined) return;
      box.dataset['impact'] = mark;
      if (isReached) box.append(chip('reached'));
      if (worst !== undefined) box.append(chip(worst, chosen === '' ? new Set(flaws.flatMap(({ impact, group }) => (impact === worst ? [group] : []))).size : undefined));
    },
    draw(): void {
      if (optionsLang !== page.lang()) drawOptions();
      const option = options.get(chosen)!;
      if (!option.selected) option.selected = true;
      const shown = chosen === '' ? present : new Set([...byGroup.get(chosen)!.values()].flat());
      legend.replaceChildren(...IMPACTS.filter((impact) => shown.has(impact)).map((impact) => chip(impact)), ...(reached.size === 0 ? [] : [chip('reached'), el(owner, 'span', { text: say('impactRange', { count: reached.size }) })]));
    },
  };
}
