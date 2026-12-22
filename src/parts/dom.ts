import { partSelector } from './embed.ts';
import type { RawPart, RawRoot } from './format.ts';

const HEAP_PER_JSON_CHARACTER = 3;

interface ScriptLike {
  getAttribute(name: string): string | null;
  readonly textContent: string | null;
  remove(): void;
}

interface DocumentLike {
  getElementById(id: string): ScriptLike | null;
  querySelectorAll(selector: string): Iterable<ScriptLike>;
}

export interface PartsInDocument {
  root: RawRoot | null;
  parts: Iterable<RawPart>;
  partCount: number;
  estimatedHeap: number;
}

const valueOf = (script: ScriptLike, name: string): string | undefined => script.getAttribute(name) ?? undefined;

// Each part removes its script, and lets go of it, once read, so that the text of the part does not stay in memory.
export function partsInDocument(document: DocumentLike, doc: string, rootId: string): PartsInDocument {
  const root = document.getElementById(rootId);
  const scripts = [...document.querySelectorAll(partSelector(doc))];
  return {
    root: root && { version: valueOf(root, 'data-version'), count: valueOf(root, 'data-count'), json: root.textContent ?? '' },
    parts: (function* () {
      for (let script = scripts.shift(); script !== undefined; script = scripts.shift()) {
        yield { group: valueOf(script, 'data-group'), encoding: valueOf(script, 'data-encoding'), count: valueOf(script, 'data-count'), data: script.textContent ?? '' };
        script.remove();
      }
    })(),
    partCount: scripts.length,
    estimatedHeap: scripts.reduce((sum, script) => sum + Number(valueOf(script, 'data-json') ?? 0), 0) * HEAP_PER_JSON_CHARACTER,
  };
}
