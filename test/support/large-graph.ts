const creationInfo = { type: 'CreationInfo', specVersion: '3.0.1', created: '2024-01-01T00:00:00Z', createdBy: ['urn:agent'] };

export function largeGraph(more: Record<string, unknown>[] = []): string {
  const graph: Record<string, unknown>[] = [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', rootElement: ['urn:pkg-0'] },
  ];
  for (let pkg = 0; pkg < 50; pkg += 1) {
    graph.push({ type: 'software_Package', spdxId: `urn:pkg-${pkg}`, name: `pkg-${pkg}` });
    if (pkg > 0) graph.push({ type: 'Relationship', spdxId: `urn:dep-${pkg}`, relationshipType: 'dependsOn', from: 'urn:pkg-0', to: [`urn:pkg-${pkg}`] });
    for (let file = 0; file < 20; file += 1) {
      graph.push({ type: 'software_File', spdxId: `urn:file-${pkg}-${file}`, name: `file-${pkg}-${file}` });
      graph.push({ type: 'Relationship', spdxId: `urn:rel-${pkg}-${file}`, relationshipType: 'contains', from: `urn:pkg-${pkg}`, to: [`urn:file-${pkg}-${file}`] });
      if (pkg === 5 && file < 5) graph.push({ type: 'Relationship', spdxId: `urn:gen-${file}`, relationshipType: 'generates', from: 'urn:pkg-5', to: [`urn:file-5-${file}`] });
    }
  }
  return documentJson([...graph, ...more]);
}

export function documentJson(graph: Record<string, unknown>[]): string {
  return JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph.map((element) => ({ ...element, creationInfo })) });
}
