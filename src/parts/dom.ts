import { partSelector } from './embed.ts';
import { checkedRoot, countOf, DAMAGED, PartsError, rawPart, rawRoot, type FoundParts, type RawPart } from './format.ts';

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
  elementCount: number;
  jsonCharacters: number;
}

const attributesOf = (script: ScriptLike): Record<string, string> => Object.fromEntries(script.getAttributeNames().map((name) => [name, script.getAttribute(name) ?? '']));

const sum = (scripts: readonly ScriptLike[], name: string): number => scripts.reduce((total, script) => total + countOf(script.getAttribute(name) ?? undefined), 0);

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
    elementCount: sum(scripts, 'data-count'),
    jsonCharacters: sum(scripts, 'data-json'),
  };
}

// The count sizes the arrays of a reader, so a damaged count must fail before they are allocated.
export function checkedElementCount(found: PartsInDocument): number {
  const { count } = checkedRoot(found.root);
  if (count !== found.elementCount) throw new PartsError(DAMAGED);
  return count;
}
