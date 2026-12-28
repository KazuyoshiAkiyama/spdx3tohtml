import type { Json } from '../../src/model/json.ts';

export const MEMBER_KEYS: ReadonlySet<string> = new Set(['element', 'rootElement']);

export function withoutMember(value: Json | undefined, id: string): Json | undefined {
  if (Array.isArray(value)) return value.includes(id) ? value.filter((item) => item !== id) : value;
  return value === id ? [] : value;
}
