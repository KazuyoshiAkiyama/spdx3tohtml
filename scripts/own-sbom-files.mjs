import { createHash } from 'node:crypto';

const hash = (algorithm, bytes) => ({ algorithm, checksumValue: createHash(algorithm.toLowerCase()).update(bytes).digest('hex') });

// What `reuse lint --json` read in REUSE.toml and in the headers of the files. The stand-in for a source without a license is no license.
function statedLicense(file) {
  const stated = [...new Set(file?.spdx_expressions.map((expression) => expression.value))].filter((value) => value !== 'LicenseRef-No-License-Stated');
  return stated.length > 1 ? stated.map((value) => `(${value})`).join(' AND ') : stated[0] ?? 'NOASSERTION';
}

// SPDX 2.3: the files of the source package, which another document has. `source` has the id of that document, its reference, and the SPDXID of the package in it.
export function filesPart(files, reuse, source, head) {
  const stated = new Map(reuse.files.map((file) => [file.path, file]));
  const relate = (spdxElementId, relationshipType, relatedSpdxElement) => ({ spdxElementId, relationshipType, relatedSpdxElement });
  const sourceId = `${source.ref.externalDocumentId}:${source.id}`;
  return {
    ...head,
    externalDocumentRefs: [source.ref],
    files: files.map(({ path, bytes }, at) => ({
      SPDXID: `SPDXRef-File-${at}`, fileName: `./${path}`, checksums: [hash('SHA1', bytes), hash('SHA256', bytes)], licenseConcluded: statedLicense(stated.get(path)),
    })),
    relationships: [relate('SPDXRef-DOCUMENT', 'DESCRIBES', sourceId), ...files.map((_, at) => relate(sourceId, 'CONTAINS', `SPDXRef-File-${at}`))],
  };
}
