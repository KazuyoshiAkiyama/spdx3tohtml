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

// docs/cli.md gives the Chromium measurements behind this limit.
export const NESTING_LIMIT = 2000;
export const TOO_DEEP = `A value in the input is nested more than ${NESTING_LIMIT} levels deep. At most ${NESTING_LIMIT} levels can be read`;

export type WholeText = { tooDeep: true } | { tooDeep: false; rootKeys: readonly string[] };

export function scanWholeText(text: string): WholeText {
  const keys: string[] = [];
  let depth = 0;
  let isKey = false;
  for (let at = 0; at < text.length; at += 1) {
    const c = text.charCodeAt(at);
    if (c === 34) {
      const end = stringEnd(text, at);
      if (end === null) break;
      if (isKey) keys.push(decodedKeyOrLiteral(text.slice(at, end)));
      isKey = false;
      at = end - 1;
    } else if (c === 123 || c === 91) {
      depth += 1;
      if (depth > NESTING_LIMIT) return { tooDeep: true };
      isKey = depth === 1;
    } else if (c === 125 || c === 93) depth -= 1;
    else if (c === 44) isKey = depth === 1;
  }
  return { tooDeep: false, rootKeys: keys };
}

function decodedKeyOrLiteral(literal: string): string {
  try {
    return String(JSON.parse(literal));
  } catch {
    return literal;
  }
}

function stringEnd(text: string, open: number): number | null {
  for (let at = text.indexOf('"', open + 1); at > 0; at = text.indexOf('"', at + 1)) {
    let backslashes = 0;
    while (text.charCodeAt(at - 1 - backslashes) === 92) backslashes += 1;
    if (backslashes % 2 === 0) return at + 1;
  }
  return null;
}
