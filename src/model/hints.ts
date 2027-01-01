// Relationships that the schema and the model allow, and that say something else than their author means.
import { isKindOf, primaryType } from './classify.ts';
import { elementId, endpoints } from './document.ts';
import type { JsonObject } from './json.ts';
import { individualLabel } from './presentation.ts';
import { VEX_RELATIONSHIPS } from './vex.ts';

const KINDS = ['vex', 'license', 'self', 'none'] as const;

export interface Hint {
  graphIndex: number;
  id: string | undefined;
  kind: (typeof KINDS)[number];
  // The property that holds the cause.
  field: 'from' | 'to' | 'relationshipType';
  cls: string;
  relationshipType: string;
}

const LICENSE_TYPES = ['hasDeclaredLicense', 'hasConcludedLicense'];
const VEX_TYPE = new Map(Object.values(VEX_RELATIONSHIPS).map(({ type, relationshipType }) => [type, relationshipType]));

// Takes the members of @graph in parts, because a license can come after the relationship that names it.
export function hintFinder() {
  const hints: Hint[] = [], licenses = new Set<string>(), fromLicense: { hint: Hint; from: string[] }[] = [];
  return {
    read(members: readonly JsonObject[], start: number): void {
      for (const [at, member] of members.entries()) {
        const cls = primaryType(member), id = elementId(member), relationshipType = member['relationshipType'];
        if (id !== undefined && isKindOf(cls, 'simplelicensing_AnyLicenseInfo')) licenses.add(id);
        if (typeof relationshipType !== 'string') continue;
        const { from, to } = endpoints(member), hint = (kind: Hint['kind'], field: Hint['field']): Hint => ({ graphIndex: start + at, id, kind, field, cls, relationshipType });
        if ((VEX_TYPE.get(cls) ?? relationshipType) !== relationshipType) hints.push(hint('vex', 'relationshipType'));
        if (LICENSE_TYPES.includes(relationshipType)) fromLicense.push({ hint: hint('license', 'from'), from });
        const starts = new Set(from), ofNone = to.filter((end) => individualLabel(end) === 'NONE').length;
        if (to.some((end) => starts.has(end))) hints.push(hint('self', 'to'));
        if (ofNone > 0 && ofNone < to.length) hints.push(hint('none', 'to'));
      }
    },
    found: (): Hint[] => [...hints, ...fromLicense.flatMap(({ hint, from }) => (from.some((id) => licenses.has(id)) ? [hint] : []))]
      .sort((a, b) => a.graphIndex - b.graphIndex || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)),
  };
}
