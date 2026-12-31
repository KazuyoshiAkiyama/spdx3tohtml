import assert from 'node:assert/strict';
import { it } from 'node:test';
import { filesPart } from '../scripts/own-sbom-files.mjs';

it('the file list of the own SBOM has the hashes and only the licenses that the project states', () => {
  const states = (path: string, ...values: string[]) => ({ path, spdx_expressions: values.map((value) => ({ value })) });
  const files = ['one', 'two', 'none', 'absent'].map((path) => ({ path, bytes: Buffer.from('abc') }));
  const reuse = { files: [states('one', 'MIT', 'MIT'), states('two', 'MIT OR CC0-1.0', 'MIT'), states('none', 'LicenseRef-No-License-Stated')] };
  const ref = { externalDocumentId: 'DocumentRef-npm' };
  const part = filesPart(files, reuse, { ref, id: 'SPDXRef-src' }, { name: 'files' });
  assert.deepEqual(part.files.map((file) => [file.fileName, file.licenseConcluded]), [['./one', 'MIT'], ['./two', '(MIT OR CC0-1.0) AND (MIT)'], ['./none', 'NOASSERTION'], ['./absent', 'NOASSERTION']]);
  assert.deepEqual(part.files[0]!.checksums, [
    { algorithm: 'SHA1', checksumValue: 'a9993e364706816aba3e25717850c26c9cd0d89d' },
    { algorithm: 'SHA256', checksumValue: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' },
  ]);
  // The source is the only root, and it contains each file.
  assert.deepEqual(part.relationships.map(({ spdxElementId, relationshipType, relatedSpdxElement }) => `${spdxElementId} ${relationshipType} ${relatedSpdxElement}`), [
    'SPDXRef-DOCUMENT DESCRIBES DocumentRef-npm:SPDXRef-src', ...files.map((_, at) => `DocumentRef-npm:SPDXRef-src CONTAINS SPDXRef-File-${at}`),
  ]);
});
