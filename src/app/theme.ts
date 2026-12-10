import { FAMILY_COLOR, type TypeFamily } from '../model/presentation.ts';
import { BADGE_FILL, BADGE_INK, HALO_COLOR, HALO_OPACITY, INK, SELECTED_BACKDROP } from './paint.ts';

// The colors that the graph draws with. The stylesheet of the page holds
// them as CSS variables, so that a theme changes the canvas with the rest
// of the page. The values here are those of the default theme, and they
// stand in where a variable cannot be read, as in a DOM without styles.
export interface GraphColors {
  ink: string;
  halo: string;
  selected: string;
  badge: string;
  badgeInk: string;
}

const GRAPH_DEFAULT: GraphColors = {
  ink: INK,
  halo: HALO_COLOR,
  selected: SELECTED_BACKDROP,
  badge: BADGE_FILL,
  badgeInk: BADGE_INK,
};

const GRAPH_VARIABLE: Record<keyof GraphColors, string> = {
  ink: '--graph-ink',
  halo: '--graph-halo',
  selected: '--graph-selected',
  badge: '--graph-badge',
  badgeInk: '--graph-badge-ink',
};

const FAMILIES: readonly TypeFamily[] = ['software', 'security', 'license', 'agent', 'document', 'ai', 'dataset', 'build', 'extension', 'core', 'other'];

// The family that the model gave a node, found again from its color: the
// model names a color, and each family has its own.
const FAMILY_OF_COLOR = new Map<string, TypeFamily>(FAMILIES.map((family) => [FAMILY_COLOR[family], family]));

// A variable of the page as #rrggbb, or null where it is not set to one.
function variable(owner: Document, name: string): string | null {
  const view = owner.defaultView;
  if (typeof view?.getComputedStyle !== 'function' || !owner.documentElement) return null;
  const value = view.getComputedStyle(owner.documentElement).getPropertyValue(name).trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : null;
}

export function familyColor(owner: Document, family: TypeFamily): string {
  return variable(owner, `--node-${family}`) ?? FAMILY_COLOR[family];
}

// The color of a node in the theme of the page, from the color that the
// model gave it. A color that is not the color of a family is kept.
export function nodeColor(owner: Document, color: string): string {
  const family = FAMILY_OF_COLOR.get(color);
  return family === undefined ? color : familyColor(owner, family);
}

export function graphColors(owner: Document): GraphColors {
  return {
    ink: variable(owner, GRAPH_VARIABLE.ink) ?? GRAPH_DEFAULT.ink,
    halo: variable(owner, GRAPH_VARIABLE.halo) ?? GRAPH_DEFAULT.halo,
    selected: variable(owner, GRAPH_VARIABLE.selected) ?? GRAPH_DEFAULT.selected,
    badge: variable(owner, GRAPH_VARIABLE.badge) ?? GRAPH_DEFAULT.badge,
    badgeInk: variable(owner, GRAPH_VARIABLE.badgeInk) ?? GRAPH_DEFAULT.badgeInk,
  };
}

// The halo behind a label: the color of the stage, a little clear.
export function haloFill(halo: string): string {
  const channel = (at: number): number => Number.parseInt(halo.slice(at, at + 2), 16);
  return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${HALO_OPACITY})`;
}
