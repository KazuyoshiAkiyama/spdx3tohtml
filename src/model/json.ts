import type { Json, JsonObject } from '../parts/index.ts';

export type { Json, JsonObject };

export function bareObject(): JsonObject {
  const value: JsonObject = Object.create(null);
  return value;
}

// Shallow: it trusts the type. A value that JSON.parse did not make goes through isJsonObjectDeep or parseExactJson first.
export function isNode(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function str(obj: JsonObject, key: string): string {
  const value = obj[key];
  return typeof value === 'string' ? value : '';
}

export function isJsonObjectDeep(value: unknown): value is JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  for (const key of Object.keys(value)) {
    if (!isJson(Reflect.get(value, key))) return false;
  }
  return true;
}

function isJson(value: unknown): value is Json {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return true;
  }
  if (Array.isArray(value)) return value.every((item) => isJson(item));
  return isJsonObjectDeep(value);
}

export interface ParseOptions {
  onInexactNumber?: (source: string, holder: object) => void;
}

// A reviver slows JSON.parse down, so it runs only when the text holds a number that could fail carriesExactly.
export function parseJsonText(source: string, options: ParseOptions): Json {
  const report = options.onInexactNumber;
  return report && MAY_BE_INEXACT.test(source) ? JSON.parse(source, inexactNumberReviver(report)) : JSON.parse(source);
}

type Reviver = (this: object, key: string, value: unknown, context?: { source?: string }) => unknown;

// A JSON.parse that passes no source text to the reviver reports no number, so every number then counts as exact.
function inexactNumberReviver(report: (source: string, holder: object) => void): Reviver {
  return function (_key, value, context) {
    const source = context?.source;
    if (typeof value === 'number' && typeof source === 'string' && !carriesExactly(value, source)) report(source, this);
    return value;
  };
}

const WITH_EXPONENT = String.raw`\d+(?:\.\d+)?[eE][+-]?\d+`;
// A decimal of at most 15 digits and no exponent lies within the range of a double and comes back from it unchanged.
const SIXTEEN_DIGITS_OR_MORE = String.raw`(?=(?:\d\.?){16})\d+(?:\.\d+)?`;
// cutValueText of src/convert/input.ts must say mayBeInexact for every number in a text that this matches.
const MAY_BE_INEXACT = new RegExp(String.raw`(?:^|[:,[])[ \t\n\r]*-?(?:${WITH_EXPONENT}|${SIXTEEN_DIGITS_OR_MORE})[ \t\n\r]*(?:[,}\]]|$)`);
// 16 digits split by one point leave 8 on one side, so a match without an exponent has a run of at least this many digits.
export const INEXACT_DIGIT_RUN = 8;

export function carriesExactly(value: number, source: string): boolean {
  return Number.isFinite(value) && canonicalDecimal(source) === canonicalDecimal(String(value));
}

export function isDecimal(literal: string): boolean {
  return canonicalDecimal(literal) !== null;
}

function canonicalDecimal(literal: string): string | null {
  const parts = /^([+-]?)(?=\.?\d)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(literal);
  if (parts === null) return null;
  const [, sign, whole = '', fraction = '', exponent = '0'] = parts;
  const digits = (whole + fraction).replace(/^0+/, '');
  const significant = digits.replace(/0+$/, '');
  if (significant === '') return '0';
  return `${sign === '-' ? '-' : ''}${significant}e${BigInt(exponent) - BigInt(fraction.length) + BigInt(digits.length - significant.length)}`;
}

export type ExactJson = { kind: 'value'; value: Json } | { kind: 'inexact'; number: string } | { kind: 'notJson' };

export function parseExactJson(text: string): ExactJson {
  let inexact: string | undefined;
  let value: unknown;
  try {
    value = parseJsonText(text, { onInexactNumber: (number) => { inexact ??= number; } });
  } catch {
    return { kind: 'notJson' };
  }
  if (!isJson(value)) return { kind: 'notJson' };
  return inexact === undefined ? { kind: 'value', value: cloneJson(value) } : { kind: 'inexact', number: inexact };
}

export function cloneJson(value: Json): Json {
  if (Array.isArray(value)) return value.map((item) => cloneJson(item));
  if (isNode(value)) return cloneObject(value);
  return value;
}

function cloneObject(value: JsonObject): JsonObject {
  const copy = bareObject();
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child !== undefined) copy[key] = cloneJson(child);
  }
  return copy;
}
