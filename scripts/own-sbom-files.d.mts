interface Hash { algorithm: string; checksumValue: string }
interface Relationship { spdxElementId: string; relationshipType: string; relatedSpdxElement: string }
interface Reuse { files: { path: string; spdx_expressions: { value: string }[] }[] }
export function filesPart(files: { path: string; bytes: Uint8Array }[], reuse: Reuse, source: { ref: { externalDocumentId: string }; id: string }, head: object): {
  files: { SPDXID: string; fileName: string; checksums: Hash[]; licenseConcluded: string }[]; relationships: Relationship[];
};
