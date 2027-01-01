import type { Plan, Verdict } from './vulnerability-triage.mjs';
interface State { plan?: Plan; verdict?: Verdict; needs: Record<string, { result: string; outputs?: Record<string, string> }>; pulls?: { number: number; title: string; state: string; versions: string[] }[] }
export function summaryOf(state: State): { title: string; text: string };
