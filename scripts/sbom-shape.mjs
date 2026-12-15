import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { elementId, endpoints, isRelationship } from '../src/model/document.ts';
import { primaryType } from '../src/model/classify.ts';
import { tabFor } from '../src/model/tables.ts';

const add = (map, key, bytes) => {
  const row = map.get(key) ?? { elements: 0, bytes: 0 };
  row.elements += 1;
  row.bytes += bytes;
  map.set(key, row);
};
const table = (map) => Object.fromEntries([...map].sort((a, b) => b[1].bytes - a[1].bytes));
const spread = (values) => {
  const v = [...values].sort((a, b) => a - b);
  const at = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))] ?? 0;
  return { min: v[0] ?? 0, median: at(0.5), p90: at(0.9), p99: at(0.99), max: v[v.length - 1] ?? 0 };
};

/** @param {import('../src/model/json.ts').JsonObject[]} graph @returns {import('./sbom-shape.d.mts').Shape} */
export function shape(graph) {
  const n = graph.length;
  const size = graph.map((e) => Buffer.byteLength(JSON.stringify(e)));
  const total = size.reduce((a, b) => a + b, 0);
  const byProfile = new Map(), byTab = new Map(), byType = new Map(), byKind = new Map();
  const index = new Map();
  const isRel = new Array(n);
  const isPackage = [];
  let seenDocument = false;
  let toSum = 0, toMax = 0, relBytes = 0, relCount = 0;
  graph.forEach((e, i) => {
    const type = primaryType(e);
    const tab = tabFor(e, !seenDocument);
    if (tab === 'document') seenDocument = true;
    add(byProfile, type.includes('_') ? type.slice(0, type.indexOf('_')) : 'core', size[i]);
    add(byTab, tab, size[i]);
    add(byType, type, size[i]);
    if (tab === 'packages') isPackage.push(i);
    const id = elementId(e);
    if (id !== undefined) index.set(id, i);
    isRel[i] = isRelationship(e);
    if (isRel[i]) {
      relCount += 1;
      relBytes += size[i];
      const kind = typeof e['relationshipType'] === 'string' ? e['relationshipType'] : '';
      byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
      const to = endpoints(e).to.length;
      toSum += to;
      toMax = Math.max(toMax, to);
    }
  });

  const out = Array.from({ length: n }, () => []);
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  graph.forEach((e, i) => {
    if (!isRel[i]) return;
    const { from, to } = endpoints(e);
    for (const f of from) {
      const fi = index.get(f);
      if (fi !== undefined) out[fi].push(i);
    }
    for (const id of [...from, ...to]) {
      const j = index.get(id);
      if (j !== undefined) parent[find(j)] = find(i);
    }
  });

  // shortcut: one walk per package, so cost is the sum of subtree sizes; chunk by package roots if that explodes
  const owners = new Uint32Array(n);
  const stamp = new Int32Array(n).fill(-1);
  const subElements = [], subBytes = [];
  for (const p of isPackage) {
    let count = 0, bytes = 0;
    const stack = [p];
    stamp[p] = p;
    while (stack.length) {
      const x = stack.pop();
      count += 1;
      bytes += size[x];
      owners[x] += 1;
      for (const r of out[x]) {
        if (stamp[r] !== p) {
          stamp[r] = p;
          stack.push(r);
        }
        for (const id of endpoints(graph[r]).to) {
          const t = index.get(id);
          if (t !== undefined && stamp[t] !== p) {
            stamp[t] = p;
            stack.push(t);
          }
        }
      }
    }
    subElements.push(count);
    subBytes.push(bytes);
  }
  let shared = 0, sharedBytes = 0, unowned = 0, unownedBytes = 0;
  for (let i = 0; i < n; i++) {
    if (owners[i] > 1) { shared += 1; sharedBytes += size[i]; }
    if (owners[i] === 0) { unowned += 1; unownedBytes += size[i]; }
  }

  const sizes = new Map();
  for (let i = 0; i < n; i++) sizes.set(find(i), (sizes.get(find(i)) ?? 0) + 1);
  const largest = Math.max(0, ...sizes.values());

  return {
    elements: n,
    bytes: total,
    byProfile: table(byProfile),
    byTab: table(byTab),
    byType: [...byType].sort((a, b) => b[1].bytes - a[1].bytes).map(([type, row]) => ({ type, ...row })),
    relationships: {
      elements: relCount,
      bytes: relBytes,
      shareOfElements: n ? relCount / n : 0,
      shareOfBytes: total ? relBytes / total : 0,
      byRelationshipType: Object.fromEntries([...byKind].sort((a, b) => b[1] - a[1])),
      toLength: { mean: relCount ? toSum / relCount : 0, max: toMax },
    },
    packages: {
      count: isPackage.length,
      subtreeElements: spread(subElements),
      subtreeBytes: spread(subBytes),
      shared: { elements: shared, bytes: sharedBytes },
      unowned: { elements: unowned, bytes: unownedBytes },
    },
    components: { count: sizes.size, largestElements: largest, largestShare: n ? largest / n : 0 },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!process.argv[2]) {
    console.error('usage: node scripts/sbom-shape.mjs <document.json>');
    process.exit(2);
  }
  const graph = JSON.parse(readFileSync(process.argv[2], 'utf8'))['@graph'];
  console.log(JSON.stringify(shape(graph), null, 2));
}
