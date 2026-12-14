import assert from 'node:assert/strict';

// Built as a string, never as an object: an own "__proto__" key must stay a key.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

// Sorting the canonical text of each element puts two elements that share an id, or have none, in an order that depends on their content only.
function meaning(text: string): string {
  const root: unknown = JSON.parse(text);
  if (typeof root !== 'object' || root === null || Array.isArray(root)) return canonical(root);
  const { '@graph': graph, ...rest } = root as Record<string, unknown>;
  const elements = Array.isArray(graph) ? graph.map(canonical).sort() : graph;
  return canonical({ ...rest, '@graph': elements });
}

export function assertSameMeaning(saved: string, read: string): void {
  const a = meaning(saved);
  const b = meaning(read);
  if (a === b) return;
  let at = 0;
  while (a[at] === b[at]) at += 1;
  assert.fail(`The saved document does not mean the same as the one that was read. They differ at character ${at}:\nsaved: ...${a.slice(Math.max(0, at - 60), at + 120)}\nread:  ...${b.slice(Math.max(0, at - 60), at + 120)}`);
}
