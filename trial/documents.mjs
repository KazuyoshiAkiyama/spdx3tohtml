// Edge cases that check.mjs compares besides the fixtures.
const document = (graph) => JSON.stringify({ '@context': 'c', '@graph': graph });
const pack = (id, more = {}) => ({ type: 'software_Package', spdxId: id, name: id, ...more });
const file = (id, more = {}) => ({ type: 'software_File', spdxId: id, name: `${id}.c`, ...more });
const relation = (id, from, to, type = 'contains') => ({ type: 'Relationship', spdxId: id, from, to, relationshipType: type });
const hash = (value, algorithm = 'sha256') => ({ type: 'Hash', algorithm, hashValue: value });
const NO_ASSERTION = 'https://spdx.org/rdf/3.0.1/terms/Licensing/NoAssertionLicense';

const NAMES = ['日本語の資料', '版の一覧', 'ライブラリ', 'ＡＢＣ部品', 'Ελληνικός', 'ÄÖÜ部品'];
// 20,000 files, each with a name of its own.
const manyNames = (more) => document([pack('p'), ...Array.from({ length: 20_000 }, (_, i) => file(`f/${i}`, more(i, `${NAMES[i % NAMES.length]}${i}`))), relation('r', 'p', Array.from({ length: 20_000 }, (_, i) => `f/${i}`))]);

export const DOCUMENTS = {
  'names in Japanese': manyNames((_, name) => ({ name })),
  'every string outside ASCII': manyNames((i, name) => ({ spdxId: `урн:Файл/${name}`, name, comment: `Σχόλιο ΣΑΣ ${i}`, software_copyrightText: `©İ${name}` })),
  'byte 0 in strings': document([pack('É\u0000Ä', { name: 'Σ\u0000Σ' }), file('\u0000', { name: 'ΑΣ\u0000' }), file('Ö', { name: 'Ω\u0000\u0000ω' })]),
  empty: '{"@graph":[]}',
  'repeated id': document([pack('X', { name: 'one' }), pack('X', { name: 'two' }), pack('Y'), relation('r', 'Y', ['X']), relation('r2', 'X', ['Y'], 'dependsOn')]),
  'id that no element has': document([pack('Y'), relation('r', 'Y', ['gone']), relation('r2', 'gone', ['Y'])]),
  'empty id and no id': document([{ type: 'software_Package', name: 'noid' }, pack('', { name: 'emptyid' }), pack('Y'), relation('r', 'Y', ['']), relation('r2', '', ['Y'], 'dependsOn'), { type: 'software_Sbom', element: ['f'] }, file('f')]),
  'nested references': document([{ type: 'CreationInfo', '@id': '_:c', createdBy: ['A', { '@id': 'A' }] }, { type: 'Person', spdxId: 'A' }, pack('Y', { creationInfo: { '@id': '_:c' }, x_custom: { creationInfo: '_:c' }, externalIdentifier: [[{ '@id': '_:c' }]], externalRef: [{ type: 'ExternalRef', spdxId: 'in', creationInfo: '_:c', from: 'A' }], suppliedBy: ['A', 'A'], originatedBy: ['A', null, 3] })]),
  'order of X and Y': document([pack('X'), pack('Y'), pack('Z', { suppliedBy: 'X' })]),
  'type lists': document([{ type: ['Zeta', 'alpha'], spdxId: '1' }, { type: ['software_Package'], spdxId: '2' }, { type: ['software_Package', 'x_Extra'], spdxId: '3' }, { type: ['software_Package', 'Relationship'], spdxId: '4', from: '2', to: ['3'], relationshipType: 'contains' }, { spdxId: '5' }, { type: 7, spdxId: '6' }, { type: [], spdxId: '7' }, { type: 'SpdxDocument', spdxId: '8' }, { type: 'SpdxDocument', spdxId: '9' }]),
  'many relationship types': document([pack('Y'), ...Array.from({ length: 70_000 }, (_, i) => relation(`r${i}`, 'Y', ['Y'], `t${i}`))]),
  values: '{"@graph":[{"a":null,"b":false,"c":true,"n":[1e400,-0,1.0,1e21,1e-7,12345678901234567890,0.1,-1.5e-9,123456789012345678901234,5e-324,1.7976931348623157e308,100,-20,1e2],"o":{},"l":[],"s":"a\\"b\\\\c\\n\\t\\u0001\\u007f\\u2028\\/"}]}',
  'lone surrogates': '{"@graph":[{"type":"software_File","spdxId":"u/\\ud800x","name":"A\\ud800B"},{"type":"software_File","spdxId":"v","name":"\\ud83d\\ude00 \\udc00\\ud800","\\udfff":1}]}',
  'characters outside ASCII': document([file('Ünï/Ä', { name: 'İstanbul ΟΔΟΣ K' }), file('urn:É/b', { comment: 'straße ẞ 日本語' }), relation('r', 'urn:É/b', ['Ünï/Ä'])]),
  'relationship of several ends': document([pack('a'), pack('b'), pack('c'), relation('r', ['a', 'b'], ['b', 'c']), relation('r2', ['a', 'b'], ['b', 'c'], 'dependsOn'), relation('r3', [], []), relation('r4', 'a', ['b', 'b', 'a'], 'dependsOn')]),
  'to before from': document([pack('a'), pack('b'), { type: 'Relationship', spdxId: 'r', creationInfo: '_:c', to: ['b'], from: 'a', relationshipType: 'contains' }]),
  'name equal to an id': document([pack('urn:x:a', { name: 'urn:x:b' }), { type: 'software_Package', spdxId: 'urn:x:b' }]),
  keys: '{"x":1,"@graph":[{"b":1,"5":2,"b":3,"__proto__":{"q":1},"1":null,"4294967295":1,"01":2},{"b":"first","b":"second","a":{"b":1,"b":[{}]}}],"z":{}}',
  'strings that a needle could join': document([file('f/ab', { name: 'ab', comment: 'cd' }), file('b', { name: 'c' }), file('g/\u{1f600}', { name: 'x\u{1f600} y' })]),
  'cells of Files': document([
    pack('p1', { name: 'alpha' }), pack('p2', { name: 'beta, gamma' }), file('f1', { verifiedUsing: [hash('ab12'), hash('cd34', 'md5')] }), file('f2', { software_fileKind: 'directory' }), file('f3', { verifiedUsing: ['_:h'] }),
    { ...hash('ee55', 'sha512'), '@id': '_:h' }, { type: 'software_Snippet', spdxId: 's1', software_snippetFromFile: 'f1' }, { type: 'software_Snippet', spdxId: 's2', software_snippetFromFile: ['s1'] }, { type: 'software_Snippet', spdxId: 's3', software_snippetFromFile: 'f4' }, file('f4'),
    { type: 'simplelicensing_LicenseExpression', spdxId: 'L', simplelicensing_licenseExpression: 'MIT' }, relation('c1', 'p1', ['f1', 'f2', 'p2']), relation('c2', 'p2', ['f1', 'f3']),
    relation('l1', 'f1', ['L', NO_ASSERTION], 'hasDeclaredLicense'), relation('l2', 'f2', ['urn:gone/license'], 'hasConcludedLicense'), { type: 'software_Sbom', spdxId: 'B', name: 'bom', element: ['f4', 'f1'], rootElement: ['p1', 'f4'] }, relation('c3', 'B', ['f4']),
    relation('u1', ['f1', 'f3'], ['L'], 'hasConcludedLicense'), relation('d1', 'p1', ['p2', 'gone'], 'dependsOn'), relation('d2', 'p2', ['p1'], 'dependsOn'),
  ]),
  'nested relationship ends': document([pack('a'), pack('b'), { type: 'Relationship', spdxId: 'r', from: { spdxId: 'a' }, to: [{ '@id': 'b' }, ['a'], { name: 'x' }, null], relationshipType: 'contains' }, { type: 'LifecycleScopedRelationship', spdxId: 'r2', from: 'a', to: 'b', relationshipType: 'dependsOn', scope: 'build' }]),
  deep: `{"@graph":[{"a":${'['.repeat(900)}${']'.repeat(900)}}]}`,
};

// Documents in which files contain files: a chain, and a tree of 50 levels, below a package or a collection.
const HELD = 100_000;
const nested = (holder, parentOf) => document([holder, pack('p2'), ...Array.from({ length: HELD }, (_, i) => file(`f/${i}`)), relation('top', holder.spdxId, ['f/0']), relation('q', 'p2', [`f/${HELD / 2}`]), ...Array.from({ length: HELD - 1 }, (_, i) => relation(`r/${i}`, `f/${parentOf(i + 1)}`, [`f/${i + 1}`]))]);
const SHAPES = { chain: (i) => i - 1, tree: (i) => (i < 50 ? i - 1 : i - 50) };
export const NESTED = Object.fromEntries(Object.entries(SHAPES).flatMap(([shape, parentOf]) => [
  [`${shape} in a package`, nested(pack('p1'), parentOf)],
  [`${shape} in a collection that names each file`, nested({ type: 'software_Sbom', spdxId: 'B', element: Array.from({ length: HELD }, (_, i) => `f/${i}`) }, parentOf)],
]));

// Needles that the twin does not answer: over the end of a string, and with half of a character.
export const EDGE_NEEDLES = ['b\0c', '\0', '\0ω', '\ud83d', '\ude00', '\ude00 ', 'x', '\ud800'];

export const NEEDLES = ['', 'σας', 'ａｂｃ部', '語の資料1', 'файл/ä', 'openembedded', 'zzqx', 'e', '/file/1', 'package/libabsl-base2601_0_0/file', 'creation', 'sha256', '00', 'cve-2026-25068', 'apache', 'license/', 'b5868', 'file', 'directory', 'snippet', 'noassertion', 'mit', 'sha256: ab', 'sha512: e', 'alpha, beta', ', gamma', 'gamma, ', 'false', 'null', 'NULL', '1e+21', 'true', 'İ', 'k', 'σ', 'ς', 'ß', '日本', 'é/b', 'gone/lic', 'libabsl', '#', '/', 'x', 'a"b', '\\', 'spdx.org', ':', ',', 'relationship', 'software_f'];
