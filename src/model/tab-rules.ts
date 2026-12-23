import { MAJOR_PROFILES } from './catalog.ts';
import { classAssignment } from './classify.ts';
import type { KnownColumnId } from './tables.ts';
import type { GridTab } from './tabs.ts';

export const WHOLE_DOCUMENT_COLUMNS: Readonly<Record<GridTab, readonly string[]>> = {
  packages: ['vex', 'concluded', 'declared', 'notice', 'files', 'dependencyCount', 'dependencies', 'vulnerabilities'],
  files: ['package', 'concluded', 'declared'],
  licenses: ['usedBy'],
  vulnerabilities: [],
  relationships: [],
  other: [],
} satisfies Record<GridTab, readonly KnownColumnId[]>;

export function needsWholeDocument(tab: GridTab, column: string): boolean {
  return WHOLE_DOCUMENT_COLUMNS[tab].includes(column);
}

const PROFILE_ORDER: readonly string[] = MAJOR_PROFILES;

const TYPE_ORDER = new Intl.Collator('en');

function profileRank(type: string): number {
  const profile = classAssignment(type)?.profile;
  const rank = profile === undefined ? -1 : PROFILE_ORDER.indexOf(profile);
  return rank < 0 ? PROFILE_ORDER.length : rank;
}

export function otherOrder(positions: Uint32Array, typeOf: (position: number) => string): Uint32Array {
  const ranks = new Map<string, number>();
  const rank = (position: number): number => {
    const type = typeOf(position);
    let known = ranks.get(type);
    if (known === undefined) ranks.set(type, (known = profileRank(type)));
    return known;
  };
  return positions.slice().sort((left, right) => rank(left) - rank(right) || TYPE_ORDER.compare(typeOf(left), typeOf(right)) || left - right);
}
