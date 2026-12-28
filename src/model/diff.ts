import type { VexStatus } from './vex.ts';

export type Detail =
  | { kind: 'property'; key: string; before: readonly string[]; after: readonly string[] }
  | { kind: 'relationship'; change: 'added' | 'removed'; type: string; target: string }
  | { kind: 'vex'; vulnerability: string; before: VexStatus | null; after: VexStatus | null };

export interface DiffLine {
  sign: '+' | '-';
  text: string;
}

export function diffLineText(line: DiffLine): string {
  return `${line.sign} ${line.text}`;
}

export type MatchKey = 'spdxId' | 'packageUrl' | 'name' | 'content' | 'root';

export type Change =
  | { kind: 'added' }
  | { kind: 'removed' }
  | { kind: 'changed'; matchedBy: MatchKey | null; details: readonly Detail[] }
  | { kind: 'same'; matchedBy: MatchKey | null };

export type ChangeKind = Change['kind'];

export const MARKED_CHANGES = ['added', 'removed', 'changed'] as const satisfies readonly ChangeKind[];

export type MarkedChange = (typeof MARKED_CHANGES)[number];

type GraphPosition = number;
type EdgeKey = string;
type FindingKey = string;

export interface DiffSide {
  elements: ReadonlyMap<GraphPosition, Change>;
  edges: ReadonlyMap<EdgeKey, Change>;
  findings: ReadonlyMap<FindingKey, Change>;
}

type Lookup<K> = Pick<ReadonlyMap<K, Change>, 'get'>;

export interface ChangesAt {
  elements: Lookup<GraphPosition>;
  edges: Lookup<EdgeKey>;
  findings: Lookup<FindingKey>;
}

export interface DocumentDiff {
  before: DiffSide;
  after: DiffSide;
  newPositionOf: ReadonlyMap<GraphPosition, GraphPosition>;
}
