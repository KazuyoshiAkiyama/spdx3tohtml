import type { Plan, Verdict } from './vulnerability-triage.mjs';
export function issueText(state: { plan?: Plan; verdict?: Verdict; needs: Record<string, { result: string; outputs?: Record<string, string> }> }): string;
