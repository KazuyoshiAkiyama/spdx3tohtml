import type { TypeFamily } from '../model/classify.ts';
import { FAMILY_COLOR } from '../model/presentation.ts';
import { BADGE_FILL, BADGE_INK, HALO_COLOR, HALO_OPACITY, INK, SELECTED_BACKDROP } from './paint.ts';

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

const FAMILY_OF_COLOR = new Map<string, TypeFamily>(FAMILIES.map((family) => [FAMILY_COLOR[family], family]));

function variable(owner: Document, name: string): string | null {
  const view = owner.defaultView;
  if (typeof view?.getComputedStyle !== 'function' || !owner.documentElement) return null;
  const value = view.getComputedStyle(owner.documentElement).getPropertyValue(name).trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : null;
}

export function familyColor(owner: Document, family: TypeFamily): string {
  return variable(owner, `--node-${family}`) ?? FAMILY_COLOR[family];
}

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

export function haloFill(halo: string): string {
  const channel = (at: number): number => Number.parseInt(halo.slice(at, at + 2), 16);
  return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${HALO_OPACITY})`;
}
