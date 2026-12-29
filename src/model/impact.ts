import type { VexStatus } from './vex.ts';

// What a finding means for its package, the most severe first. The last four are `not_affected`, by its justification.
export const IMPACTS = ['affected', 'investigated', 'unassessed', 'fixed', 'unexplained', 'mitigated', 'unreachable', 'absent'] as const;
export type Impact = (typeof IMPACTS)[number];

// By the names of SPDX in lower case. Those of OpenVEX are the same with underscores.
const BY_JUSTIFICATION: Readonly<Record<string, Impact>> = {
  componentnotpresent: 'absent',
  vulnerablecodenotpresent: 'absent',
  vulnerablecodenotinexecutepath: 'unreachable',
  vulnerablecodecannotbecontrolledbyadversary: 'unreachable',
  inlinemitigationsalreadyexist: 'mitigated',
};

export function impactOf(status: VexStatus | undefined, justification: string): Impact {
  if (status === undefined) return 'unassessed';
  if (status === 'under_investigation') return 'investigated';
  if (status !== 'not_affected') return status;
  return BY_JUSTIFICATION[justification.replaceAll('_', '').toLowerCase()] ?? 'unexplained';
}

// Whether the packages that need the package can have the vulnerability through it.
export const spreads = (impact: Impact): boolean => IMPACTS.indexOf(impact) <= IMPACTS.indexOf('unassessed');

export const mostSevere = (impacts: Iterable<Impact>): Impact | undefined => {
  const found = new Set(impacts);
  return IMPACTS.find((impact) => found.has(impact));
};
