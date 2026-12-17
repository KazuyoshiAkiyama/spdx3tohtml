import { bareObject } from '../model/json.ts';
import { oneLine } from './one-line.ts';

export function rootKeyProblem(keys: readonly string[]): string | null {
  const parsed = bareObject();
  for (const key of keys) {
    if (Object.hasOwn(parsed, key)) return `The key ${oneLine(JSON.stringify(key))} appears more than once in the root. Each key of the root must appear once`;
    parsed[key] = null;
  }
  const at = Object.keys(parsed).findIndex((key, index) => key !== keys[index]);
  if (at < 0) return null;
  return `The key ${oneLine(JSON.stringify(Object.keys(parsed)[at]))} of the root is a whole number, so JavaScript lists it before ${oneLine(JSON.stringify(keys[at]))}. Put the whole-number keys of the root first, in ascending order`;
}

// The text must be a JSON object, as JSON.parse has found, so only the strings and the brackets matter.
export function rootKeyProblemOf(text: string): string | null {
  const keys: string[] = [];
  let depth = 0;
  let isKey = false;
  for (let at = 0; at < text.length; at += 1) {
    const c = text.charCodeAt(at);
    if (c === 34) {
      const end = stringEnd(text, at);
      if (isKey) keys.push(String(JSON.parse(text.slice(at, end))));
      isKey = false;
      at = end - 1;
    } else if (c === 123 || c === 91) {
      depth += 1;
      isKey = depth === 1;
    } else if (c === 125 || c === 93) depth -= 1;
    else if (c === 44) isKey = depth === 1;
  }
  return rootKeyProblem(keys);
}

function stringEnd(text: string, open: number): number {
  for (let at = text.indexOf('"', open + 1); ; at = text.indexOf('"', at + 1)) {
    let backslashes = 0;
    while (text.charCodeAt(at - 1 - backslashes) === 92) backslashes += 1;
    if (backslashes % 2 === 0) return at + 1;
  }
}
