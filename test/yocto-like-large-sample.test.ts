import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { endpoints, graphOf, parseDocument } from '../src/model/document.ts';
import { str } from '../src/model/json.ts';
import { repoPath } from './fixture.ts';
import { factProblems } from './support/sample-facts.ts';
import { checkModelConformance, validateDocument } from './support/validation.ts';

function generated(): string {
  const result = spawnSync(process.execPath, [repoPath('scripts', 'gen-yocto-like-large-sample.mjs'), '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

describe('Yocto-like large sample', () => {
  const text = generated();
  const doc = parseDocument(text);
  const graph = graphOf(doc);
  const pairs = (types: readonly string[]): [string, string][] => graph.filter((obj) => types.includes(String(obj['relationshipType']))).flatMap((obj) => {
    const { from, to } = endpoints(obj);
    return from.flatMap((start) => to.map((end): [string, string] => [start, end]));
  });

  it('is valid, contradicts itself nowhere, and is the same in each run', () => {
    assert.deepEqual([...validateDocument(doc), ...checkModelConformance(doc), ...factProblems(doc)], []);
    assert.ok(generated() === text);
    assert.ok(graph.length >= 9000 && graph.length <= 12000, `${graph.length} objects`);
  });

  it('has hubs, a deep graph of packages, and cycles', () => {
    const needs = new Map<string, Set<string>>();
    const neededBy = new Map<string, Set<string>>();
    for (const [from, to] of pairs(['dependsOn', 'hasStaticLink', 'hasDynamicLink']).filter(([from]) => from.includes('/package/'))) {
      needs.set(from, (needs.get(from) ?? new Set()).add(to));
      neededBy.set(to, (neededBy.get(to) ?? new Set()).add(from));
    }
    assert.ok([...neededBy.values()].filter((users) => users.size >= 30).length >= 10, 'ten packages that 30 others need');
    // The distance from the image goes round each cycle once.
    const reached = (start: string): Map<string, number> => {
      const distance = new Map([[start, 0]]);
      for (const [node, steps] of distance) for (const next of needs.get(node) ?? []) if (!distance.has(next)) distance.set(next, steps + 1);
      return distance;
    };
    assert.ok(Math.max(...reached([...needs.keys()].find((name) => name.endsWith('/packagegroup-cockpit-diagnostics')) ?? '').values()) >= 5, 'five steps to the farthest package');
    const inCycle = [...needs].filter(([start, first]) => [...first].some((next) => reached(next).has(start)));
    assert.ok(inCycle.length >= 30, `${inCycle.length} packages in a cycle`);
  });

  it('has several root packages, which share packages, and one of them is inside another', () => {
    const roots = graph.find((obj) => obj['type'] === 'software_Sbom')?.['rootElement'] as string[];
    const contains = new Map(roots.map((root) => [root, new Set(pairs(['contains']).filter(([from]) => from === root).map(([, to]) => to))]));
    assert.equal(roots.length, 4);
    for (const root of roots) for (const other of roots) if (root !== other) assert.ok([...contains.get(root)!].filter((node) => contains.get(other)!.has(node)).length >= 5, `${root} and ${other}`);
    assert.deepEqual(roots.filter((root) => roots.some((other) => contains.get(other)!.has(root))).map((root) => root.split('/').at(-1)), ['recovery-image']);
  });

  it('has recipes of one and of many packages, each VEX status, and names beyond ASCII', () => {
    const packages = graph.filter((obj) => obj['relationshipType'] === 'generates').map((obj) => endpoints(obj).to.length);
    assert.ok(packages.includes(1) && Math.max(...packages) >= 40);
    for (const type of ['affects', 'doesNotAffect', 'fixedIn', 'underInvestigationFor']) assert.ok(pairs([type]).length >= 10, type);
    assert.ok(new Set(graph.map((obj) => obj['relationshipType'])).size >= 20);
    assert.ok(graph.filter((obj) => /[^\0-\x7f]/.test(str(obj, 'name'))).length >= 50);
  });
});
