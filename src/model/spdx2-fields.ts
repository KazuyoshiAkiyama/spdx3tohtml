// The SPDX 2.3 field that a property of an SPDX 3 class corresponds to.
//
// Source: docs/columns.md of the spdx3-spreadsheet project
// (https://github.com/TakashiNinjouji/spdx3-spreadsheet, commit 1cbb043,
// Apache-2.0), the "SPDX 2.3 field" column of each sheet. A row is taken
// only where its "SPDX 3" column names one property of the class, so that
// the name stands beside a property that the inspector lists. A column that
// the spreadsheet derives from a relationship, such as the declared license
// of a package, has no property to stand beside and is left out. So is a
// property with no field in SPDX 2.3, and the namespace map, whose field
// the source gives in parentheses as only a near match.

type FieldNames = Readonly<Record<string, string>>;

const LICENSE_TEXT: FieldNames = {
  simplelicensing_licenseText: 'Extracted Text',
  name: 'License Name',
  comment: 'Comment',
};

const CUSTOM_LICENSE: FieldNames = {
  ...LICENSE_TEXT,
  expandedlicensing_seeAlso: 'Cross Reference URLs',
};

const PACKAGE: FieldNames = {
  name: 'Package Name',
  spdxId: 'SPDX Identifier',
  software_packageVersion: 'Package Version',
  suppliedBy: 'Package Supplier',
  originatedBy: 'Package Originator',
  software_homePage: 'Home Page',
  software_downloadLocation: 'Package Download Location',
  verifiedUsing: 'Package Checksum',
  software_sourceInfo: 'Source Info',
  software_copyrightText: 'Package Copyright Text',
  summary: 'Summary',
  description: 'Description',
  software_attributionText: 'Attribution Text',
  comment: 'Comments',
  software_primaryPurpose: 'Primary Purpose',
  releaseTime: 'Release Date',
  builtTime: 'Built Date',
  validUntilTime: 'Valid Until Date',
};

const RELATIONSHIP: FieldNames = {
  from: 'SPDX Identifier A',
  relationshipType: 'Relationship',
  to: 'SPDX Identifier B',
  comment: 'Relationship Comment',
};

// The classes are the ones that each sheet of the source names. A class
// outside the table, such as a vulnerability or a build, has no SPDX 2.3
// counterpart.
export const SPDX2_FIELDS: Readonly<Record<string, FieldNames>> = {
  SpdxDocument: {
    dataLicense: 'Data License',
    spdxId: 'SPDX Identifier',
    name: 'Document Name',
    rootElement: 'Document Contents',
    comment: 'Document Comment',
  },
  CreationInfo: {
    specVersion: 'SPDX Version',
    created: 'Created',
    createdBy: 'Creator',
    createdUsing: 'Creator (Tool)',
    comment: 'Creator Comment',
  },
  simplelicensing_LicenseExpression: {
    simplelicensing_licenseListVersion: 'License List Version',
  },
  software_Package: PACKAGE,
  ai_AIPackage: PACKAGE,
  dataset_DatasetPackage: PACKAGE,
  software_File: {
    name: 'File Name',
    spdxId: 'SPDX Identifier',
    software_primaryPurpose: 'File Type(s)',
    software_additionalPurpose: 'File Type(s)',
    contentType: 'File Type(s)',
    verifiedUsing: 'File Checksum(s)',
    software_copyrightText: 'File Copyright Text',
    originatedBy: 'Contributors',
    comment: 'File Comment',
    software_attributionText: 'Attribution Text, Notice Text',
  },
  software_Snippet: {
    spdxId: 'ID',
    name: 'Name',
    software_snippetFromFile: 'From File ID',
    software_byteRange: 'Byte Range',
    software_lineRange: 'Line Range',
    software_copyrightText: 'Snippet Copyright Text',
    comment: 'Comment',
  },
  simplelicensing_SimpleLicensingText: LICENSE_TEXT,
  expandedlicensing_CustomLicense: CUSTOM_LICENSE,
  expandedlicensing_CustomLicenseAddition: {
    expandedlicensing_additionText: 'Extracted Text',
    name: 'License Name',
    expandedlicensing_seeAlso: 'Cross Reference URLs',
    comment: 'Comment',
  },
  Relationship: RELATIONSHIP,
  LifecycleScopedRelationship: RELATIONSHIP,
};

// The SPDX 2.3 field of a property of a class, or undefined when SPDX 2.3
// has none.
export function spdx2Field(type: string, key: string): string | undefined {
  if (!Object.hasOwn(SPDX2_FIELDS, type)) return undefined;
  const fields = SPDX2_FIELDS[type];
  return fields && Object.hasOwn(fields, key) ? fields[key] : undefined;
}
