// Adds the result of a Trivy scan to the merged SBOM. A scan finds a version in an advisory and judges nothing,
// so each finding is under investigation. A draft of the model never gets here: only the owner approves a judgment.
export function addScan(document, report, database, namespace) {
  const graph = document['@graph'];
  const packages = Map.groupBy(graph.filter((element) => element.software_packageUrl), (element) => element.software_packageUrl);
  const trivy = graph.find((element) => element.type === 'Tool' && element.name.startsWith('trivy-'));
  const author = graph.find((element) => element.type === 'SoftwareAgent' && element.name === 'gen-own-sbom.mjs');
  const product = graph.find((element) => element.type === 'software_Package' && element.name === 'spdx3tohtml' && element.software_packageUrl);
  const time = (text) => new Date(text).toISOString().replace(/\.\d+/, '');
  const scanned = time(report.CreatedAt);
  const creationInfo = '_:creationinfo-scan';
  const id = (name) => `${namespace}scan/${encodeURIComponent(name)}`;

  const rows = report.Results.flatMap((result) => result.Vulnerabilities ?? []);
  const found = [...Map.groupBy(rows, (row) => row.VulnerabilityID)].map(([name, group]) => ({ name, group: [...new Map(group.map((row) => [row.PkgIdentifier.PURL, row])).values()] }));
  const vulnerabilities = found.map(({ name, group: [row] }) => ({
    type: 'security_Vulnerability', spdxId: id(name), creationInfo, name,
    ...(row.Title && { summary: row.Title }),
    ...(row.Description && { description: row.Description }),
    ...(row.PublishedDate && { security_publishedTime: time(row.PublishedDate) }),
    ...(row.LastModifiedDate && { security_modifiedTime: time(row.LastModifiedDate) }),
    externalIdentifier: [name, ...(row.VendorIDs ?? [])].map((identifier) => ({ type: 'ExternalIdentifier', externalIdentifierType: identifier.startsWith('CVE-') ? 'cve' : 'securityOther', identifier })),
    ...(row.PrimaryURL && { externalRef: [{ type: 'ExternalRef', externalRefType: 'securityAdvisory', locator: [row.PrimaryURL] }] }),
  }));
  const assessments = found.flatMap(({ name, group }) => group.map((row) => {
    const purl = row.PkgIdentifier.PURL;
    if (!packages.has(purl)) throw new Error(`The SBOM does not list ${purl}, which ${name} affects`);
    return {
      type: 'security_VexUnderInvestigationVulnAssessmentRelationship', spdxId: id(`${name}/${purl}`), creationInfo,
      from: id(name), relationshipType: 'underInvestigationFor', to: packages.get(purl).map((element) => element.spdxId), security_publishedTime: scanned,
      security_statusNotes: `Trivy found this version in the advisory. Nobody has judged it yet. ${row.FixedVersion ? `Fixed in ${row.FixedVersion}.` : 'No fixed version is known.'}`,
    };
  }));
  const scannedPurls = new Set(report.Results.flatMap((result) => result.Packages.map((entry) => entry.Identifier.PURL)));
  const others = [...packages.keys()].filter((purl) => purl !== product.software_packageUrl);
  const unread = others.filter((purl) => !scannedPurls.has(purl));
  if (unread.length > 0) throw new Error(`Trivy did not scan ${unread.join(', ')}`);
  const annotation = {
    type: 'Annotation', spdxId: id('result'), creationInfo, annotationType: 'other', subject: product.spdxId,
    statement: `Vulnerability scan of ${scanned}: Trivy ${report.Trivy.Version}, with its database of ${time(database)}, compared the ${others.length} other packages of this document that have a package URL with known vulnerabilities, and found ${found.length}. It does not cover spdx3tohtml itself, or what has no package URL, such as the Rust standard library, and it says nothing of vulnerabilities that became known later.`,
  };

  const added = [...vulnerabilities, ...assessments, annotation];
  graph.push({ type: 'CreationInfo', '@id': creationInfo, specVersion: '3.0.1', created: scanned, createdBy: [author.spdxId], createdUsing: [trivy.spdxId] }, ...added);
  const root = graph.find((element) => element.type === 'SpdxDocument');
  root.element.push(...added.map((element) => element.spdxId));
  root.profileConformance.push('security');
  return { found: found.length, day: scanned.slice(0, 10) };
}
