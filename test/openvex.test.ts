import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOpenVex, VexError } from '../src/model/openvex.ts';

function document(statements: unknown[], context = 'https://openvex.dev/ns/v0.2.0'): string {
  return JSON.stringify({ '@context': context, '@id': 'https://example.org/vex/1', author: 'Example', timestamp: '2026-12-01T00:00:00Z', version: 1, statements });
}

const AFFECTED = {
  vulnerability: { name: 'CVE-2026-0001', aliases: ['GHSA-aaaa', ''] },
  status: 'affected',
  action_statement: 'Update to 2.0.',
  status_notes: 'Reachable through the API.',
  products: [{ '@id': 'pkg:npm/left-pad@1.3.0' }, { identifiers: { purl: 'pkg:npm/right-pad@1.0.0', cpe23: 'cpe:2.3:a:example:right-pad:1.0.0:*:*:*:*:*:*:*' } }],
};

function failure(text: string): string {
  try {
    parseOpenVex(text, 'a.openvex.json');
  } catch (error) {
    assert.ok(error instanceof VexError);
    return error.message;
  }
  return assert.fail('The reader accepted the text');
}

describe('the OpenVEX reader', () => {
  it('reads the name of a vulnerability without outer blanks, and refuses a blank one', () => {
    const named = (name: string): string => document([{ ...AFFECTED, vulnerability: { name } }]);
    assert.equal(parseOpenVex(named(' CVE-2026-0001 '), 'a')[0]!.vulnerability, 'CVE-2026-0001');
    assert.match(failure(named(' ')), /vulnerability\.name is empty/);
  });

  it('turns a statement into the data that the page uses, and keeps the order', () => {
    const second = { vulnerability: { name: 'CVE-2026-0002' }, status: 'not_affected', justification: 'component_not_present' };
    assert.deepEqual(parseOpenVex(document([AFFECTED, second]), 'a.openvex.json'), [
      {
        source: 'a.openvex.json',
        vulnerability: 'CVE-2026-0001',
        aliases: ['GHSA-aaaa'],
        status: 'affected',
        products: [
          { label: 'pkg:npm/left-pad@1.3.0', purls: ['pkg:npm/left-pad@1.3.0'] },
          { label: 'pkg:npm/right-pad@1.0.0', purls: ['pkg:npm/right-pad@1.0.0'] },
        ],
        justification: '',
        notes: 'Reachable through the API.',
        impact: '',
        action: 'Update to 2.0.',
        time: '2026-12-01T00:00:00Z',
      },
      { source: 'a.openvex.json', vulnerability: 'CVE-2026-0002', aliases: [], status: 'not_affected', products: [{ label: '', purls: [] }], justification: 'component_not_present', notes: '', impact: '', action: '', time: '2026-12-01T00:00:00Z' },
    ]);
  });

  it('takes the time of a statement from its last update, then from its start, then from the document', () => {
    const [last, start, made] = ['2026-12-03T00:00:00Z', '2026-12-02T00:00:00Z', '2026-12-01T00:00:00Z'], times = (more: object, ofDocument: object = {}): string[] => parseOpenVex(JSON.stringify({ ...JSON.parse(document([{ ...AFFECTED, ...more }])) as object, ...ofDocument }), 'a').map(({ time }) => time);
    assert.deepEqual([times({ timestamp: start, last_updated: last }), times({ timestamp: start }), times({}), times({}, { last_updated: last })], [[last], [start], [made], [last]]);
  });

  it('labels a product by its package URL, then its @id, and reads no CPE name', () => {
    const products = [
      { '@id': 'https://example.org/app', identifiers: { purl: 'pkg:npm/a@1' } },
      { '@id': 'https://example.org/app' },
      { '@id': 'PKG:npm/c@1' },
      { identifiers: { cpe22: 'cpe:/a:example:b:1' } },
    ];
    const [statement] = parseOpenVex(document([{ vulnerability: { name: 'V' }, status: 'fixed', products }]), 'a.openvex.json');
    assert.deepEqual(statement?.products, [
      { label: 'pkg:npm/a@1', purls: ['pkg:npm/a@1'] },
      { label: 'https://example.org/app', purls: [] },
      { label: 'PKG:npm/c@1', purls: ['PKG:npm/c@1'] },
      { label: '', purls: [] },
    ]);
  });

  it('reads every 0.2.x context', () => {
    assert.equal(parseOpenVex(document([AFFECTED], 'https://openvex.dev/ns/v0.2.7'), 'a.openvex.json').length, 1);
  });

  it('names the file when the text is not JSON', () => {
    assert.equal(failure('{"statements": ['), 'a.openvex.json: not JSON');
  });

  it('refuses an @context that is not 0.2.x', () => {
    for (const context of ['https://openvex.dev/ns', 'https://openvex.dev/ns/v0.0.1', 'https://openvex.dev/ns/v0.3.0', 'https://openvex.dev/ns/v1.0.0']) {
      assert.match(failure(document([AFFECTED], context)), /^a\.openvex\.json: @context is .* only OpenVEX 0\.2\.x/);
    }
  });

  it('refuses JSON that is not an OpenVEX document, with the place of the first defect', () => {
    assert.match(failure('[]'), /^a\.openvex\.json: not OpenVEX 0\.2\.x: must be object/);
    assert.match(failure('{"@context": "https://openvex.dev/ns/v0.2.0"}'), /^a\.openvex\.json: not OpenVEX 0\.2\.x: must have required property/);
    assert.match(failure(document([{ ...AFFECTED, status: 'resolved' }])), /^a\.openvex\.json: not OpenVEX 0\.2\.x: statements\.0\.status must be equal to one of the allowed values$/);
  });

  it('refuses a vulnerability with an empty name', () => {
    assert.match(failure(document([AFFECTED, { vulnerability: { name: '' }, status: 'fixed' }])), /^a\.openvex\.json: not OpenVEX 0\.2\.x: statements\.1\.vulnerability\.name is empty$/);
  });

  it('refuses two statements that are the same, in any order of their keys', () => {
    assert.match(failure(document([AFFECTED, Object.fromEntries(Object.entries(AFFECTED).reverse())])), /duplicate items/);
    assert.match(failure(document([AFFECTED, { ...AFFECTED }])), /^a\.openvex\.json: not OpenVEX 0\.2\.x: statements must NOT have duplicate items/);
  });

  it('applies the conditions of the schema to the status', () => {
    assert.match(failure(document([{ vulnerability: { name: 'V' }, status: 'affected' }])), /action_statement/);
    assert.match(failure(document([{ vulnerability: { name: 'V' }, status: 'not_affected' }])), /not OpenVEX 0\.2\.x/);
  });
});
