import { COLUMN_PROPERTY, type GridTab, type KnownColumnId } from '../model/tables.ts';

export const COLUMN_DESCRIPTION = {
  name: 'The name of the element, or its identifier when it has none.',
  version: 'The version of the package.',
  supplier: 'The agent that supplied the element, as a chip that opens the agent.',
  originator: 'The agents that originated the package, as chips.',
  declared: 'The licenses that the upstream declares, as chips. The page builds them from the hasDeclaredLicense relationships of the element.',
  concluded: 'The licenses that the project concluded, as chips. The page builds them from the hasConcludedLicense relationships of the element.',
  purl: 'The package URL, from the property or from an external identifier of type packageUrl.',
  cpe: 'The CPE 2.2 and 2.3 identifiers from the external identifiers of the package.',
  notice: 'The copyright and attribution texts of the package and of what it contains: the first line and a count, with the full list in a popup.',
  download: 'Where the package was downloaded from.',
  hashes: 'The hashes of the element: the first one shortened and a count, with the full list in a popup.',
  files: 'The number of files that the package contains, found through contains relationships.',
  dependencyCount: 'The number of packages that the package depends on, found through dependsOn relationships.',
  dependencies: 'The packages that the package depends on, as chips.',
  purpose: 'What the package or file is for, such as library or source.',
  id: 'The identifier of the element: its spdxId, or its @id when it has no spdxId.',
  kind: 'What the row is: file, directory, or snippet in the files table, and the class of the license in the licenses table.',
  package: 'The package that contains the file, found through contains relationships. The cell says Unowned when there is none.',
  fromFile: 'The file that a snippet is cut from, as a chip.',
  contentType: 'The media type of the file.',
  copyright: 'The copyright statement. The cell shows its first line; the inspector shows all of it.',
  text: 'Says licenseText or additionText when the license carries that text, and is blank when it does not.',
  usedBy: 'The number of elements that refer to the license.',
  from: 'The element at the start of the relationship. A relationship with several ends has one row for each pair.',
  relationshipType: 'The type of the relationship, such as contains or dependsOn.',
  to: 'The element at the end of the relationship.',
  scope: 'The lifecycle scope of the relationship, when it has one.',
  class: 'The class of the relationship, such as Relationship or LifecycleScopedRelationship.',
  comment: 'The comment of the relationship. The cell shows its first line.',
  type: 'The class of the element, such as software_Package.',
  profile: 'The profile that the class belongs to, such as Core or Software, or Extension for a class outside the profiles.',
  summary: 'The first of summary, statement, description, and comment that the element has.',
  homePage: 'The home page of the package.',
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
  files: { name: 'lineRange', settings: '{width: 200}' },
  licenses: { name: 'isOsiApproved', settings: '{width: 140}' },
  relationships: { name: 'completeness', settings: '{width: 150}' },
  other: { name: 'description', settings: '{width: 300, wrap: true}' },
};
