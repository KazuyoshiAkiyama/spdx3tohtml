// Edge cases that the tests compare besides the fixtures.
const document = (graph: readonly object[]): string => JSON.stringify({ '@context': 'c', '@graph': graph });
const pack = (id: string, more: object = {}) => ({ type: 'software_Package', spdxId: id, name: id, ...more });
const file = (id: string, more: object = {}) => ({ type: 'software_File', spdxId: id, name: `${id}.c`, ...more });
const relation = (id: string, from: string | string[], to: string | string[], type = 'contains', more: object = {}) => ({ type: 'Relationship', spdxId: id, from, to, relationshipType: type, ...more });
const hash = (value: string, algorithm: string | undefined = 'sha256') => ({ type: 'Hash', algorithm, hashValue: value });
const NO_ASSERTION = 'https://spdx.org/rdf/3.0.1/terms/Licensing/NoAssertionLicense';

const NAMES = ['日本語の資料', '版の一覧', 'ライブラリ', 'ＡＢＣ部品', 'Ελληνικός', 'ÄÖÜ部品'];
// 20,000 files, each with a name of its own.
const manyNames = (more: (i: number, name: string) => object) => document([pack('p'), ...Array.from({ length: 20_000 }, (_, i) => file(`f/${i}`, more(i, `${NAMES[i % NAMES.length]}${i}`))), relation('r', 'p', Array.from({ length: 20_000 }, (_, i) => `f/${i}`))]);

// Texts whose order depends on case, numbers, signs, and strings that begin another one. A fixed seed keeps them equal in each run.
let seed = 7;
const random = (below: number): number => { seed = (seed * 48_271) % 2_147_483_647; return seed % below; };
const PIECES = ['a', 'A', 'b', 'B', 'Ab', 'z', '0', '00', '7', '07', '10', '123456789012', '-', '_', '.', ',', ' ', '/', '#', ':', '$', '~', '(', '+', '@', "'", '\n', '\r\n', '\t', '%', '=', '|', '^', '`', '&', '*', '!', '?', ';', '"', '<', '[', '{', '\\'];
const mixed = () => Array.from({ length: 1 + random(9) }, () => PIECES[random(PIECES.length)]).join('');
const mixedFile = (i: number) => file(`${mixed()}${i % 3 === 0 ? '' : `/${mixed()}`}`, { name: mixed(), comment: mixed(), software_copyrightText: mixed(), verifiedUsing: [hash(mixed(), mixed())] });

// By decision, its answers differ from those of today's code.
export const HALVES = 'halves of characters';

export const DOCUMENTS: Readonly<Record<string, string>> = {
  'texts in ASCII': document([...Array.from({ length: 3000 }, (_, i) => mixedFile(i)), ...Array.from({ length: 300 }, (_, i) => pack(`p/${mixed()}${i}`, { name: mixed(), software_packageVersion: mixed(), software_attributionText: [mixed(), mixed()] }))]),
  'texts for the collator': document([...['a', 'A', 'Á', 'file2', 'file10', 'file02', 'ΑΣ', 'ΑΣ, b', 'İ', '\u0000', 'a\u0000b', '', 'z\u0007', `x${'9'.repeat(300)}`, `x${'9'.repeat(299)}`, '\ufeffbom'].map((name, i) => file(`n/${i}`, { name, verifiedUsing: [hash(`${name}\u{1f600}abcdefghi\u{1f600}jk`, i % 2 ? 'é' : undefined)] })),
    pack('q1', { name: 'ΑΣ' }), pack('q2', { name: 'Σ' }), relation('c', ['q1', 'q2'], ['n/1', 'n/2']), relation('c2', ['q2', 'q1'], ['n/3'])]),
  'first text with a byte order mark': document([{ '\ufeffkey': '\ufefffirst', type: 'software_Package', spdxId: '\ufeffid', name: '\ufeffname' }]),
  'vulnerabilities': document([
    pack('p1'), pack('p2', { spdxId: 'p1' }), pack('p3'), file('v1', { type: 'security_Vulnerability', name: undefined, externalIdentifier: ['_:cve', { type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: 'CVE-2026-0002' }] }),
    { '@id': '_:cve', type: 'ExternalIdentifier', externalIdentifierType: 'cve', identifier: 'CVE-2026-0001' }, file('v2', { type: 'security_Vulnerability' }), file('v3', { type: 'security_Vulnerability', name: 'CVE-2026-0001' }),
    relation('a1', 'v1', ['p1', 'p3', 'gone'], 'affects', { type: 'security_VexAffectedVulnAssessmentRelationship' }), relation('a2', 'v2', ['p3', 'v2'], 'fixedIn', { type: 'security_VexFixedVulnAssessmentRelationship' }),
    relation('a3', 'v3', 'p3', 'doesNotAffect', { type: 'security_VexNotAffectedVulnAssessmentRelationship' }), relation('a5', 'v2', 'p1', 'fixedIn', { type: 'security_VexFixedVulnAssessmentRelationship', security_withdrawnTime: '2026-01-01T00:00:00Z' }), relation('a4', 'v1', 'p1', 'hasAssessmentFor', { type: 'security_CvssV3VulnAssessmentRelationship', security_score: 7.5 }), relation('h1', 'p1', ['v2', 'gone2'], 'hasAssociatedVulnerability'),
  ]),
  'texts of packages': document([
    pack('p1', { '@id': 'other', software_copyrightText: 'one\r\ntwo', software_attributionText: ['NONE', ' NOASSERTION ', 'three\nfour', '\ufeffNONE\u00a0', '\u0085NONE'], comment: '\nsecond line', software_downloadLocation: 'https://example.org/a b', software_homePage: 'https://example.org/ä' }),
    pack('p2', { software_packageUrl: ['pkg:a/b@1', 'pkg:a/b@1', ''], externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'purl', identifier: 'pkg:a/b@1' }, { externalIdentifierType: 'packageUrl', identifier: 'pkg:c/d@2' }, '_:e', 'p1', { externalIdentifierType: 'cpe23', identifier: 'cpe:2.3:a' }, { externalIdentifierType: 'cpe22', identifier: 'cpe:/a' }, { externalIdentifierType: 'cpe23', identifier: '' }], software_downloadLocation: 'https://example.org/ä' }),
    { '@id': '_:e', type: 'ExternalIdentifier', externalIdentifierType: 'cpe23', identifier: 'cpe:2.3:b' }, { type: 'software_Package', '@id': 'p3', software_packageUrl: '', suppliedBy: ['A', { spdxId: 'A' }, NO_ASSERTION, 'https://spdx.org/rdf/3.0.1/terms/Core/NoneElement'], originatedBy: 'urn:gone' }, { type: 'Person', spdxId: 'A', name: 'A' },
    file('g1', { software_copyrightText: 'one\r\ntwo', software_attributionText: 'five' }), file('g2', { software_copyrightText: 7 }), relation('t1', 'p1', ['g1', 'p2']), relation('t2', 'g1', ['g2', 'gone']), relation('t3', 'p1', ['p2', 'p3', 'p2'], 'dependsOn'),
  ]),
  'names in Japanese': manyNames((_, name) => ({ name })),
  'every string outside ASCII': manyNames((i, name) => ({ spdxId: `урн:Файл/${name}`, name, comment: `Σχόλιο ΣΑΣ ${i}`, software_copyrightText: `©İ${name}` })),
  'byte 0 in strings': document([pack('É\u0000Ä', { name: 'Σ\u0000Σ' }), file('\u0000', { name: 'ΑΣ\u0000' }), file('Ö', { name: 'Ω\u0000\u0000ω' })]),
  empty: '{"@graph":[]}',
  'repeated id': document([pack('X', { name: 'one' }), pack('X', { name: 'two' }), pack('Y'), relation('r', 'Y', ['X']), relation('r2', 'X', ['Y'], 'dependsOn')]),
  'id that no element has': document([pack('Y'), relation('r', 'Y', ['gone']), relation('r2', 'gone', ['Y'])]),
  'empty id and no id': document([{ type: 'software_Package', name: 'noid' }, pack('', { name: 'emptyid' }), pack('Y'), relation('r', 'Y', ['']), relation('r2', '', ['Y'], 'dependsOn'), { type: 'software_Sbom', element: ['f'] }, file('f')]),
  'nested references': document([{ type: 'CreationInfo', '@id': '_:c', createdBy: ['A', { '@id': 'A' }] }, { type: 'Person', spdxId: 'A' }, pack('Y', { creationInfo: { '@id': '_:c' }, x_custom: { creationInfo: '_:c' }, externalIdentifier: [[{ '@id': '_:c' }]], externalRef: [{ type: 'ExternalRef', spdxId: 'in', creationInfo: '_:c', from: 'A' }], suppliedBy: ['A', 'A'], originatedBy: ['A', null, 3] })]),
  'licenses that share an id, and a set that names itself': document([...['a', 'b'].map((name) => ({ type: 'expandedlicensing_CustomLicense', spdxId: 'L', name })), { type: 'expandedlicensing_DisjunctiveLicenseSet', spdxId: 'S', expandedlicensing_member: ['L', 'S'] }]),
  'order of X and Y': document([pack('X'), pack('Y'), pack('Z', { suppliedBy: 'X' })]),
  'type lists': document([{ type: ['Zeta', 'alpha'], spdxId: '1' }, { type: ['software_Package'], spdxId: '2' }, { type: ['software_Package', 'x_Extra'], spdxId: '3' }, { type: ['software_Package', 'Relationship'], spdxId: '4', from: '2', to: ['3'], relationshipType: 'contains' }, { spdxId: '5' }, { type: 7, spdxId: '6' }, { type: [], spdxId: '7' }, { type: 'SpdxDocument', spdxId: '8' }, { type: 'SpdxDocument', spdxId: '9' }]),
  'types that do not inherit from each other': document([
    ...[['software_Package', 'software_File'], ['software_File', 'software_Package'], ['Person', 'software_Package'], ['security_Vulnerability', 'software_Package'], ['software_File', 'simplelicensing_LicenseExpression'], ['ai_AIPackage', 'dataset_DatasetPackage'], ['software_Package', 'SpdxDocument'], ['Tool', 'Person'], ['software_File', 'x_Own'], ['x_b', 'X_c', 'x_B'], ['x_Own', 'core_Own', 'ai_Own'], ['', 'x_Own'], ['software_File', 'Artifact', 'software_Package', 'software_Package']]
      .map((type, i) => pack(`t${i}`, { type })),
    relation('r1', 't0', ['t1', 't2'], 'contains', { type: ['Tool', 'Relationship'] }), relation('r2', 't2', ['t0', 't8'], 'contains', { type: ['software_Package', 'LifecycleScopedRelationship'] }),
  ]),
  'numbers that JavaScript writes in another way': `{"@graph":[${['7.50', '1E3', '0.0000001', '-0', '12345678901234567890', '100000000000000000000000', '1.0', '1e400', '[1.50,{"a":2.0}]'].map((value, i) => `{"type":"software_Package","spdxId":"n${i}","name":"n${i}","x_value":${value}}`).join()}]}`,
  'many relationship types': document([pack('Y'), ...Array.from({ length: 70_000 }, (_, i) => relation(`r${i}`, 'Y', ['Y'], `t${i}`))]),
  values: '{"@graph":[{"a":null,"b":false,"c":true,"n":[1e400,-0,1.0,1e21,1e-7,12345678901234567890,0.1,-1.5e-9,123456789012345678901234,5e-324,1.7976931348623157e308,100,-20,1e2],"o":{},"l":[],"s":"a\\"b\\\\c\\n\\t\\u0001\\u007f\\u2028\\/"}]}',
  [HALVES]: '{"@graph":[{"type":"software_File","spdxId":"u/\\ud800x","name":"A\\ud800B"},{"type":"software_File","spdxId":"v","name":"\\ud83d\\ude00 \\udc00\\ud800","\\udfff":1}]}',
  'characters outside ASCII': document([file('Ünï/Ä', { name: 'İstanbul ΟΔΟΣ K' }), file('urn:É/b', { comment: 'straße ẞ 日本語' }), relation('r', 'urn:É/b', ['Ünï/Ä'])]),
  'relationship of several ends': document([pack('a'), pack('b'), pack('c'), relation('r', ['a', 'b'], ['b', 'c']), relation('r2', ['a', 'b'], ['b', 'c'], 'dependsOn'), relation('r3', [], []), relation('r4', 'a', ['b', 'b', 'a'], 'dependsOn')]),
  'license relationships that name no license': document([pack('a'), relation('r', 'a', [], 'hasConcludedLicense'), relation('r2', 'a', ['gone'], 'hasDeclaredLicense')]),
  'to before from': document([pack('a'), pack('b'), { type: 'Relationship', spdxId: 'r', creationInfo: '_:c', to: ['b'], from: 'a', relationshipType: 'contains' }]),
  'ends of an element that is no relationship': document([{ type: 'simplelicensing_LicenseExpression', spdxId: 'L' }, pack('p', { from: 'L', to: ['L'] }), pack('q', { from: { spdxId: 'L' }, suppliedBy: 'L' })]),
  'a CreationInfo inside the document': document([{ type: 'Person', spdxId: 'A', name: 'Ann' }, { type: 'Tool', spdxId: 'T', name: 'tool' }, { type: 'software_Sbom', spdxId: 'S', creationInfo: '_:other', createdBy: 'gone', element: ['A', 'T'] }, { type: 'CreationInfo', '@id': '_:other', createdBy: 'T' },
    { type: 'SpdxDocument', spdxId: 'd', rootElement: 'S', dataLicense: 'https://spdx.org/licenses/CC0-1.0', creationInfo: { type: 'CreationInfo', created: '2026-01-01T00:00:00Z', specVersion: '3.0.1', createdBy: ['A'], createdUsing: ['T'], comment: 'x' } }]),
  'name equal to an id': document([pack('urn:x:a', { name: 'urn:x:b' }), { type: 'software_Package', spdxId: 'urn:x:b' }]),
  keys: '{"x":1,"@graph":[{"b":1,"5":2,"__proto__":{"q":1},"1":null,"4294967295":1,"01":2},{"b":"first","a":{"b":[{}]}}],"z":{}}',
  'an algorithm with a colon': document([file('f', { verifiedUsing: [hash('ab12', 'x:y')] }), file('g', { verifiedUsing: [hash('y: ab', 'x')] }), file('h', { verifiedUsing: [hash('ab', 'x')] })]),
  'a backslash before what looks like a half': document([file('C:\\ud800x', { name: '\\\\udc00' })]),
  'strings that a needle could join': document([file('f/ab', { name: 'ab', comment: 'cd' }), file('b', { name: 'c' }), file('g/\u{1f600}', { name: 'x\u{1f600} y' })]),
  'cells of Files': document([
    pack('p1', { name: 'alpha' }), pack('p2', { name: 'beta, gamma' }), file('f1', { verifiedUsing: [hash('ab12'), hash('cd34', 'md5')] }), file('f2', { software_fileKind: 'directory' }), file('f3', { verifiedUsing: ['_:h'] }),
    { ...hash('ee55', 'sha512'), '@id': '_:h' }, { type: 'software_Snippet', spdxId: 's1', software_snippetFromFile: 'f1' }, { type: 'software_Snippet', spdxId: 's2', software_snippetFromFile: ['s1'] }, { type: 'software_Snippet', spdxId: 's3', software_snippetFromFile: 'f4' }, file('f4'),
    { type: 'simplelicensing_LicenseExpression', spdxId: 'L', simplelicensing_licenseExpression: 'MIT' }, relation('c1', 'p1', ['f1', 'f2', 'p2']), relation('c2', 'p2', ['f1', 'f3']),
    relation('l1', 'f1', ['L', NO_ASSERTION], 'hasDeclaredLicense'), relation('l2', 'f2', ['urn:gone/license'], 'hasConcludedLicense'), { type: 'software_Sbom', spdxId: 'B', name: 'bom', element: ['f4', 'f1'], rootElement: ['p1', 'f4'] }, relation('c3', 'B', ['f4']),
    relation('u1', ['f1', 'f3'], ['L'], 'hasConcludedLicense'), relation('d1', 'p1', ['p2', 'gone'], 'dependsOn'), relation('d2', 'p2', ['p1'], 'dependsOn'),
  ]),
  'equal labels, one of them an id': document([pack('A', { name: 'X' }), { type: 'software_Package', spdxId: 'X' }, pack('p'), relation('r', 'p', ['A', 'X'], 'dependsOn')]),
  'nested relationship ends': document([pack('a'), pack('b'), { type: 'Relationship', spdxId: 'r', from: { spdxId: 'a' }, to: [{ '@id': 'b' }, { name: 'x' }, null], relationshipType: 'contains' }, { type: 'LifecycleScopedRelationship', spdxId: 'r2', from: 'a', to: 'b', relationshipType: 'dependsOn', scope: 'build' }]),
  deep: `{"@graph":[{"a":${'['.repeat(60)}${']'.repeat(60)}}]}`,
};

// Input that today's code reads and the kernel refuses, by decision: the rules and limits of the library. Each with a part of the reason.
const many = <T>(length: number, item: (i: number) => T): T[] => Array.from({ length }, (_, i) => item(i));
export const REFUSED: Readonly<Record<string, readonly [text: string, reason: string]>> = {
  'a repeated name': ['{"@graph":[{"a":{"b":1,"b":2}}]}', 'a property twice'],
  '101 types': [document([{ type: many(101, (i) => `t${i}`) }]), 'more than 100 types'],
  '65 levels': [`{"@graph":[{"a":${'['.repeat(62)}${']'.repeat(62)}}]}`, 'more than 64 objects and arrays'],
  '257 properties': [document([Object.fromEntries(many(257, (i) => [`k${i}`, i]))]), 'more than 256 properties'],
  '4,097 names': [document(many(4097, (i) => ({ [`k${i}`]: i }))), 'more than 4096 different names'],
  'a long name': [document([{ ['k'.repeat(1025)]: 1 }]), 'more than 1024 bytes'],
  'a long number': [`{"@graph":[{"a":${'1'.repeat(65)}}]}`, 'more than 64 characters'],
  'a long id': [document([{ spdxId: 'i'.repeat((32 << 10) + 1) }]), 'more than 32768 bytes'],
  'a long string': [document([{ name: 's'.repeat((4 << 20) + 1) }]), 'more than 4194304 bytes'],
};

// The names of DOCUMENTS that take too long for the light tests.
export const HEAVY: readonly string[] = ['texts in ASCII', 'names in Japanese', 'every string outside ASCII', 'many relationship types'];

// Documents with a list of 50,000 items in one cell.
const LONG = 50_000;
const packs = Array.from({ length: LONG }, (_, i) => pack(`p/${i}`)), ids = packs.map(({ spdxId }) => spdxId);
export const LONG_LISTS: Readonly<Record<string, string>> = {
  'a package with many dependencies': document([pack('x'), ...packs, relation('r', 'x', ids, 'dependsOn')]),
  'a file in many packages': document([file('x'), ...packs, relation('r', ids, ['x'])]),
  'a package with many vulnerabilities': document([pack('x'), ...ids.map((id, i) => ({ type: 'security_Vulnerability', spdxId: id, name: `CVE-2026-${10_000 + i}` })), relation('r', 'x', ids, 'hasAssociatedVulnerability')]),
};

// Documents in which files contain files, below a package or a collection: a chain, and 50 chains side by side.
const HELD = 100_000;
const nested = (holder: { type: string; spdxId: string; element?: string[] }, parentOf: (i: number) => number) => document([holder, pack('p2'), ...Array.from({ length: HELD }, (_, i) => file(`f/${i}`)), relation('top', holder.spdxId, ['f/0']), relation('q', 'p2', [`f/${HELD / 2}`]), ...Array.from({ length: HELD - 1 }, (_, i) => relation(`r/${i}`, `f/${parentOf(i + 1)}`, [`f/${i + 1}`]))]);
const SHAPES: Readonly<Record<string, (i: number) => number>> = { chain: (i) => i - 1, '50 chains': (i) => (i < 50 ? i - 1 : i - 50) };
export const NESTED: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(SHAPES).flatMap(([shape, parentOf]) => [
  [`${shape} in a package`, nested(pack('p1'), parentOf)],
  [`${shape} in a collection that names each file`, nested({ type: 'software_Sbom', spdxId: 'B', element: Array.from({ length: HELD }, (_, i) => `f/${i}`) }, parentOf)],
]));

export const NEEDLES = ['', 'σας', 'ａｂｃ部', '語の資料1', 'файл/ä', 'openembedded', 'zzqx', 'e', '/file/1', 'package/libabsl-base2601_0_0/file', 'creation', 'sha256', '00', 'cve-2026-25068', 'apache', 'license/', 'b5868', 'file', 'directory', 'snippet', 'noassertion', 'mit', 'sha256: ab', 'sha512: e', 'a256: a', ': e', 'sha256:', 'sha256:a', 'alpha, beta', ', gamma', 'gamma, ', 'false', 'null', 'NULL', 'true', 'İ', 'k', 'σ', 'ς', 'ß', '日本', 'é/b', 'gone/lic', 'libabsl', '#', '/', 'x', 'a"b', '\\', 'spdx.org', ':', ',', 'relationship', 'software_f', 'b\0c', '\0', '\0ω', 'x:y: a', '7.50', '7.5', '1e3', '1000', '1e-7', '12345678901234567890', '12345678901234567000', '1e+23', '2.0'];
