import { COLUMN_PROPERTY, type KnownColumnId } from '../model/tables.ts';
import type { GridTab } from '../model/tabs.ts';

const COLUMN_DESCRIPTION = {
  name: 'The name of the element, or its identifier when it has none.',
  version: 'The version of the package.',
  supplier: 'The agent that supplied the element, as a link that opens the agent.',
  originator: 'The agents that originated the package, as links.',
  declared: 'The licenses that the upstream declares, as links. The page builds them from the hasDeclaredLicense relationships of the element.',
  concluded: 'The licenses that the project concluded, as links. The page builds them from the hasConcludedLicense relationships of the element.',
  purl: 'The package URL, from the property or from an external identifier of type packageUrl or purl.',
  cpe: 'The CPE 2.2 and 2.3 identifiers from the external identifiers of the package.',
  notice: 'The copyright and attribution texts of the package and of what it contains: the first line and a count, with the full list in a popup.',
  download: 'Where the package was downloaded from.',
  hashes: 'The hashes of the element: the first one shortened and a count, with the full list in a popup.',
  files: 'The number of files that the package contains or generates, found through contains and generates relationships.',
  dependencyCount: 'The number of other cards of the package tree that the package depends on, also through its files, its recipe, and its build. Packages that one recipe or build made are one card.',
  dependencies: 'What the relationships of the package itself say that it depends on, by each type of dependency, as links. dependencyCount counts the cards of the package tree instead, so the two can differ.',
  vulnerabilities: 'The vulnerabilities of the package, each with its name and the status of its last claim, the most severe status first. Each one is a link to its row of the Vulnerabilities tab. The first line gives the total and the number without a status.',
  purpose: 'What the package or file is for, such as library or source.',
  id: 'The identifier of the element: its spdxId, or its @id when it has no spdxId.',
  kind: 'What the row is: file, directory, or snippet in the files table, and the class of the license in the licenses table.',
  package: 'The packages that the file belongs to: those that generate it, and then those that contain it. The cell says No package when there is none.',
  fromFile: 'The file that a snippet is cut from, as a link.',
  contentType: 'The media type of the file.',
  copyright: 'The copyright statement. The cell shows its first line; the details panel shows all of it.',
  text: 'Says licenseText or additionText when the license has that text, and is blank when it does not.',
  usedBy: 'The number of elements that refer to the license.',
  from: 'The element at the start of the relationship. A relationship with several ends has one row for each pair.',
  relationshipType: 'The type of the relationship, such as contains or dependsOn.',
  to: 'The element at the end of the relationship.',
  scope: 'The lifecycle scope of the relationship, when it has one.',
  class: 'The class of the relationship, such as Relationship or LifecycleScopedRelationship.',
  comment: 'The comment of the element. The cell shows its first line; the details panel shows all of it.',
  type: 'The class of the element, such as software_Package.',
  profile: 'The profile that the class belongs to, such as Core or Software, or Extension for a class outside the profiles.',
  summary: 'The first of summary, statement, description, and comment that the element has.',
  homePage: 'The home page of the package.',
  vex: 'The statuses that the VEX statements give the package, most severe first, each with its number of vulnerabilities. A badge opens the Vulnerabilities tab for that package. Each vulnerability of the package counts under the status of its last claim.',
  vulnerability: 'The name of the vulnerability, or its CVE identifier, or its identifier when it has neither. A vulnerability that only an OpenVEX file names has the name of the statement.',
  status: 'The status of the last claim about the vulnerability and the package: affected, under_investigation, fixed, or not_affected. It is blank when nothing claims a status.',
  conflict: 'The earlier claims that the last claim overrides, each as a status and its source, the first one marked with a warning sign. It is blank when every claim has the same status.',
  product: 'The package that the claims are about. The name of a package opens its graph. An OpenVEX product that matches no package is marked as unmatched.',
  justification: 'The justification of the last claim.',
  details: 'The notes of the last claim: its status notes, its impact statement, and its action statement.',
  assessments: 'The CVSS, EPSS, SSVC, and exploit catalog assessments of the vulnerability for the package, one for each relationship.',
  source: 'The source of the last claim: SPDX for the document, or the name of the OpenVEX file.',
} as const satisfies Record<KnownColumnId, string>;

const FROM_RELATIONSHIPS: ReadonlySet<KnownColumnId> = new Set<KnownColumnId>(['declared', 'concluded']);

export function columnDescription(id: KnownColumnId): string {
  const property = COLUMN_PROPERTY[id];
  const origin = property === undefined
    ? 'Derived by the page; it has no SPDX property.'
    : FROM_RELATIONSHIPS.has(id) ? `The heading reads ${property}, the type of those relationships.` : `SPDX property: ${property}.`;
  return `${COLUMN_DESCRIPTION[id]} ${origin}`;
}

export const PROPERTY_EXAMPLE: Readonly<Record<GridTab, { name: string; settings: string }>> = {
  packages: { name: 'builtTime', settings: '{level: optional, width: 180}' },
  vulnerabilities: { name: 'publishedTime', settings: '{width: 180}' },
  files: { name: 'lineRange', settings: '{width: 200}' },
  licenses: { name: 'isOsiApproved', settings: '{width: 140}' },
  relationships: { name: 'completeness', settings: '{width: 150}' },
  other: { name: 'description', settings: '{width: 300, wrap: true}' },
};
