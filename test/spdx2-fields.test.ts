import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classFields } from '../src/model/catalog.ts';
import { CONCRETE_CLASSES } from '../src/model/schema-facts.generated.ts';
import { SPDX2_FIELDS, spdx2Field } from '../src/model/spdx2-fields.ts';

describe('SPDX 2.3 field names', () => {
  it('names the SPDX 2.3 field of a property of a package, a file, a document, and a relationship', () => {
    assert.equal(spdx2Field('software_Package', 'software_packageVersion'), 'Package Version');
    assert.equal(spdx2Field('software_Package', 'software_downloadLocation'), 'Package Download Location');
    assert.equal(spdx2Field('software_Package', 'suppliedBy'), 'Package Supplier');
    assert.equal(spdx2Field('software_Package', 'originatedBy'), 'Package Originator');
    assert.equal(spdx2Field('software_Package', 'software_copyrightText'), 'Package Copyright Text');
    assert.equal(spdx2Field('ai_AIPackage', 'software_packageVersion'), 'Package Version');
    assert.equal(spdx2Field('software_File', 'software_copyrightText'), 'File Copyright Text');
    assert.equal(spdx2Field('software_File', 'verifiedUsing'), 'File Checksum(s)');
    assert.equal(spdx2Field('software_Snippet', 'software_snippetFromFile'), 'From File ID');
    assert.equal(spdx2Field('SpdxDocument', 'name'), 'Document Name');
    assert.equal(spdx2Field('CreationInfo', 'createdBy'), 'Creator');
    assert.equal(spdx2Field('Relationship', 'relationshipType'), 'Relationship');
    assert.equal(spdx2Field('expandedlicensing_CustomLicense', 'simplelicensing_licenseText'), 'Extracted Text');
  });

  it('gives the same property the field of its own class', () => {
    assert.deepEqual(['software_Package', 'software_File', 'SpdxDocument', 'expandedlicensing_CustomLicense'].map((type) => spdx2Field(type, 'name')), ['Package Name', 'File Name', 'Document Name', 'License Name']);
  });

  it('names nothing where SPDX 2.3 has no field', () => {
    assert.equal(spdx2Field('software_Package', 'software_packageUrl'), undefined);
    assert.equal(spdx2Field('software_Package', 'type'), undefined);
    assert.equal(spdx2Field('software_Package', 'creationInfo'), undefined);
    assert.equal(spdx2Field('SpdxDocument', 'namespaceMap'), undefined);
    assert.equal(spdx2Field('security_Vulnerability', 'name'), undefined);
    assert.equal(spdx2Field('build_Build', 'comment'), undefined);
    assert.equal(spdx2Field('security_VexAffectedVulnAssessmentRelationship', 'from'), undefined);
    assert.equal(spdx2Field('x_Unknown', 'name'), undefined);
    assert.equal(spdx2Field('constructor', 'name'), undefined);
    assert.equal(spdx2Field('software_Package', 'toString'), undefined);
  });

  it('holds only classes of the schema and only properties that the schema gives them', () => {
    for (const [type, fields] of Object.entries(SPDX2_FIELDS)) {
      assert.ok(CONCRETE_CLASSES.includes(type), type);
      const known = new Set([...classFields(type).map((field) => field.key), 'spdxId']);
      for (const key of Object.keys(fields)) assert.ok(known.has(key), `${type}.${key}`);
    }
  });
});
