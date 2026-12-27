import { GRAPH_SCRIPT } from '../html/page.ts';
import type { GraphAttach } from './graph-binding.ts';

declare global {
  var Spdx3ToHtmlGraph: typeof import('./graph.ts') | undefined;
}

// A script element added at run time runs at once, under script-src 'unsafe-inline' alone.
export function runScript(code: string): void {
  const script = document.createElement('script');
  script.textContent = code;
  document.head.append(script);
}

// `code` runs when the first graph is drawn.
export const graphAttach = (code: string): GraphAttach => (...args) => {
  if (!globalThis[GRAPH_SCRIPT.global]) runScript(code);
  return globalThis[GRAPH_SCRIPT.global]!.attachSigma(...args);
};
