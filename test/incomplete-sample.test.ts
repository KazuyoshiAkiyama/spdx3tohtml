import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { checkModelConformance } from '../src/model/conformance.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { cellText, tableFacts, tabRows } from '../src/model/tables.ts';
import { validateDocument } from '../src/model/validate.ts';
import { fixture, repoPath } from './fixture.ts';

// A document that the tool opens although it is not complete: the page is
// then the place where a person sees what is missing and fills it in.
describe('incomplete sample', () => {
  const doc = parseDocument(fixture('incomplete-sample.spdx.json'));
  const graph = graphOf(doc);
  const at = (suffix: string): number => graph.findIndex((obj) => String(obj['spdxId'] ?? obj['@id']).endsWith(suffix));

  it('is read whole and split over the tabs', () => {
    assert.equal(graph.length, 22);
    assert.deepEqual(tableFacts(doc).counts, { packages: 4, files: 4, licenses: 2, relationships: 13, document: 1, other: 3 });
  });

  it('fails the schema where a required property is missing or a value is outside its vocabulary', () => {
    const issues = validateDocument(doc);
    const found = (suffix: string, message: RegExp): boolean => issues.some((issue) => issue.graphIndex === at(suffix) && message.test(issue.message));
    assert.ok(found('_:CreationInfo0', /required property 'createdBy'/));
    assert.ok(found('package/unnamed', /required property 'creationInfo'/));
    assert.ok(found('package/unnamed', /required property 'hashValue'/));
    assert.ok(found('snippet/checksum-loop', /required property 'software_snippetFromFile'/));
    assert.ok(found('license/vendor-eula', /required property 'simplelicensing_licenseText'/));
    assert.ok(found('relationship/untyped', /required property 'relationshipType'/));
    assert.ok(found('relationship/untyped', /required property 'to'/));
    assert.ok(found('relationship/unknown-type', /allowed values/));
    // The complete package beside the incomplete ones is not reported.
    assert.equal(issues.some((issue) => issue.graphIndex === at('package/gateway-app')), false);
  });

  it('fails the model check where the model makes a property mandatory for the class', () => {
    const missing = checkModelConformance(doc).map((issue) => `${issue.id?.split('/').at(-1)}.${issue.key}`);
    assert.deepEqual(missing, [
      'unnamed.name',
      'intent-model.releaseTime', 'intent-model.suppliedBy', 'intent-model.software_downloadLocation',
      'intent-model.software_packageVersion', 'intent-model.software_primaryPurpose',
      'unnamed.name',
    ]);
  });

  it('shows the gaps as empty cells: a package with no license and a file that no package owns', () => {
    const packages = tabRows(doc, 'packages', null);
    const codec = packages.find((row) => cellText(row.cells.name) === 'libcodec');
    assert.ok(codec);
    for (const column of ['version', 'supplier', 'declared', 'concluded', 'copyright'] as const) assert.equal(cellText(codec.cells[column]), '', column);
    const orphan = tabRows(doc, 'files', null).find((row) => cellText(row.cells.name) === 'notes/orphan.txt');
    assert.deepEqual(orphan?.cells.package, { kind: 'chips', chips: [], unowned: true });
    assert.equal(cellText(orphan?.cells.declared), '');
  });

  it('matches the committed English and Japanese examples', async () => {
    for (const lang of ['en', 'ja']) {
      const cwd = await mkdtemp(join(tmpdir(), 'spdx3-incomplete-'));
      const output = join(cwd, 'out.html');
      const result = spawnSync(process.execPath, [repoPath('dist', 'cli.js'), repoPath('fixtures', 'incomplete-sample.spdx.json'), '--lang', lang, '-o', output], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      const fresh = await readFile(output, 'utf8');
      const committed = await readFile(repoPath('examples', `incomplete-sample.${lang}.html`), 'utf8');
      assert.equal(fresh === committed, true, `examples/incomplete-sample.${lang}.html is stale`);
    }
  });
});
