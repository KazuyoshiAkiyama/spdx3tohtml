type Element = Record<string, unknown> & { type: string };
interface Row { VulnerabilityID: string; VendorIDs?: string[] | null; PkgIdentifier: { PURL: string }; FixedVersion?: string; Title?: string; Description?: string; PrimaryURL?: string; PublishedDate?: string; LastModifiedDate?: string }
interface Report { CreatedAt: string; Trivy: { Version: string }; Results: { Target: string; Packages: { Identifier: { PURL: string } }[]; Vulnerabilities?: Row[] }[] }
export function addScan(document: { '@graph': Element[] }, report: Report, database: string, namespace: string): { found: number; day: string };
