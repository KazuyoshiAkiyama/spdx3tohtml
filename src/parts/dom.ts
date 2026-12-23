import { partSelector } from './embed.ts';
import { countOf, rawPart, rawRoot, type FoundParts, type RawPart } from './format.ts';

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

const attributesOf = (script: ScriptLike): Record<string, string> => Object.fromEntries(script.getAttributeNames().map((name) => [name, script.getAttribute(name) ?? '']));

export function takePartsFromDocument(document: DocumentLike, doc: string, rootId: string): PartsInDocument {
  const root = document.getElementById(rootId);
  const scripts = [...document.querySelectorAll(partSelector(doc))];
  return {
    root: root && rawRoot(attributesOf(root), root.textContent ?? ''),
    parts: (function* (): Generator<RawPart> {
      for (let script = scripts.shift(); script !== undefined; script = scripts.shift()) {
        yield rawPart(attributesOf(script), script.textContent ?? '');
        script.remove();
      }
    })(),
    partCount: scripts.length,
    jsonCharacters: scripts.reduce((sum, script) => sum + countOf(script.getAttribute('data-json') ?? undefined), 0),
  };
}
