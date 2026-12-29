// The colors of the package tree: what the vulnerabilities mean for each card, and how far the chosen one reaches.
import { action, el, selectedOption } from './dom.ts';
import { text, type CopyKey } from './i18n.ts';
import type { PageContext } from './page-context.ts';
import { impactOf, IMPACTS, mostSevere, spreads, type Impact } from '../model/impact.ts';
import { groupLabel } from '../model/vex.ts';
import { cardsAbove, cardsBelow, cardsNamed, cardsOf, type Flaw } from '../kernel/index.ts';

// `reached` is a card that needs or contains a package with the chosen vulnerability, at any depth.
type Mark = Impact | 'reached';
export const IMPACT_LABEL: Record<Mark, CopyKey> = {
  affected: 'impactAffected', investigated: 'impactInvestigated', unassessed: 'impactUnassessed', fixed: 'impactFixed',
  unexplained: 'impactUnexplained', mitigated: 'impactMitigated', unreachable: 'impactUnreachable', absent: 'impactAbsent', reached: 'impactReached',
};

// A vulnerability of the element `node`.
export interface CardFlaw extends Flaw { node: number; impact: Impact }

// A vulnerability that can reach a card from one below it: `from` is the nearest card where it is most severe, and `others` the number of the other ones.
export interface Reaching { flaw: CardFlaw; from: number; others: number }

const severity = ({ impact }: { impact: Impact }): number => IMPACTS.indexOf(impact);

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

  // The cards with an own vulnerability that spreads, with their elements and names, and for each card on the screen those that it leads to, the nearest first.
  // Each vulnerability of a card is there once, with its most severe impact.
  let spreading = new Map<number, CardFlaw[]>(), named = new Map<number, { node: number; name: string }>(), below = new Map<number, number[]>();
  // What the cards on the screen say about those below them, while no vulnerability is chosen.
  let summaries = new Map<number, { worst: Impact; count: number; from: number[] } | null>();

  function look(cards: readonly number[]): void {
    const missing = cards.filter((card) => !below.has(card));
    if (missing.length === 0 || spreading.size === 0) return;
    for (const [at, found] of cardsBelow(side, missing, [...spreading.keys()]).entries()) below.set(missing[at]!, found);
  }

  // One for each vulnerability, without those that the card has itself.
  function reaching(card: number): Reaching[] {
    look([card]);
    const own = new Set(spreading.get(card)?.map(({ group }) => group)), found = new Map<string, Reaching>();
    for (const from of below.get(card) ?? []) {
      for (const flaw of spreading.get(from)!) {
        const known = found.get(flaw.group);
        if (known) {
          known.others += 1;
          if (severity(flaw) < severity(known.flaw)) Object.assign(known, { flaw, from });
        } else if (!own.has(flaw.group)) found.set(flaw.group, { flaw, from, others: 0 });
      }
    }
    return [...found.values()].sort((a, b) => severity(a.flaw) - severity(b.flaw));
  }

  function summary(card: number): { worst: Impact; count: number; from: number[] } | null {
    let known = summaries.get(card);
    if (known === undefined) {
      const all = reaching(card), worst = all[0]?.flaw.impact, those = all.filter(({ flaw }) => flaw.impact === worst);
      known = worst === undefined ? null : { worst, count: those.length, from: [...new Set(those.map(({ from }) => from))] };
      summaries.set(card, known);
    }
    return known;
  }

  const nameOf = (card: number): string => named.get(card)!.name;
  const origin = ([first, ...others]: readonly number[]): string => (others.length === 0 ? nameOf(first!) : say('impactOrigins', { name: nameOf(first!), count: others.length }));

  const chip = (mark: Mark, words = say(IMPACT_LABEL[mark])): HTMLElement => {
    const made = el(owner, 'span', { className: 'impact', text: words });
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
    const labels = [['', say('impactAll', { count: found.length })], ...found.map(({ group, label, impact }) => [group, `${label} · ${say(IMPACT_LABEL[impact])}`])] as const;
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
    choose, sources, look, reaching,
    // The element that stands for a card with a vulnerability that spreads.
    nodeOf: (card: number): number => named.get(card)!.node,
    chosen: (): string => chosen,
    // The vulnerabilities of a card, the most severe first.
    of: (card: number): CardFlaw[] => [...all.get(card) ?? []].sort((a, b) => severity(a) - severity(b)),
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
      spreading = new Map([...all].flatMap(([card, own]) => {
        const those = own.filter(({ impact }) => spreads(impact)).sort((a, b) => severity(b) - severity(a));
        return those.length === 0 ? [] : [[card, [...new Map(those.map((one) => [one.group, one])).values()]]];
      }));
      const cardsOfThem = [...spreading.keys()];
      named = new Map(cardsNamed(side, cardsOfThem).map((one, at) => [cardsOfThem[at]!, one]));
      below = new Map();
      summaries = new Map();
      present = new Set([...all.values()].flat().map(({ impact }) => impact));
      choose(wanted);
    },
    mark(card: number, box: HTMLElement): void {
      const flaws = (all.get(card) ?? []).filter(({ group }) => chosen === '' || group === chosen), worst = mostSevere(flaws.map(({ impact }) => impact));
      const isReached = reached.has(card) && (worst === undefined || !spreads(worst));
      const mark = isReached ? 'reached' : worst;
      if (mark !== undefined) box.dataset['impact'] = mark;
      if (isReached) {
        const from = below.get(card)!.filter((one) => byGroup.get(chosen)!.get(one)?.some(spreads));
        box.append(chip('reached', say('impactReachedFrom', { from: origin(from) })));
      }
      if (worst !== undefined) box.append(chip(worst, chosen === '' ? `${say(IMPACT_LABEL[worst])} ${new Set(flaws.flatMap(({ impact, group }) => (impact === worst ? [group] : []))).size}` : undefined));
      const under = chosen === '' ? summary(card) : null;
      if (under) box.append(el(owner, 'span', { className: 'impact impact-below', text: say('impactBelow', { impact: say(IMPACT_LABEL[under.worst]), count: under.count, from: origin(under.from) }) }));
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
