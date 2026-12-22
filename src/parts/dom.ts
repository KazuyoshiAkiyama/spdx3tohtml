import { partSelector } from './embed.ts';
import { rawRoot, type FoundParts, type RawPart } from './format.ts';

interface ScriptLike {
  getAttribute(name: string): string | null;
  getAttributeNames(): string[];
  readonly textContent: string | null;
  remove(): void;
}

interface DocumentLike {
  getElementById(id: string): ScriptLike | null;
  querySelectorAll(selector: string): Iterable<ScriptLike>;
}

export interface PartsInDocument extends FoundParts {
  partCount: number;
  jsonCharacters: number;
}

const valueOf = (script: ScriptLike, name: string): string | undefined => script.getAttribute(name) ?? undefined;

export function takePartsFromDocument(document: DocumentLike, doc: string, rootId: string): PartsInDocument {
  const root = document.getElementById(rootId);
  const scripts = [...document.querySelectorAll(partSelector(doc))];
  return {
    root: root && rawRoot(Object.fromEntries(root.getAttributeNames().map((name) => [name, root.getAttribute(name) ?? ''])), root.textContent ?? ''),
    parts: (function* (): Generator<RawPart> {
      for (let script = scripts.shift(); script !== undefined; script = scripts.shift()) {
        yield { group: valueOf(script, 'data-group'), encoding: valueOf(script, 'data-encoding'), count: valueOf(script, 'data-count'), data: script.textContent ?? '' };
        script.remove();
      }
    })(),
    partCount: scripts.length,
    jsonCharacters: scripts.reduce((sum, script) => sum + Number(valueOf(script, 'data-json') ?? 0), 0),
  };
}
