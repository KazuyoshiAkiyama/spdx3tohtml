import type { Plan, Verdict } from './vulnerability-triage.mjs';
interface State { plan?: Plan; verdict?: Verdict; needs: Record<string, { result: string; outputs?: Record<string, string> }>; pulls?: { number: number; title: string; state: string; versions: string[] }[]; isOpen?: boolean }
export function issueText(state: State): string;
export function pullsText(state: Pick<State, 'plan' | 'pulls'>): string;
export function releaseText(state: State): string;
export function redMainText(state: State): string;
