import { MAJOR_PROFILES } from './catalog.ts';
import { classAssignment } from './classify.ts';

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
