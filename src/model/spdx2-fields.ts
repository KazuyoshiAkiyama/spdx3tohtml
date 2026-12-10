// Source: docs/columns.md of the spdx3-spreadsheet project
// (https://github.com/TakashiNinjouji/spdx3-spreadsheet, commit 1cbb043,
// Apache-2.0), the "SPDX 2.3 field" column of each sheet.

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

export function spdx2Field(type: string, key: string): string | undefined {
  if (!Object.hasOwn(SPDX2_FIELDS, type)) return undefined;
  const fields = SPDX2_FIELDS[type];
  return fields && Object.hasOwn(fields, key) ? fields[key] : undefined;
}
