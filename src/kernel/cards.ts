// The questions of the package view about the cards of packages, which kernel/src/exports/cards.rs answers.
import { wordsAsBytes, type Kernel } from './kernel.ts';
import { needle, ranksOf, textsAt, weights } from './view.ts';

export type Section = 'installed' | 'build' | 'sources' | 'distribution';
// The packages that one maker produced, or something that they depend on and that is not in the document. `card` is a number that only this version of the document has, and `node` is the element that stands for the card, or null if it is not in the document. Its name is its id then. `purpose` is its primaryPurpose, or '', and `sections` has the number of members of each one.
export interface Card { card: number; node: number | null; name: string; version: string; purpose: string; sections: Record<Section, number>; children: number; isInferred: boolean }
export type OutsideScope = 'build' | 'development' | 'test' | 'design';
// `via` is the split package that alone causes the dependency, and `outsideFor` is what the card needs it for if that is not in the product.
export interface Child extends Card { via: string | null; outsideFor: OutsideScope | null }
// `inside` is the package that contains the card.
export interface OutsideCard extends Card { inside: string | null }
export interface CardList<T> { items: T[]; total: number }
// Beside the numbers of cards, those of the recipes and the sources that are on no card.
export interface CardFacts { cards: number; outside: number; idleRecipes: number; unusedSources: number }
// Another card that a card depends on, or that depends on it, with the relationships between them. `scope` is '' for one without a scope, and `via` is as in `Child`.
export interface Tie { card: number; node: number | null; name: string; version: string; via: string | null; kinds: { type: string; scope: string }[] }
// `files` is a count, and 0 for an element that is not a package.
export interface Member { node: number; isInferred: boolean; files: number }
export interface PackageFile { node: number; name: string }

// The first question about a version makes its cards.
function ask<T>(kernel: Kernel, name: string, args: readonly number[] = [], input?: string | readonly number[]): T {
  const { call, put, list, text } = kernel.calls;
  put(weights());
  call('make_cards', 0);
  const ends = list(0);
  if (ends.length > 0) {
    put(wordsAsBytes(ranksOf(textsAt(kernel, ends))));
    call('make_cards', 1);
  }
  if (input !== undefined) put(typeof input === 'string' ? new TextEncoder().encode(input) : wordsAsBytes(input));
  call(name, ...args);
  return JSON.parse(text()) as T;
}

export const cardFacts = (kernel: Kernel): CardFacts => ask(kernel, 'card_facts');
// The roots of the tree.
export const topCards = (kernel: Kernel, from: number, count: number): CardList<Card> => ask(kernel, 'top_cards', [from, count]);
// The cards that no root leads to.
export const outsideCards = (kernel: Kernel, from: number, count: number): CardList<OutsideCard> => ask(kernel, 'outside_cards', [from, count]);
// Those that are not in the product come last.
export const childrenOf = (kernel: Kernel, card: number, from: number, count: number): CardList<Child> => ask(kernel, 'child_cards', [card, from, count]);
// By the names of the cards and of the elements that are joined in them.
export const searchCards = (kernel: Kernel, query: string, from: number, count: number): CardList<Card> => ask(kernel, 'search_cards', [from, count], needle(query));
// The card with an element, or null.
export const cardOf = (kernel: Kernel, node: number): number | null => ask(kernel, 'card_with', [node]);
// All cards that each of some elements is on. A source or a recipe can be on several.
export const cardsOf = (kernel: Kernel, nodes: readonly number[]): number[][] => ask(kernel, 'cards_with', [], nodes);
// The first one is for the ways in the product, and the second one for what only a way outside it gives, through a dependency with an `OutsideScope`.
export type Ways<T> = [T, T];
// The cards from which the tree leads to one of these. The first list includes these cards.
export const cardsAbove = (kernel: Kernel, cards: readonly number[]): Ways<number[]> => (cards.length === 0 ? [[], []] : ask(kernel, 'cards_above', [], cards));
export const nearestBelow = (kernel: Kernel, card: number, wanted: readonly number[]): Ways<number[]> => (wanted.length === 0 ? [[], []] : ask(kernel, 'cards_below', [card], wanted));
export interface RankedFlaw { card: number; group: number; severity: number }
// The worst of what cards below have: how many groups have this severity, the nearest card with one of them, and how many other cards have one of these groups. What the card has itself does not count, and outside the product neither does what is as severe in the product.
export interface ImpactBelow { severity: number; count: number; nearest: number; others: number }
export const impactsOnlyFromBelow = (kernel: Kernel, cards: readonly number[], flaws: readonly RankedFlaw[]): Ways<ImpactBelow | null>[] => ask(kernel, 'impacts_below', [cards.length], [...cards, ...flaws.flatMap(({ card, group, severity }) => [card, group, severity])]);
// The names on the shortest way from a card to one that it leads to, with both.
export const wayDown = (kernel: Kernel, from: number, to: number): string[] => ask(kernel, 'way_down', [from, to]);
export const cardsNamed = (kernel: Kernel, cards: readonly number[]): { node: number; name: string }[] => ask(kernel, 'cards_named', [], cards);
// The shortest way from a root with both ends, or only the card if no root leads to it.
export const pathTo = (kernel: Kernel, card: number): number[] => ask(kernel, 'path_to_card', [card]);
export const sectionsOf = (kernel: Kernel, card: number): Record<Section, Member[]> => ask(kernel, 'card_sections', [card]);
export const filesOf = (kernel: Kernel, node: number, query: string, from: number, count: number): CardList<PackageFile> => ask(kernel, 'package_files', [node, from, count], needle(query));
// Those that only one split package causes come last.
export const needsOf = (kernel: Kernel, card: number): Tie[] => ask(kernel, 'card_ties', [card, 0]);
export const neededBy = (kernel: Kernel, card: number): Tie[] => ask(kernel, 'card_ties', [card, 1]);
