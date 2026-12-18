import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { mount, type MountOptions } from '../src/app/mount.ts';
import { fixture, noticesJson } from './fixture.ts';

function rel(id: string, from: string, relationshipType: string, to: string[]): Record<string, unknown> {
  return { type: 'Relationship', spdxId: id, from, relationshipType, to };
}

const SAMPLE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'sample document', rootElement: ['urn:fw'] },
    { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
    {
      type: 'software_Package',
      spdxId: 'urn:fw',
      name: 'firmware',
      suppliedBy: 'urn:ann',
      software_copyrightText: 'Copyright firmware',
      verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'a'.repeat(64) }, { type: 'Hash', algorithm: 'sha512', hashValue: 'b'.repeat(128) }],
    },
    { type: 'software_Package', spdxId: 'urn:lib', name: 'library' },
    { type: 'software_Package', spdxId: 'urn:tool', name: 'tool' },
    { type: 'software_File', spdxId: 'urn:fw-file', name: 'boot.bin', software_copyrightText: 'Copyright boot' },
    { type: 'software_File', spdxId: 'urn:lib-file', name: 'lib.c' },
    { type: 'software_File', spdxId: 'urn:stray', name: 'stray.txt' },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', name: 'MIT', simplelicensing_licenseExpression: 'MIT' },
    rel('urn:r1', 'urn:fw', 'contains', ['urn:fw-file']),
    rel('urn:r2', 'urn:lib', 'contains', ['urn:lib-file']),
    rel('urn:r3', 'urn:fw', 'dependsOn', ['urn:lib', 'urn:tool']),
    rel('urn:r4', 'urn:lib', 'hasDeclaredLicense', ['urn:mit']),
  ],
});

const PURL_GIVEN_TWICE = 'pkg:generic/model@3';

const NESTED = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' },
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc', creationInfo: '_:info', rootElement: ['urn:sbom'], dataLicense: 'urn:cc0' },
    { type: 'SpdxDocument', spdxId: 'urn:doc2', name: 'second document' },
    { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
    { type: 'software_Sbom', spdxId: 'urn:sbom', name: 'sbom', rootElement: ['urn:fw'], element: ['urn:fw', 'urn:loose'] },
    {
      type: 'software_Package',
      spdxId: 'urn:fw',
      name: 'firmware',
      suppliedBy: 'urn:ann',
      software_copyrightText: 'Copyright firmware',
      software_packageUrl: 'pkg:generic/fw@1',
      externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'cpe23', identifier: 'cpe:2.3:a:acme:fw:1' }],
    },
    {
      type: 'software_Package',
      spdxId: 'urn:lib',
      name: 'library',
      software_copyrightText: 'NOASSERTION',
      software_attributionText: ['Thanks to the library authors'],
      externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'packageUrl', identifier: 'pkg:generic/lib@2' }],
    },
    {
      type: 'ai_AIPackage',
      spdxId: 'urn:model',
      name: 'model',
      software_packageUrl: PURL_GIVEN_TWICE,
      externalIdentifier: [{ type: 'ExternalIdentifier', externalIdentifierType: 'packageUrl', identifier: PURL_GIVEN_TWICE }],
    },
    { type: 'dataset_DatasetPackage', spdxId: 'urn:data', name: 'data', software_primaryPurpose: 'data' },
    { type: 'software_File', spdxId: 'urn:fw-file', name: 'boot.bin', software_copyrightText: 'Copyright boot' },
    { type: 'software_File', spdxId: 'urn:lib-file', name: 'lib.c', software_copyrightText: 'Copyright lib' },
    { type: 'software_File', spdxId: 'urn:loose', name: 'loose.txt', software_copyrightText: 'NONE' },
    { type: 'software_File', spdxId: 'urn:stray', name: 'stray.txt' },
    { type: 'software_Snippet', spdxId: 'urn:snip', name: 'snippet', software_snippetFromFile: 'urn:lib-file' },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:mit', name: 'MIT License', simplelicensing_licenseExpression: 'MIT' },
    { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:cc0', simplelicensing_licenseExpression: 'CC0-1.0' },
    { type: 'expandedlicensing_CustomLicense', spdxId: 'urn:custom', name: 'Custom', simplelicensing_licenseText: 'text' },
    rel('urn:r1', 'urn:fw', 'contains', ['urn:fw-file', 'urn:lib']),
    rel('urn:r2', 'urn:lib', 'contains', ['urn:lib-file']),
    rel('urn:r3', 'urn:fw', 'dependsOn', ['urn:lib']),
    rel('urn:r4', 'urn:lib', 'dependsOn', ['urn:model']),
    rel('urn:r5', 'urn:fw', 'hasDeclaredLicense', ['urn:mit']),
    rel('urn:r6', 'urn:lib', 'hasDeclaredLicense', ['urn:mit']),
    rel('urn:r7', 'urn:fw', 'hasConcludedLicense', ['https://spdx.org/rdf/3.0.1/terms/Licensing/NoAssertionLicense']),
    { type: 'LifecycleScopedRelationship', spdxId: 'urn:r8', from: 'urn:data', relationshipType: 'hasPrerequisite', to: ['urn:fw'], scope: 'build' },
    // r9 to r11 repeat targets on purpose: the rollups of firmware name each target once.
    rel('urn:r9', 'urn:fw', 'contains', ['urn:lib', 'urn:fw-file', 'urn:lib']),
    rel('urn:r10', 'urn:fw', 'dependsOn', ['urn:model', 'urn:lib', 'urn:model']),
    rel('urn:r11', 'urn:fw', 'hasDeclaredLicense', ['urn:cc0', 'urn:mit']),
  ],
});

function open(source: string = SAMPLE, extra: Partial<MountOptions> = {}) {
  const document = globalThis.document;
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const seen: GraphElements[] = [];
  let attached = 0;
  const mounted = mount({
    root,
    document: parseDocument(source),
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson() },
    searchDelay: 0,
    confirm: () => false,
    attachGraph: (_container, elements) => {
      attached += 1;
      seen.push(elements);
      return {
        update(next) {
          seen.push(next);
        },
        show() {},
        setBoxSelect() {},
        destroy() {},
      };
    },
    ...extra,
  });
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const fire = (target: Element, type: string, key?: string): void => {
    const event = new view.Event(type, { bubbles: type !== 'focus', cancelable: true });
    if (key !== undefined) Object.defineProperty(event, 'key', { value: key });
    target.dispatchEvent(event);
  };
  const click = (selector: string): void => fire(find(selector), 'click');
  const tab = (id: string): void => click(`button[data-role="tab"][data-tab="${id}"]`);
  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('tbody tr')];
  const row = (name: string): HTMLElement => {
    const found = rows().find((item) => item.querySelector('td[data-column="name"]')?.textContent === name);
    assert.ok(found, name);
    return found;
  };
  const cell = (name: string, column: string): HTMLElement => {
    const found = row(name).querySelector<HTMLElement>(`td[data-column="${column}"]`);
    assert.ok(found, `${name}.${column}`);
    return found;
  };
  const names = (): string[] => rows().map((item) => item.querySelector('td[data-column="name"]')?.textContent ?? '');
  const table = (...columns: string[]): string[][] => rows().map((item) => columns.map((column) => {
    const held = item.querySelector(`td[data-column="${column}"]`);
    const chips = [...(held?.querySelectorAll('.chip') ?? [])].map((chip) => chip.textContent);
    return chips.length > 0 ? chips.join(', ') : held?.querySelector<HTMLElement>('button[data-role="cell-overflow"]')?.title ?? held?.textContent ?? '';
  }));
  const counts = (): Record<string, string> => Object.fromEntries([...root.querySelectorAll('button[data-role="tab"]')].map((button) => [button.getAttribute('data-tab') ?? '', button.querySelector('.tab-count')?.textContent ?? '']));
  const inspected = (): string => root.querySelector<HTMLTextAreaElement>('#inspector textarea[data-key="name"]')?.value ?? '';
  const search = (value: string): void => {
    const input = find<HTMLInputElement>('input[data-role="search"]');
    input.value = value;
    fire(input, 'input');
  };
  const page = (): string | null => find('.shell').getAttribute('data-page');
  const drawn = (): string[] => (seen.at(-1)?.nodes ?? []).map((node) => node.data.label).sort();
  return { document, root, mounted, seen, find, fire, click, tab, rows, row, cell, names, table, counts, inspected, search, page, drawn, attached: () => attached };
}

const panelRows = (panel: Element, section: string): string[][] => [...panel.querySelectorAll(`section[data-section="${section}"] dl > div`)].map((pair) => [pair.querySelector('dt')?.textContent ?? '', pair.querySelector('dd')?.textContent ?? '']);

describe('table page', () => {
  it('opens on the Packages tab and leaves the graph undrawn until its page is shown', () => {
    const { find, page, names, counts, attached, click } = open();
    assert.equal(page(), 'table');
    assert.equal(find('button[data-role="page-table"]').getAttribute('aria-pressed'), 'true');
    assert.equal(find('button[data-tab="packages"]').getAttribute('aria-selected'), 'true');
    assert.deepEqual(names(), ['firmware', 'library', 'tool']);
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '3', licenses: '1', relationships: '5', document: '1', other: '1' });
    assert.equal(find('.shell').getAttribute('data-side'), 'on');
    assert.equal(attached(), 0);
    click('button[data-role="page-graph"]');
    assert.equal(attached(), 1);
    assert.equal(page(), 'graph');
  });

  it('opens on the graph when the caller asks for it', () => {
    const { page, attached } = open(SAMPLE, { page: 'graph' });
    assert.equal(page(), 'graph');
    assert.equal(attached(), 1);
  });

  it('shows the rows of each tab and the document as a panel', () => {
    const { tab, names, rows, table, find, root, cell, inspected, click } = open();
    tab('files');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    assert.equal(cell('boot.bin', 'package').textContent, 'firmware');
    assert.equal(cell('stray.txt', 'package').textContent, 'Unowned');
    tab('licenses');
    assert.deepEqual(names(), ['MIT']);
    tab('relationships');
    assert.equal(rows().length, 5);
    assert.deepEqual(table('to').flat(), ['boot.bin', 'lib.c', 'library', 'tool', 'MIT']);
    tab('other');
    assert.deepEqual(names(), ['Ann']);
    tab('document');
    assert.equal(root.querySelector('tbody'), null);
    const panel = find('[data-role="document-panel"]');
    assert.match(panel.textContent ?? '', /sample document/);
    assert.equal(panel.querySelector('section[data-section="profiles"]') !== null, true);
    assert.equal(panel.querySelector('button[data-role="chip"]')?.textContent, 'firmware');
    assert.deepEqual(panelRows(panel, 'profiles'), [['Core', '6'], ['Software', '6'], ['Simple Licensing', '1']]);
    click('button[data-role="document-details"]');
    assert.equal(inspected(), 'sample document');
    assert.equal(find('[data-role="document-panel"]'), panel);
  });

  it('splits a nested document over the tabs, rolls each package up, and names the owner of each file', () => {
    const { tab, table, names, counts, click, find } = open(NESTED);
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '5', licenses: '3', relationships: '17', document: '1', other: '5' });
    assert.deepEqual(table('name', 'type', 'supplier', 'concluded', 'declared', 'copyright', 'purl', 'cpe', 'notice', 'files', 'dependencyCount', 'dependencies'), [
      ['firmware', 'software_Package', 'Ann', 'NOASSERTION', 'MIT, CC0-1.0', 'Copyright firmware', 'pkg:generic/fw@1', 'cpe:2.3:a:acme:fw:1', 'Copyright firmware\nThanks to the library authors\nCopyright boot', '1', '2', 'library, model'],
      ['library', 'software_Package', '', '', 'MIT', 'NOASSERTION', 'pkg:generic/lib@2', '', 'Thanks to the library authors\nCopyright lib', '2', '1', 'model'],
      ['model', 'ai_AIPackage', '', '', '', '', PURL_GIVEN_TWICE, '', '', '0', '0', ''],
    ]);
    click('thead button[data-column="files"]');
    click('thead button[data-column="files"]');
    assert.deepEqual(names(), ['library', 'firmware', 'model']);
    tab('files');
    assert.deepEqual(table('name', 'kind', 'package', 'fromFile'), [
      ['boot.bin', 'file', 'firmware', ''],
      ['lib.c', 'file', 'library', ''],
      ['loose.txt', 'file', 'sbom', ''],
      ['stray.txt', 'file', 'Unowned', ''],
      ['snippet', 'snippet', 'library', 'lib.c'],
    ]);
    tab('licenses');
    assert.deepEqual(table('name', 'kind', 'text', 'usedBy'), [
      ['MIT', 'simplelicensing_LicenseExpression', '', '2'],
      ['CC0-1.0', 'simplelicensing_LicenseExpression', '', '2'],
      ['Custom', 'expandedlicensing_CustomLicense', 'licenseText', '0'],
    ]);
    tab('relationships');
    assert.deepEqual(table('id').flat(), ['urn:r1', 'urn:r1', 'urn:r2', 'urn:r3', 'urn:r4', 'urn:r5', 'urn:r6', 'urn:r7', 'urn:r8', 'urn:r9', 'urn:r9', 'urn:r9', 'urn:r10', 'urn:r10', 'urn:r10', 'urn:r11', 'urn:r11']);
    assert.deepEqual(table('from', 'relationshipType', 'to', 'scope', 'class').filter((_, at) => [0, 1, 7, 8].includes(at)), [
      ['firmware', 'contains', 'boot.bin', '', 'Relationship'],
      ['firmware', 'contains', 'library', '', 'Relationship'],
      ['firmware', 'hasConcludedLicense', 'NOASSERTION', '', 'Relationship'],
      ['data', 'hasPrerequisite', 'firmware', 'build', 'LifecycleScopedRelationship'],
    ]);
    tab('other');
    assert.deepEqual(table('name', 'type', 'profile', 'purpose'), [
      ['_:info', 'CreationInfo', 'Core', ''],
      ['Ann', 'Person', 'Core', ''],
      ['second document', 'SpdxDocument', 'Core', ''],
      ['sbom', 'software_Sbom', 'Software', ''],
      ['data', 'dataset_DatasetPackage', 'Dataset', 'data'],
    ]);
    tab('document');
    const panel = find('[data-role="document-panel"]');
    assert.deepEqual([...panel.querySelectorAll('section')].map((section) => section.dataset['section']), ['document', 'creation', 'profiles', 'root']);
    assert.deepEqual(panelRows(panel, 'document').slice(0, 4), [['name', 'doc'], ['spdxId', 'urn:doc'], ['dataLicense', 'CC0-1.0'], ['rootElement', 'sbom']]);
    assert.deepEqual(panelRows(panel, 'creation').slice(0, 2), [['created', '2026-01-01T00:00:00Z'], ['createdBy', 'Ann']]);
    assert.deepEqual(panelRows(panel, 'profiles'), [['Core', '15'], ['Software', '8'], ['Simple Licensing', '2'], ['Expanded Licensing', '1'], ['AI', '1'], ['Dataset', '1']]);
  });

  it('shows only the profiles and the roots on the Document tab of a file without an SpdxDocument', () => {
    const { tab, find } = open(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [{ type: 'software_Package', spdxId: 'urn:a', name: 'alpha' }] }));
    tab('document');
    assert.deepEqual([...find('[data-role="document-panel"]').querySelectorAll('section')].map((section) => section.dataset['section']), ['profiles', 'root']);
  });

  it('marks a file in no package as 未所属 on a Japanese page', () => {
    const { tab, cell } = open(SAMPLE, { lang: 'ja' });
    tab('files');
    assert.equal(cell('stray.txt', 'package').textContent, '未所属');
  });

  it('splits the incomplete sample over the tabs and shows its gaps as empty cells', () => {
    const { tab, cell, counts } = open(fixture('incomplete-sample.spdx.json'));
    assert.deepEqual(counts(), { packages: '4', vulnerabilities: '0', files: '4', licenses: '2', relationships: '13', document: '1', other: '3' });
    for (const column of ['version', 'supplier', 'declared', 'concluded', 'copyright']) assert.equal(cell('libcodec', column).textContent, '', column);
    tab('files');
    assert.equal(cell('notes/orphan.txt', 'package').textContent, 'Unowned');
    assert.equal(cell('notes/orphan.txt', 'declared').textContent, '');
  });

  it('shows the end of an identifier first and keeps the whole of it in the title', () => {
    const outside = 'https://example.org/spdx/elsewhere/package/outside';
    const gpl = 'https://example.org/spdx/elsewhere/license/GPL-2.0-only';
    const lgpl = 'https://example.org/spdx/elsewhere/license/LGPL-2.0-only';
    const noAssertion = 'https://spdx.org/rdf/3.0.1/terms/ExpandedLicensing/NoAssertionLicense';
    const { cell, tab, rows, find, fire, click } = open(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'software_Package', spdxId: 'urn:named', name: 'named' },
        { type: 'software_Package', spdxId: 'urn:bare-package' },
        { type: 'software_File', spdxId: 'urn:bare-file' },
        { type: 'expandedlicensing_CustomLicense', spdxId: 'urn:bare-license', simplelicensing_licenseText: 'text' },
        { type: 'x_Custom', '@id': 'urn:custom' },
        { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
        rel('urn:r', 'urn:named', 'contains', ['urn:bare-file', outside]),
        rel('urn:d', 'urn:bare-package', 'hasDeclaredLicense', [gpl, lgpl, noAssertion]),
      ],
    }));
    const shown = (node: Element | null | undefined): unknown[] => [node?.classList.contains('tail-first'), node?.textContent, node?.getAttribute('title')];
    const filterValues = (column: string): unknown[][] => {
      click(`button[data-role="column-filter"][data-filter-column="${column}"]`);
      const popup = find('[data-role="filter-popup"]');
      const values = [...popup.querySelectorAll('.filter-name')].map(shown);
      fire(popup, 'submit');
      return values;
    };
    assert.deepEqual(shown(cell('named', 'id').firstElementChild), [true, 'urn:named', 'urn:named']);
    assert.deepEqual(shown(cell('named', 'name').querySelector('button')), [false, 'named', 'named']);
    assert.deepEqual(shown(cell('urn:bare-package', 'name').querySelector('button')), [true, 'urn:bare-package', 'urn:bare-package']);
    assert.deepEqual([...cell('urn:bare-package', 'declared').querySelectorAll('.chip')].map(shown), [
      [true, gpl, gpl],
      [true, lgpl, lgpl],
      [false, 'NOASSERTION', noAssertion],
    ]);
    assert.deepEqual(filterValues('declared'), [
      [true, gpl, gpl],
      [true, lgpl, lgpl],
      [false, 'NOASSERTION', 'NOASSERTION'],
      [false, '(blank)', '(blank)'],
    ]);
    tab('files');
    assert.deepEqual(shown(cell('urn:bare-file', 'name').querySelector('button')), [true, 'urn:bare-file', 'urn:bare-file']);
    tab('licenses');
    assert.deepEqual(shown(cell('urn:bare-license', 'name').querySelector('button')), [true, 'urn:bare-license', 'urn:bare-license']);
    assert.deepEqual(shown(cell('urn:bare-license', 'id').firstElementChild), [true, 'urn:bare-license', 'urn:bare-license']);
    tab('other');
    assert.deepEqual(shown(cell('urn:custom', 'name').firstElementChild), [true, 'urn:custom', 'urn:custom']);
    assert.deepEqual(shown(cell('Ann', 'name').firstElementChild), [false, 'Ann', 'Ann']);
    assert.deepEqual(filterValues('name'), [[false, 'Ann', 'Ann'], [true, 'urn:custom', 'urn:custom']]);
    tab('relationships');
    const chips = rows().flatMap((row) => [...row.querySelectorAll('td[data-column="from"] .chip, td[data-column="to"] .chip')]);
    assert.deepEqual(chips.map(shown).slice(0, 4), [
      [false, 'named', 'urn:named'],
      [true, 'urn:bare-file', 'urn:bare-file'],
      [false, 'named', 'urn:named'],
      [true, outside, outside],
    ]);
    assert.deepEqual(chips.slice(0, 4).map((chip) => chip.tagName), ['BUTTON', 'BUTTON', 'BUTTON', 'SPAN']);
  });

  it('shows the element of a selected row, of a focused row, and of a clicked chip in the bottom inspector', () => {
    const { row, cell, fire, inspected, tab, rows, find } = open();
    assert.match(find('#inspector').textContent ?? '', /No object is selected/);
    fire(row('library'), 'click');
    assert.equal(inspected(), 'library');
    assert.equal(row('library').getAttribute('aria-selected'), 'true');
    const kept = row('tool');
    fire(kept, 'focus');
    assert.equal(inspected(), 'tool');
    assert.equal(row('tool'), kept);
    assert.equal(row('library').hasAttribute('aria-selected'), false);
    fire(row('firmware'), 'keydown', 'Enter');
    assert.equal(inspected(), 'firmware');
    const chip = cell('firmware', 'supplier').querySelector('button[data-role="chip"]');
    assert.ok(chip);
    fire(chip, 'click');
    assert.equal(inspected(), 'Ann');
    assert.equal(rows().some((item) => item.hasAttribute('aria-selected')), false);
    tab('relationships');
    const targets = rows().filter((item) => item.querySelector('td[data-column="id"]')?.textContent === 'urn:r3');
    assert.equal(targets.length, 2);
    fire(targets[1] ?? targets[0]!, 'click');
    assert.deepEqual(rows().filter((item) => item.hasAttribute('aria-selected')), targets);
  });

  it('opens the full content of an overflow cell in a popup that Escape closes', () => {
    const { cell, fire, find, root, document, inspected } = open();
    const hashes = cell('firmware', 'hashes').querySelector('button[data-role="cell-overflow"]');
    assert.ok(hashes);
    assert.equal(hashes.textContent, `sha256: ${'a'.repeat(12)}…+1`);
    fire(hashes, 'click');
    const popup = find('[data-role="cell-popup"]');
    assert.deepEqual([...popup.querySelectorAll('li')].map((item) => item.textContent), [`sha256: ${'a'.repeat(64)}`, `sha512: ${'b'.repeat(128)}`]);
    assert.match(popup.textContent ?? '', /verifiedUsing/);
    assert.match(popup.textContent ?? '', /firmware/);
    assert.equal(inspected(), '');
    fire(document.body, 'keydown', 'Escape');
    assert.equal(root.querySelector('[data-role="cell-popup"]'), null);
    const notice = cell('firmware', 'notice').querySelector('button[data-role="cell-overflow"]');
    assert.ok(notice);
    fire(notice, 'click');
    assert.deepEqual([...find('[data-role="cell-popup"]').querySelectorAll('li')].map((item) => item.textContent), ['Copyright firmware', 'Copyright boot']);
    fire(find('button[data-role="cell-popup-close"]'), 'click');
    assert.equal(root.querySelector('[data-role="cell-popup"]'), null);
    assert.equal(cell('library', 'hashes').querySelectorAll('button').length, 0);
  });

  it('sorts each tab by a clicked heading and keeps the sort of another tab', () => {
    const { click, names, tab, find } = open();
    click('thead button[data-column="name"]');
    click('thead button[data-column="name"]');
    assert.deepEqual(names(), ['tool', 'library', 'firmware']);
    assert.equal(find('thead button[data-column="name"]').textContent, 'name ↓');
    click('thead button[data-column="files"]');
    assert.deepEqual(names(), ['tool', 'firmware', 'library']);
    tab('files');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    tab('packages');
    assert.equal(find('thead button[data-column="files"]').textContent, 'Files ↑');
  });

  it('puts a blank cell last in both directions of a sort', () => {
    const { click, names } = open();
    click('thead button[data-column="supplier"]');
    assert.equal(names()[0], 'firmware');
    click('thead button[data-column="supplier"]');
    assert.equal(names()[0], 'firmware');
  });

  it('narrows every tab by the search, by a derived cell too, and keeps the tab counts', () => {
    const { search, names, tab, counts, find } = open();
    search('mit');
    assert.deepEqual(names(), ['library']);
    assert.equal(find('[data-role="table-shown"]').textContent, 'Showing 1 of 3');
    assert.equal(counts()['packages'], '3');
    tab('files');
    assert.deepEqual(names(), []);
    search('');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
  });
});

describe('headings and the column picker', () => {
  const headings = (root: Element): string[] => [...root.querySelectorAll('thead button[data-column]')].map((item) => item.getAttribute('data-column') ?? '');
  const levelOf = (root: Element, column: string): string | null => root.querySelector(`thead button[data-column="${column}"]`)?.closest('th')?.getAttribute('data-level') ?? null;

  it('heads a column with its SPDX name in both languages and translates only a derived heading and the tooltip', () => {
    const { find, click } = open();
    const title = (column: string): HTMLElement => find(`thead button[data-column="${column}"]`);
    assert.equal(title('version').textContent, 'software_packageVersion');
    assert.equal(title('version').title, 'Version · Required');
    assert.equal(title('files').textContent, 'Files');
    assert.equal(title('files').title, 'Files');
    click('button[data-lang="ja"]');
    assert.equal(title('version').textContent, 'software_packageVersion');
    assert.equal(title('version').title, 'バージョン · 必須');
    assert.equal(title('files').textContent, 'ファイル数');
  });

  it('tints a heading by its level and leaves a derived one plain', () => {
    const { root, tab } = open();
    assert.equal(levelOf(root, 'name'), 'required');
    assert.equal(levelOf(root, 'homePage'), 'recommended');
    assert.equal(levelOf(root, 'type'), 'optional');
    assert.equal(levelOf(root, 'notice'), null);
    tab('files');
    assert.equal(levelOf(root, 'name'), 'required');
    assert.equal(levelOf(root, 'contentType'), 'optional');
    assert.equal(levelOf(root, 'package'), null);
  });

  it('offers the picker on every tab that is a grid, as the same icon button, and not on the Document tab', () => {
    const { root, tab, click } = open();
    const button = (): HTMLElement | null => root.querySelector<HTMLElement>('[data-role="columns-open"]');
    for (const [id, expected] of [['packages', true], ['files', true], ['licenses', true], ['relationships', true], ['document', false], ['other', true]] as const) {
      tab(id);
      assert.equal(button() !== null, expected, id);
      if (!expected) continue;
      assert.ok(button()?.querySelector('svg.icon path'), id);
      assert.equal(button()?.getAttribute('aria-label'), 'Show or hide columns', id);
      assert.equal(button()?.title, 'Show or hide columns', id);
      assert.equal(button()?.textContent, '', id);
    }
    click('button[data-lang="ja"]');
    assert.equal(button()?.getAttribute('aria-label'), '列の表示と非表示を選ぶ');
    assert.equal(button()?.title, '列の表示と非表示を選ぶ');
  });

  it('hides a column of the Licenses, the Relationships, and the Other tab, each with its own choice', () => {
    const { root, find, fire, click, tab } = open();
    const hide = (column: string): void => {
      click('[data-role="columns-open"]');
      const check = find<HTMLInputElement>(`[data-role="column-picker"] input[data-column="${column}"]`);
      assert.equal(root.querySelector('[data-role="column-picker"] input[data-column="name"], [data-role="column-picker"] input[data-column="from"]'), null);
      check.checked = false;
      fire(check, 'change');
      click('[data-role="columns-close"]');
    };
    tab('licenses');
    hide('usedBy');
    assert.deepEqual(headings(root), ['name', 'kind', 'text', 'id']);
    tab('relationships');
    assert.equal(root.querySelector('[data-role="columns-hidden"]'), null);
    hide('scope');
    hide('class');
    assert.deepEqual(headings(root), ['from', 'relationshipType', 'to', 'comment', 'id']);
    assert.equal(find('[data-role="columns-hidden"]').textContent, '2 hidden');
    tab('other');
    hide('profile');
    assert.deepEqual(headings(root), ['name', 'type', 'purpose', 'summary', 'id']);
    tab('licenses');
    assert.deepEqual(headings(root), ['name', 'kind', 'text', 'id']);
    assert.equal(find('[data-role="columns-hidden"]').textContent, '1 hidden');
    click('[data-role="columns-open"]');
    click('[data-role="columns-all"]');
    assert.deepEqual(headings(root), ['name', 'kind', 'text', 'usedBy', 'id']);
  });

  it('hides and shows a column, keeps the choice of each tab, and never offers the first column', () => {
    const { root, find, fire, click, tab, cell } = open();
    const toggle = (column: string): void => {
      const check = find<HTMLInputElement>(`[data-role="column-picker"] input[data-column="${column}"]`);
      check.checked = !check.checked;
      fire(check, 'change');
    };
    click('[data-role="columns-open"]');
    const offered = [...find('[data-role="column-picker"]').querySelectorAll('input[data-role="column-toggle"]')].map((check) => check.getAttribute('data-column'));
    assert.equal(offered.includes('name'), false);
    assert.equal(offered.length, headings(root).length - 1);
    assert.deepEqual([...find('[data-role="column-legend"]').children].map((entry) => entry.textContent), ['Required', 'Recommended', 'Optional']);
    toggle('id');
    toggle('cpe');
    assert.ok(root.querySelector('[data-role="column-picker"]'));
    assert.equal(headings(root).includes('id'), false);
    assert.equal(headings(root).includes('cpe'), false);
    assert.equal(root.querySelector('td[data-column="id"]'), null);
    assert.equal(cell('firmware', 'supplier').textContent, 'Ann');
    assert.equal(find('[data-role="columns-hidden"]').textContent, '2 hidden');
    toggle('id');
    assert.equal(headings(root).includes('id'), true);
    assert.equal(find('[data-role="columns-hidden"]').textContent, '1 hidden');
    tab('files');
    assert.equal(headings(root).includes('id'), true);
    assert.equal(root.querySelector('[data-role="columns-hidden"]'), null);
    tab('packages');
    assert.equal(headings(root).includes('cpe'), false);
    click('[data-role="columns-open"]');
    click('[data-role="columns-all"]');
    assert.equal(headings(root).includes('cpe'), true);
    assert.equal(root.querySelector('[data-role="columns-hidden"]'), null);
    click('[data-role="columns-close"]');
    assert.equal(root.querySelector('[data-role="column-picker"]'), null);
  });

  it('searches inside the shown tab only, beside the column filters, and leaves the search of the document alone', () => {
    const { root, find, fire, click, tab, names, counts, search, seen } = open();
    const field = (): HTMLInputElement => find<HTMLInputElement>('.table-status input[data-role="table-search"]');
    const within = (value: string): void => {
      field().value = value;
      fire(field(), 'input');
    };
    assert.equal(field().placeholder, 'Search in this table');
    assert.equal(field().getAttribute('aria-label'), 'Search in this table');
    assert.match(field().title, /^Search in this table: /);
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').placeholder, 'Search the whole document');
    assert.equal(find('[data-role="columns-open"]').nextElementSibling === field() || find('[data-role="columns-open"]').parentElement?.nextElementSibling === field(), true);

    const kept = field();
    within('URN:LIB');
    assert.deepEqual(names(), ['library']);
    assert.equal(find('[data-role="table-shown"]').textContent, 'Showing 1 of 3');
    assert.equal(field(), kept);
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '3', licenses: '1', relationships: '5', document: '1', other: '1' });
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').value, '');
    tab('files');
    assert.equal(field().value, '');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    within('boot');
    assert.deepEqual(names(), ['boot.bin']);
    tab('packages');
    assert.equal(field().value, 'URN:LIB');
    assert.deepEqual(names(), ['library']);
    click('button[data-role="page-graph"]');
    assert.equal(seen.at(-1)?.nodes.length, 9);
    click('button[data-role="page-table"]');

    within('aaaaaaaa');
    assert.deepEqual(names(), ['firmware']);
    within('urn:ann');
    assert.deepEqual(names(), []);
    within('');
    search('urn:ann');
    assert.deepEqual(names(), ['firmware']);
    search('');

    within('i');
    assert.deepEqual(names(), ['firmware', 'library']);
    click('button[data-role="column-filter"][data-filter-column="supplier"]');
    const blank = find<HTMLInputElement>('[data-role="filter-popup"] input[data-role="filter-value"][data-value=""]');
    blank.checked = false;
    fire(blank, 'change');
    fire(find('[data-role="filter-popup"]'), 'submit');
    assert.deepEqual(names(), ['firmware']);
    click('[data-role="filters-clear"]');
    assert.deepEqual(names(), ['firmware', 'library']);
    assert.equal(field().value, 'i');

    fire(field(), 'keydown', 'Escape');
    assert.equal(field().value, '');
    assert.deepEqual(names(), ['firmware', 'library', 'tool']);

    tab('document');
    assert.equal(field().hidden, true);
    tab('relationships');
    assert.equal(field().hidden, false);
    within('dependsOn');
    assert.equal(find('[data-role="table-shown"]').textContent, 'Showing 2 of 5');
    click('button[data-lang="ja"]');
    assert.equal(field().placeholder, 'この表内を検索');
    assert.equal(field().getAttribute('aria-label'), 'この表内を検索');
    assert.equal(find<HTMLInputElement>('input[data-role="search"]').placeholder, 'ドキュメント全体を検索');
    assert.equal(root.querySelectorAll('input[data-role="table-search"]').length, 1);
  });

  it('clears the filter of a column that is hidden', () => {
    const { root, find, fire, click, names } = open();
    click('button[data-role="column-filter"][data-filter-column="supplier"]');
    const blank = find<HTMLInputElement>('[data-role="filter-popup"] input[data-role="filter-value"][data-value=""]');
    blank.checked = false;
    fire(blank, 'change');
    fire(find('[data-role="filter-popup"]'), 'submit');
    assert.deepEqual(names(), ['firmware']);
    click('[data-role="columns-open"]');
    const check = find<HTMLInputElement>('[data-role="column-picker"] input[data-column="supplier"]');
    check.checked = false;
    fire(check, 'change');
    assert.deepEqual(names(), ['firmware', 'library', 'tool']);
    assert.equal(root.querySelector('[data-role="filters-clear"]'), null);
  });
});

describe('folding the toolbar of the header', () => {
  it('folds to a bar with the control that opens it, keeps the fold across pages and selections, and opens again', () => {
    const { root, find, click, row, fire } = open();
    const shell = find('.shell');
    const toggle = find('header button[data-role="header-collapse"]');
    assert.equal(find('header').lastElementChild, toggle);
    assert.equal(shell.getAttribute('data-header'), 'open');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(toggle.getAttribute('aria-controls'), find('header').id);
    assert.equal(toggle.getAttribute('aria-label'), 'Collapse the toolbar');
    assert.equal(toggle.title, 'Collapse the toolbar');
    assert.ok(toggle.querySelector('svg.icon path'));
    click('header button[data-role="header-collapse"]');
    assert.equal(shell.getAttribute('data-header'), 'folded');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(toggle.getAttribute('aria-label'), 'Expand the toolbar');
    assert.equal(toggle.title, 'Expand the toolbar');
    fire(row('library'), 'click');
    click('button[data-role="side-collapse"]');
    click('button[data-role="page-graph"]');
    assert.equal(shell.getAttribute('data-header'), 'folded');
    assert.equal(shell.getAttribute('data-page'), 'graph');
    click('button[data-role="page-table"]');
    assert.equal(shell.getAttribute('data-header'), 'folded');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    assert.equal(find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
    click('button[data-lang="ja"]');
    assert.equal(toggle.getAttribute('aria-label'), 'ツールバーを展開');
    click('button[data-lang="en"]');
    click('header button[data-role="header-collapse"]');
    assert.equal(shell.getAttribute('data-header'), 'open');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(root.querySelectorAll('button[data-role="header-collapse"]').length, 1);
  });

  it('closes the Menu panel when the toolbar folds', () => {
    const { find, click } = open();
    click('button[data-role="menu"]');
    assert.equal(find('[data-role="menu-panel"]').hidden, false);
    click('header button[data-role="header-collapse"]');
    assert.equal(find('[data-role="menu-panel"]').hidden, true);
    assert.equal(find('button[data-role="menu"]').getAttribute('aria-expanded'), 'false');
  });
});

describe('folding the details panel', () => {
  it('folds to a bar that names the selection, stays folded on a selection, and opens from the bar', () => {
    const { root, find, click, row, fire, inspected } = open();
    const shell = find('.shell');
    const toggle = find('button[data-role="side-collapse"]');
    const label = (): string | null => find('[data-role="side-label"]').textContent;
    assert.equal(find('#side').firstElementChild?.getAttribute('data-role'), 'side-bar');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(toggle.getAttribute('aria-label'), 'Collapse the details panel');
    assert.equal(label(), 'No object is selected');
    click('button[data-role="side-collapse"]');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(toggle.getAttribute('aria-label'), 'Expand the details panel');
    fire(row('library'), 'click');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    assert.equal(label(), 'library · software_Package');
    assert.equal(inspected(), 'library');
    click('button[data-lang="ja"]');
    assert.equal(toggle.getAttribute('aria-label'), '詳細パネルを展開');
    click('button[data-lang="en"]');
    click('button[data-role="side-collapse"]');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
    assert.equal(label(), 'library · software_Package');
    assert.ok(root.querySelector('#side #inspector'));
  });

  it('keeps the fold across the two pages and a selection in the graph', () => {
    const { find, click, row, fire } = open();
    const shell = find('.shell');
    click('button[data-role="mode-edit"]');
    click('button[data-role="side-collapse"]');
    click('button[data-role="page-graph"]');
    assert.equal(shell.getAttribute('data-side'), 'on');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    click('button[data-role="page-table"]');
    fire(row('tool'), 'click');
    assert.equal(shell.getAttribute('data-collapsed'), 'on');
    assert.equal(find('[data-role="side-label"]').textContent, 'tool · software_Package');
  });

  it('opens for a request that names the panel: a cell that the inspector edits, the Menu entry, and the Menu switch', () => {
    const { find, click, cell, fire } = open();
    const shell = find('.shell');
    const fold = (): void => {
      click('button[data-role="side-collapse"]');
      assert.equal(shell.getAttribute('data-collapsed'), 'on');
    };
    click('button[data-role="mode-edit"]');
    fold();
    fire(cell('firmware', 'hashes'), 'dblclick');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
    fold();
    click('[data-role="menu-validation"]');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
    fold();
    const side = find<HTMLInputElement>('input[data-role="side-toggle"]');
    side.checked = true;
    fire(side, 'change');
    assert.equal(shell.getAttribute('data-collapsed'), 'off');
  });
});

describe('row menu and package scope', () => {
  it('opens the row menu from the button, a right click, and the context menu key', () => {
    const { row, fire, find, root, document, tab } = open();
    const items = (): (string | undefined)[] => [...root.querySelectorAll<HTMLElement>('[data-role="row-menu"] button')].map((item) => item.dataset['role']);
    fire(find('tbody tr button[data-role="row-menu-open"]'), 'click');
    assert.deepEqual(items(), ['menu-package-graph', 'menu-scope', 'menu-details']);
    assert.equal(find('[data-role="row-menu"]').getAttribute('role'), 'menu');
    fire(document.body, 'keydown', 'Escape');
    assert.equal(root.querySelector('[data-role="row-menu"]'), null);
    fire(row('library'), 'contextmenu');
    assert.equal(items().length, 3);
    fire(find('button[data-role="menu-details"]'), 'click');
    assert.equal(root.querySelector('[data-role="row-menu"]'), null);
    assert.equal(root.querySelector<HTMLTextAreaElement>('#inspector textarea[data-key="name"]')?.value, 'library');
    fire(row('tool'), 'keydown', 'ContextMenu');
    assert.equal(items().length, 3);
    tab('files');
    assert.equal(root.querySelector('[data-role="row-menu"]'), null);
    fire(row('lib.c'), 'contextmenu');
    assert.deepEqual(items(), ['menu-details', 'menu-show-graph']);
  });

  it('scopes Files and Relationships to a package, marks its row, and clears with the chip or Undo', () => {
    const { row, fire, find, root, tab, names, counts, click, rows, table } = open();
    fire(row('library'), 'contextmenu');
    fire(find('button[data-role="menu-scope"]'), 'click');
    assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Package: library×');
    assert.equal(row('library').className, 'row-marked');
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '1', licenses: '1', relationships: '3', document: '1', other: '1' });
    tab('files');
    assert.deepEqual(names(), ['lib.c']);
    tab('relationships');
    assert.deepEqual(table('id').flat(), ['urn:r2', 'urn:r3', 'urn:r4']);
    click('.table-status button[data-role="scope-clear"]');
    assert.equal(root.querySelector('[data-role="scope-chip"]'), null);
    assert.equal(rows().length, 5);
    click('button[data-role="undo"]');
    assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Package: library×');
    assert.equal(rows().length, 3);
    click('button[data-role="undo"]');
    assert.equal(root.querySelector('[data-role="scope-chip"]'), null);
    assert.equal(find<HTMLButtonElement>('button[data-role="undo"]').disabled, true);
  });
});

describe('graph of a package', () => {
  it('opens the graph scoped to the package from its name and from the row menu', () => {
    const { cell, fire, find, page, drawn, seen, row, click, root, attached } = open();
    const link = cell('library', 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link);
    fire(link, 'click');
    assert.equal(page(), 'graph');
    assert.equal(attached(), 1);
    assert.deepEqual(drawn(), ['MIT', 'firmware', 'lib.c', 'library']);
    assert.deepEqual(seen.at(-1)?.nodes.filter((node) => node.data.order === 0).map((node) => node.data.label), ['library']);
    assert.equal(find('#graph-pane [data-role="scope-chip"]').textContent, 'Package: library×');
    assert.equal(root.querySelector<HTMLTextAreaElement>('#inspector textarea[data-key="name"]')?.value, 'library');
    click('#graph-pane button[data-role="scope-clear"]');
    assert.equal(drawn().length, 9);
    assert.equal(find('#graph-pane .scope-host').hidden, true);

    click('button[data-role="page-table"]');
    fire(row('firmware'), 'contextmenu');
    fire(find('button[data-role="menu-package-graph"]'), 'click');
    assert.equal(page(), 'graph');
    assert.deepEqual(drawn(), ['boot.bin', 'firmware', 'library', 'tool']);
    click('button[data-role="undo"]');
    assert.equal(drawn().length, 9);
  });

  it('draws a nested package with its own contents, its dependencies at any distance, and its neighbors, in both views', () => {
    const source = JSON.parse(NESTED) as { '@graph': Record<string, unknown>[] };
    source['@graph'].push(rel('urn:r12', 'urn:doc', 'describes', ['urn:lib']), { type: 'software_Package', spdxId: 'urn:deep', name: 'deep' }, rel('urn:r13', 'urn:model', 'dependsOn', ['urn:deep']));
    const { fire, find, drawn, seen, row, click } = open(JSON.stringify(source));
    const scoped = (name: string): void => {
      click('button[data-role="page-table"]');
      fire(row(name), 'contextmenu');
      fire(find('button[data-role="menu-package-graph"]'), 'click');
    };
    const ends = (): boolean => {
      const shown = new Set(seen.at(-1)?.nodes.map((node) => node.data.id));
      return (seen.at(-1)?.edges ?? []).every((edge) => shown.has(edge.data.source) && shown.has(edge.data.target));
    };
    scoped('library');
    assert.deepEqual(drawn(), ['MIT License', 'NOASSERTION', 'deep', 'doc', 'firmware', 'lib.c', 'library', 'model', 'snippet']);
    assert.deepEqual(seen.at(-1)?.nodes.filter((node) => node.data.order === 0).map((node) => node.data.label), ['library']);
    assert.equal(ends(), true);
    click('button[data-role="view-graph"]');
    assert.deepEqual(drawn(), ['MIT License', 'deep', 'doc', 'firmware', 'lib.c', 'library', 'model', 'snippet', 'urn:r1', 'urn:r10', 'urn:r11', 'urn:r12', 'urn:r13', 'urn:r2', 'urn:r3', 'urn:r4', 'urn:r5', 'urn:r6', 'urn:r9']);
    assert.equal(ends(), true);
    click('button[data-role="view-human"]');
    scoped('firmware');
    assert.deepEqual(drawn(), ['MIT License', 'NOASSERTION', 'boot.bin', 'data', 'deep', 'firmware', 'library', 'model', 'urn:cc0']);
  });

  it('shows the license relationships of a package in the inspector, each with its comment, and opens one', () => {
    const source = JSON.parse(SAMPLE) as { '@graph': Record<string, unknown>[] };
    source['@graph'].push(
      { ...rel('urn:r5', 'urn:lib', 'hasConcludedLicense', ['urn:mit']), comment: 'Read from the headers\nof every file' },
      { ...rel('urn:r6', 'urn:lib', 'hasDeclaredLicense', ['urn:mit']), comment: 'From the manifest' },
    );
    const { row, fire, root, find, tab, inspected } = open(JSON.stringify(source));
    assert.equal(root.querySelector('thead button[data-column="declaredComment"], thead button[data-column="concludedComment"]'), null);
    fire(row('firmware'), 'click');
    assert.equal(root.querySelector('#inspector [data-role="inspector-licenses"]'), null);
    fire(row('library'), 'click');
    const items = [...root.querySelectorAll<HTMLElement>('#inspector [data-role="inspector-licenses"] li')];
    assert.deepEqual(items.map((item) => [item.querySelector('button')?.textContent, item.querySelector('[data-role="license-comment"]')?.textContent ?? null]), [
      ['hasDeclaredLicense: MIT', null],
      ['hasConcludedLicense: MIT', 'Read from the headers\nof every file'],
      ['hasDeclaredLicense: MIT', 'From the manifest'],
    ]);
    const opened = items[1]?.querySelector('button');
    assert.ok(opened);
    fire(opened, 'click');
    assert.equal(find<HTMLTextAreaElement>('#inspector textarea[data-key="comment"]').value, 'Read from the headers\nof every file');
    assert.equal(find('#inspector [data-role="inspector-type"]').textContent, 'Relationship');
    tab('licenses');
    fire(row('MIT'), 'click');
    assert.equal(inspected(), 'MIT');
    assert.equal(root.querySelector('#inspector [data-role="inspector-licenses"]'), null);
  });

  it('names the SPDX 2.3 field under a property of the inspector, and nothing where SPDX 2.3 has none', () => {
    const { row, rows, fire, root, tab, click } = open();
    const former = (key: string): string | null => {
      const field = root.querySelector(`#inspector [data-key="${key}"]`);
      assert.ok(field, key);
      return field.closest('.property')?.querySelector('label [data-role="spdx2-field"]')?.textContent ?? null;
    };
    fire(row('firmware'), 'click');
    assert.equal(former('name'), 'SPDX 2.3: Package Name');
    assert.equal(former('suppliedBy'), 'SPDX 2.3: Package Supplier');
    assert.equal(former('software_copyrightText'), 'SPDX 2.3: Package Copyright Text');
    assert.equal(former('verifiedUsing'), 'SPDX 2.3: Package Checksum');
    assert.equal(former('type'), null);
    tab('files');
    fire(row('boot.bin'), 'click');
    assert.equal(former('name'), 'SPDX 2.3: File Name');
    assert.equal(former('software_copyrightText'), 'SPDX 2.3: File Copyright Text');
    tab('licenses');
    fire(row('MIT'), 'click');
    assert.equal(former('name'), null);
    assert.equal(former('simplelicensing_licenseExpression'), null);
    tab('document');
    click('button[data-role="document-details"]');
    assert.equal(former('name'), 'SPDX 2.3: Document Name');
    tab('relationships');
    const [relationship] = rows();
    assert.ok(relationship);
    fire(relationship, 'click');
    assert.equal(former('relationshipType'), 'SPDX 2.3: Relationship');
    click('button[data-lang="ja"]');
    tab('packages');
    fire(row('firmware'), 'click');
    assert.equal(former('name'), 'SPDX 2.3: Package Name');
    assert.match(root.querySelector('#inspector [data-role="spdx2-field"]')?.getAttribute('title') ?? '', /SPDX 2\.3 のフィールド: /);
  });

  it('opens the graph scoped to a file from its name on the Files tab', () => {
    const { cell, fire, find, page, drawn, seen, tab, click, counts, row, root } = open();
    tab('files');
    const link = cell('lib.c', 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link);
    fire(link, 'click');
    assert.equal(page(), 'graph');
    assert.deepEqual(drawn(), ['lib.c', 'library']);
    assert.deepEqual(seen.at(-1)?.nodes.filter((node) => node.data.order === 0).map((node) => node.data.label), ['lib.c']);
    assert.equal(find('#graph-pane [data-role="scope-chip"]').textContent, 'Scope: lib.c×');
    assert.equal(root.querySelector<HTMLTextAreaElement>('#inspector textarea[data-key="name"]')?.value, 'lib.c');
    click('button[data-role="page-table"]');
    assert.equal(root.querySelector('[data-role="scope-chip"]'), null);
    assert.equal(row('lib.c').classList.contains('row-marked'), false);
    assert.equal(row('lib.c').getAttribute('aria-selected'), 'true');
    click('button[data-role="undo"]');
    assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Scope: lib.c×');
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '3', licenses: '1', relationships: '5', document: '1', other: '1' });
    assert.equal(row('lib.c').classList.contains('row-marked'), true);
    assert.equal(row('boot.bin').classList.contains('row-marked'), false);
    click('button[data-role="undo"]');
    assert.equal(root.querySelector('[data-role="scope-chip"]'), null);
  });

  it('opens the graph scoped to a license from its name on the Licenses tab', () => {
    const { cell, fire, find, page, drawn, seen, tab, click } = open();
    tab('licenses');
    const link = cell('MIT', 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link);
    fire(link, 'click');
    assert.equal(page(), 'graph');
    assert.deepEqual(drawn(), ['MIT', 'library']);
    assert.deepEqual(seen.at(-1)?.nodes.filter((node) => node.data.order === 0).map((node) => node.data.label), ['MIT']);
    assert.equal(find('#graph-pane [data-role="scope-chip"]').textContent, 'Scope: MIT×');
    click('#graph-pane button[data-role="scope-clear"]');
    assert.equal(drawn().length, 9);
  });

  it('returns in one press from a link to the table and the tab of the link, with the graph of before behind it: its scope, its selection, and its camera', () => {
    const camera = { x: 0.25, y: 0.75, ratio: 2 };
    const placed: unknown[] = [];
    const { cell, fire, find, tab, click, row, root, inspected, page } = open(SAMPLE, {
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {}, view: () => ({ ...camera }), setView: (view) => placed.push(view) }),
    });
    const scoped = (): string | null => root.querySelector('#graph-pane [data-role="scope-chip"]')?.textContent ?? null;
    const back = (): HTMLElement | null => root.querySelector<HTMLElement>('#graph-pane button[data-role="graph-return"]');
    fire(row('firmware'), 'contextmenu');
    fire(find('button[data-role="menu-package-graph"]'), 'click');
    assert.equal(back()?.textContent, 'Back to the table');
    click('#graph-pane button[data-role="scope-clear"]');
    assert.equal(back(), null);
    click('button[data-role="page-table"]');
    fire(row('firmware'), 'contextmenu');
    fire(find('button[data-role="menu-scope"]'), 'click');
    fire(row('firmware'), 'click');
    click('button[data-role="page-graph"]');
    assert.equal(scoped(), 'Package: firmware×');
    assert.equal(back(), null);
    click('button[data-role="page-table"]');
    tab('licenses');
    const link = cell('MIT', 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link);
    fire(link, 'click');
    assert.equal(scoped(), 'Scope: MIT×');
    assert.equal(inspected(), 'MIT');
    assert.equal(back()?.textContent, 'Back to the table');
    assert.equal(back()?.title, 'Back to the table that this link was opened from');
    assert.ok(back()?.querySelector('svg.icon'));
    assert.equal(find('#graph-pane .scope-host').firstElementChild, back());
    click('button[data-lang="ja"]');
    assert.equal(back()?.textContent, '元の表に戻る');
    assert.equal(back()?.title, 'このリンクを開いた表へ戻ります');
    click('button[data-lang="en"]');
    assert.deepEqual(placed, []);
    click('#graph-pane button[data-role="graph-return"]');
    assert.equal(page(), 'table');
    assert.equal(find('button[data-tab="licenses"]').getAttribute('aria-selected'), 'true');
    assert.ok(row('MIT'));
    assert.equal(inspected(), 'firmware');
    assert.equal(back(), null);
    assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Package: firmware×');
    assert.deepEqual(placed, []);
    click('button[data-role="page-graph"]');
    assert.equal(scoped(), 'Package: firmware×');
    assert.deepEqual(placed, [camera]);
    assert.equal(back(), null);
    click('button[data-role="undo"]');
    assert.equal(scoped(), 'Scope: MIT×');
    assert.equal(back(), null);
  });

  it('keeps the camera of the graph behind the table when a second link is opened before that graph is shown', () => {
    const camera = { x: 0.25, y: 0.75, ratio: 2 };
    let current = camera;
    const placed: unknown[] = [];
    const { cell, fire, find, tab, click, row, page } = open(SAMPLE, {
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {}, view: () => ({ ...current }), setView: (view) => placed.push(view) }),
    });
    const jump = (name: string): void => {
      const link = cell(name, 'name').querySelector('button[data-role="package-graph"]');
      assert.ok(link);
      fire(link, 'click');
    };
    click('button[data-role="page-graph"]');
    click('button[data-role="page-table"]');
    tab('licenses');
    jump('MIT');
    current = { x: 0.5, y: 0.5, ratio: 4 };
    click('#graph-pane button[data-role="graph-return"]');
    assert.equal(page(), 'table');
    jump('MIT');
    assert.deepEqual(placed, []);
    click('#graph-pane button[data-role="graph-return"]');
    assert.equal(page(), 'table');
    assert.equal(find('button[data-tab="licenses"]').getAttribute('aria-selected'), 'true');
    assert.ok(row('MIT'));
    click('button[data-role="page-graph"]');
    assert.deepEqual(placed, [camera]);
  });

  it('answers a press on the text of a name link and not on its first or last pixels', () => {
    const { cell, find, tab, inspected } = open();
    const view = globalThis.document.defaultView;
    assert.ok(view);
    tab('files');
    const link = cell('lib.c', 'name').querySelector<HTMLElement>('button[data-role="package-graph"]');
    assert.ok(link);
    link.getBoundingClientRect = () => ({ left: 100, right: 160, top: 10, bottom: 30, width: 60, height: 20, x: 100, y: 10, toJSON: () => ({}) });
    const press = (clientX: number, detail = 1): void => {
      const event = new view.Event('click', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clientX', { value: clientX });
      Object.defineProperty(event, 'detail', { value: detail });
      link.dispatchEvent(event);
    };
    const page = (): string | null => find('.shell').getAttribute('data-page');
    for (const edge of [100, 101, 102, 158, 159, 160]) {
      press(edge);
      assert.equal(page(), 'table', String(edge));
    }
    assert.equal(inspected(), 'lib.c');
    press(130);
    assert.equal(page(), 'graph');
    find<HTMLElement>('button[data-role="page-table"]').dispatchEvent(new view.Event('click', { bubbles: true }));
    press(103);
    assert.equal(page(), 'graph');
    find<HTMLElement>('button[data-role="page-table"]').dispatchEvent(new view.Event('click', { bubbles: true }));
    press(157);
    assert.equal(page(), 'graph');
    find<HTMLElement>('button[data-role="page-table"]').dispatchEvent(new view.Event('click', { bubbles: true }));
    press(0, 0);
    assert.equal(page(), 'graph');
  });

  it('opens no editor on the name of a file, which is the link to its graph', () => {
    const { cell, fire, tab, click, root, page } = open();
    click('button[data-role="mode-edit"]');
    tab('files');
    fire(cell('lib.c', 'name'), 'dblclick');
    assert.equal(root.querySelector('td[data-column="name"] input, td[data-column="name"] textarea'), null);
    assert.equal(page(), 'table');
  });

  it('keeps the depth machinery inside the scope of a large package', () => {
    const { tab, cell, fire, seen, find, search, names } = open(fixture('agl-base-files.spdx.json'));
    tab('packages');
    search('base-files');
    assert.deepEqual(names(), ['base-files']);
    search('');
    const link = cell('base-files', 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link);
    fire(link, 'click');
    const scene = seen.at(-1);
    assert.equal(scene?.nodes.find((node) => node.data.label === 'base-files')?.data.depth, 0);
    assert.equal(scene?.nodes.filter((node) => node.data.type === 'software_File').every((node) => node.data.depth === 1), true);
    assert.equal(scene?.nodes.some((node) => node.data.type === 'SpdxDocument'), false);
    assert.match(find('[data-role="counts"]').textContent ?? '', /^Nodes 1[34] /);
  });

  it('shows the selection of the graph in the tab that holds it, and clears a scope that hides it', () => {
    const { cell, fire, click, find, tab, row, page, root, drawn, names } = open();
    tab('files');
    fire(row('stray.txt'), 'click');
    tab('packages');
    const link = cell('library', 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link);
    fire(link, 'click');
    assert.equal(find('button[data-tab="packages"]').getAttribute('aria-selected'), 'true');
    click('button[data-role="show-table"]');
    assert.equal(page(), 'table');
    assert.equal(row('library').getAttribute('aria-selected'), 'true');
    assert.equal(root.querySelector('[data-role="scope-chip"]'), null);
    fire(row('library'), 'contextmenu');
    fire(find('button[data-role="menu-scope"]'), 'click');
    assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Package: library×');

    tab('files');
    assert.deepEqual(names(), ['lib.c']);
    fire(row('lib.c'), 'contextmenu');
    fire(find('button[data-role="menu-show-graph"]'), 'click');
    assert.equal(page(), 'graph');
    assert.deepEqual(drawn(), ['MIT', 'firmware', 'lib.c', 'library']);
    click('button[data-role="page-table"]');
    tab('other');
    fire(row('Ann'), 'click');
    click('button[data-role="show-graph"]');
    assert.equal(page(), 'graph');
    assert.equal(root.querySelector('[data-role="scope-chip"]'), null);
    assert.equal(drawn().length, 9);
    click('button[data-role="show-table"]');
    assert.equal(find('button[data-tab="other"]').getAttribute('aria-selected'), 'true');
    assert.equal(row('Ann').getAttribute('aria-selected'), 'true');
  });
});

describe('the scope of a jump from the table', () => {
  const trailOf = (page: ReturnType<typeof open>): string[] => [...page.root.querySelectorAll('[data-role="trail-step"]')].map((step) => step.textContent ?? '');
  const chips = (root: HTMLElement): string[] => [...root.querySelectorAll('[data-role="scope-chip"]')].map((chip) => chip.textContent ?? '');
  const jump = (page: ReturnType<typeof open>, name: string): void => {
    const link = page.cell(name, 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link, name);
    page.fire(link, 'click');
    assert.equal(page.page(), 'graph');
  };

  it('leaves no scope chip on the table after the name of a license opened the graph, by the return button and by the page switch', () => {
    const page = open();
    const { root, tab, click, find, counts } = page;
    tab('licenses');
    jump(page, 'MIT');
    assert.equal(find('#graph-pane [data-role="scope-chip"]').textContent, 'Scope: MIT×');
    click('#graph-pane button[data-role="graph-return"]');
    assert.equal(page.page(), 'table');
    assert.deepEqual(chips(root), []);
    assert.equal(page.row('MIT').classList.contains('row-marked'), false);
    jump(page, 'MIT');
    click('button[data-role="page-table"]');
    assert.equal(page.page(), 'table');
    assert.deepEqual(chips(root), []);
    assert.equal(page.row('MIT').classList.contains('row-marked'), false);
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '3', licenses: '1', relationships: '5', document: '1', other: '1' });
    click('button[data-role="page-graph"]');
    assert.equal(root.querySelector('button[data-role="graph-return"]'), null);
    assert.equal(page.drawn().length, 9);
  });

  it('leaves no narrowed tab after the name of a package opened the graph, by the page switch and by a tab of the header', () => {
    const page = open();
    const { root, tab, click, names } = page;
    jump(page, 'library');
    click('button[data-role="page-table"]');
    assert.deepEqual(chips(root), []);
    tab('files');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    tab('packages');
    page.fire(page.row('library'), 'contextmenu');
    page.fire(page.find('button[data-role="menu-package-graph"]'), 'click');
    assert.equal(page.page(), 'graph');
    click('[data-role="menu-tab"][data-sheet="files"]');
    assert.equal(page.page(), 'table');
    assert.deepEqual(chips(root), []);
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    click('button[data-role="undo"]');
    assert.deepEqual(names(), ['lib.c']);
  });

  it('brings back the scope of before the jump on every way back to the table, and keeps the selection of the graph on the page switch', () => {
    const page = open();
    const { root, tab, click, names, find } = page;
    page.fire(page.row('firmware'), 'contextmenu');
    page.fire(find('button[data-role="menu-scope"]'), 'click');
    tab('licenses');
    jump(page, 'MIT');
    click('button[data-role="page-table"]');
    assert.deepEqual([...new Set(chips(root))], ['Package: firmware×']);
    assert.equal(page.row('MIT').getAttribute('aria-selected'), 'true');
    assert.equal(page.inspected(), 'MIT');
    tab('files');
    assert.deepEqual(names(), ['boot.bin']);
  });

  it('ends the scope of a jump when the selection of the graph is shown in the table', () => {
    const page = open();
    const { root, click, find } = page;
    jump(page, 'library');
    click('button[data-role="show-table"]');
    assert.equal(page.page(), 'table');
    assert.deepEqual(chips(root), []);
    assert.equal(find('button[data-tab="packages"]').getAttribute('aria-selected'), 'true');
    assert.equal(page.row('library').getAttribute('aria-selected'), 'true');
  });

  for (const [way, press] of [
    ['the name link', (page: ReturnType<typeof open>): void => jump(page, 'firmware')],
    ['Open graph of the row menu', (page: ReturnType<typeof open>): void => {
      page.fire(page.row('firmware'), 'contextmenu');
      page.fire(page.find('button[data-role="menu-package-graph"]'), 'click');
    }],
  ] as const) {
    it(`opens the graph of the package that is already the scope without the drill of before, by ${way}`, () => {
      const cameras = { whole: { x: 0.1, y: 0.2, ratio: 1 }, drilled: { x: 0.6, y: 0.7, ratio: 3 } };
      let current = cameras.whole;
      const placed: unknown[] = [];
      const page = open(SAMPLE, {
        attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {}, view: () => ({ ...current }), setView: (view) => placed.push(view) }),
      });
      const { root, click, find, fire, row, drawn } = page;
      fire(row('firmware'), 'contextmenu');
      fire(find('button[data-role="menu-scope"]'), 'click');
      click('button[data-role="page-graph"]');
      const scoped = drawn();
      click('button[data-role="page-table"]');
      fire(row('library'), 'click');
      click('#inspector button[data-role="drill-down"]');
      assert.deepEqual(trailOf(page), ['library']);
      current = cameras.drilled;
      click('button[data-role="page-table"]');

      press(page);
      assert.equal(page.page(), 'graph');
      assert.deepEqual(trailOf(page), []);
      assert.deepEqual(drawn(), scoped);
      assert.equal(page.inspected(), 'firmware');
      assert.equal(find('#graph-pane [data-role="scope-chip"]').textContent, 'Package: firmware×');

      click('#graph-pane button[data-role="graph-return"]');
      assert.equal(page.page(), 'table');
      assert.equal(find('button[data-tab="packages"]').getAttribute('aria-selected'), 'true');
      assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Package: firmware×');
      assert.equal(root.querySelector('button[data-role="graph-return"]'), null);
      click('button[data-role="page-graph"]');
      assert.deepEqual(trailOf(page), ['library']);
      assert.deepEqual(placed, [cameras.drilled]);
      click('button[data-role="graph-back"]');
      assert.deepEqual(trailOf(page), []);
      assert.deepEqual(placed, [cameras.drilled, cameras.whole]);
    });
  }

  it('undoes in one step the jump to the package that is already the scope, back to the drill of before', () => {
    const page = open();
    const { click, find, fire, row } = page;
    fire(row('firmware'), 'contextmenu');
    fire(find('button[data-role="menu-scope"]'), 'click');
    fire(row('library'), 'click');
    click('#inspector button[data-role="drill-down"]');
    click('button[data-role="page-table"]');
    jump(page, 'firmware');
    assert.deepEqual(trailOf(page), []);
    click('button[data-role="undo"]');
    assert.deepEqual(trailOf(page), ['library']);
    assert.equal(find('#graph-pane [data-role="scope-chip"]').textContent, 'Package: firmware×');
  });

  it('gives the camera under a drill back after a jump to another package and the return', () => {
    const cameras = { whole: { x: 0.1, y: 0.2, ratio: 1 }, drilled: { x: 0.6, y: 0.7, ratio: 3 } };
    let current = cameras.whole;
    const placed: unknown[] = [];
    const page = open(SAMPLE, {
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {}, view: () => ({ ...current }), setView: (view) => placed.push(view) }),
    });
    const { click, fire, row } = page;
    click('button[data-role="page-graph"]');
    click('button[data-role="page-table"]');
    fire(row('library'), 'click');
    click('#inspector button[data-role="drill-down"]');
    current = cameras.drilled;
    click('button[data-role="page-table"]');
    jump(page, 'firmware');
    assert.deepEqual(trailOf(page), []);
    click('#graph-pane button[data-role="graph-return"]');
    click('button[data-role="page-graph"]');
    assert.deepEqual(trailOf(page), ['library']);
    click('button[data-role="graph-back"]');
    assert.deepEqual(placed, [cameras.drilled, cameras.whole]);
  });
});

describe('column filters', () => {
  const FILTERED = JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [
      { type: 'Organization', spdxId: 'urn:acme', name: 'Acme' },
      { type: 'software_Package', spdxId: 'urn:p1', name: 'installer', software_primaryPurpose: 'install', suppliedBy: 'urn:acme', software_packageVersion: '10.0' },
      { type: 'software_Package', spdxId: 'urn:p2', name: 'libfoo', software_primaryPurpose: 'library', suppliedBy: 'urn:acme', software_packageVersion: '2.0' },
      { type: 'software_Package', spdxId: 'urn:p3', name: 'libbar', software_primaryPurpose: 'library' },
      { type: 'software_File', spdxId: 'urn:f1', name: 'a.tar', software_primaryPurpose: 'archive' },
      { type: 'software_File', spdxId: 'urn:f2', name: 'b.c', software_primaryPurpose: 'source' },
    ],
  });

  function openFiltered(source: string = FILTERED) {
    const page = open(source);
    const { root, find, fire } = page;
    const funnel = (column: string): HTMLElement => find(`thead button[data-role="column-filter"][data-filter-column="${column}"]`);
    const popup = (): HTMLElement | null => root.querySelector<HTMLElement>('[data-role="filter-popup"]');
    const values = (): string[] => [...root.querySelectorAll<HTMLElement>('[data-role="filter-values"] li')].filter((item) => !item.hidden).map((item) => item.textContent ?? '');
    const check = (value: string, on: boolean): void => {
      const box = find<HTMLInputElement>(`input[data-role="filter-value"][data-value="${value}"]`);
      box.checked = on;
      fire(box, 'change');
    };
    const apply = (): void => fire(find('[data-role="filter-popup"]'), 'submit');
    const shown = (): string => find('[data-role="table-shown"]').textContent ?? '';
    return { ...page, funnel, popup, values, check, apply, shown };
  }

  it('opens from the funnel button and from a right click on the heading, and Escape closes it', () => {
    const { funnel, popup, values, fire, find, document } = openFiltered();
    assert.equal(funnel('purpose').getAttribute('aria-label'), 'Filter: software_primaryPurpose');
    assert.equal(funnel('purpose').getAttribute('aria-pressed'), 'false');
    fire(funnel('purpose'), 'click');
    assert.equal(popup()?.getAttribute('role'), 'dialog');
    assert.equal(popup()?.getAttribute('aria-label'), 'Filter: software_primaryPurpose');
    assert.deepEqual(values(), ['install1', 'library2']);
    fire(document.body, 'keydown', 'Escape');
    assert.equal(popup(), null);
    const heading = find('thead button[data-column="supplier"]').parentElement;
    assert.ok(heading);
    fire(heading, 'contextmenu');
    assert.equal(popup(), null);
    fire(find('[data-role="column-menu"] button[data-role="column-menu-filter"]'), 'click');
    assert.deepEqual(values(), ['Acme2', '(blank)1']);
  });

  it('lists the values of a column in numeric order', () => {
    const { funnel, values, fire } = openFiltered();
    fire(funnel('version'), 'click');
    assert.deepEqual(values(), ['2.01', '10.01', '(blank)1']);
  });

  it('opens the filter from the funnel while no column menu is open', () => {
    const { funnel, root, fire } = openFiltered();
    fire(funnel('purpose'), 'click');
    assert.equal(root.querySelector('[data-role="column-menu"]'), null);
  });

  it('keeps the rows of the checked values, marks the heading, and counts what is shown', () => {
    const { funnel, check, apply, names, shown, popup, fire, find, root } = openFiltered();
    fire(funnel('purpose'), 'click');
    check('install', false);
    assert.equal(find<HTMLInputElement>('input[data-role="filter-all"]').checked, false);
    apply();
    assert.equal(popup(), null);
    assert.deepEqual(names(), ['libfoo', 'libbar']);
    assert.equal(shown(), 'Showing 2 of 3');
    assert.equal(funnel('purpose').getAttribute('aria-pressed'), 'true');
    assert.equal(funnel('name').getAttribute('aria-pressed'), 'false');
    fire(funnel('purpose'), 'click');
    assert.equal(find<HTMLInputElement>('input[data-role="filter-value"][data-value="install"]').checked, false);
    assert.equal(find<HTMLInputElement>('input[data-role="filter-value"][data-value="library"]').checked, true);
    fire(find('button[data-role="filter-clear"]'), 'click');
    assert.deepEqual(names(), ['installer', 'libfoo', 'libbar']);
    assert.equal(root.querySelector('button[data-role="filters-clear"]'), null);
  });

  it('combines the filters of two columns and clears them all with one control', () => {
    const { funnel, check, apply, names, shown, values, fire, find, root } = openFiltered();
    fire(funnel('purpose'), 'click');
    check('install', false);
    apply();
    fire(funnel('supplier'), 'click');
    assert.deepEqual(values(), ['Acme1', '(blank)1']);
    check('', false);
    apply();
    assert.deepEqual(names(), ['libfoo']);
    assert.equal(shown(), 'Showing 1 of 3');
    fire(find('button[data-role="filters-clear"]'), 'click');
    assert.deepEqual(names(), ['installer', 'libfoo', 'libbar']);
    assert.equal(root.querySelector('button[data-role="filters-clear"]'), null);
    assert.equal(funnel('purpose').getAttribute('aria-pressed'), 'false');
  });

  it('filters by contained text, offers only text for a long column, and unchecks all at once', () => {
    const { funnel, apply, names, values, fire, find, root, document } = openFiltered();
    fire(funnel('id'), 'click');
    assert.equal(root.querySelector('[data-role="filter-values"]'), null);
    const contains = find<HTMLInputElement>('input[data-role="filter-contains"]');
    contains.value = ' URN:P2 ';
    apply();
    assert.deepEqual(names(), ['libfoo']);
    fire(funnel('id'), 'click');
    assert.equal(find<HTMLInputElement>('input[data-role="filter-contains"]').value, 'URN:P2');
    fire(document.body, 'keydown', 'Escape');
    fire(find('button[data-role="filters-clear"]'), 'click');
    fire(funnel('name'), 'click');
    const text = find<HTMLInputElement>('input[data-role="filter-contains"]');
    text.value = 'lib';
    fire(text, 'input');
    assert.deepEqual(values(), ['libbar1', 'libfoo1']);
    const all = find<HTMLInputElement>('input[data-role="filter-all"]');
    all.checked = false;
    fire(all, 'change');
    assert.equal(find<HTMLInputElement>('input[data-role="filter-value"][data-value="libfoo"]').checked, false);
    apply();
    assert.deepEqual(names(), []);
  });

  it('offers only text for a column of lists and for the comment of a relationship', () => {
    const { funnel, fire, root, tab, document } = openFiltered(NESTED);
    for (const column of ['hashes', 'notice']) {
      fire(funnel(column), 'click');
      assert.equal(root.querySelector('[data-role="filter-values"]'), null, column);
      fire(document.body, 'keydown', 'Escape');
    }
    tab('relationships');
    fire(funnel('comment'), 'click');
    assert.equal(root.querySelector('[data-role="filter-values"]'), null);
  });

  it('lists at most 300 values of a column, says how many more there are, and narrows the list by text', () => {
    const many = JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': Array.from({ length: 305 }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `pkg-${String(at).padStart(3, '0')}` })),
    });
    const { funnel, values, fire, find, root } = openFiltered(many);
    fire(funnel('name'), 'click');
    assert.equal(values().length, 300);
    assert.equal(root.querySelectorAll('[data-role="filter-values"] li').length, 300);
    assert.match(find('[data-role="filter-more"]').textContent ?? '', /5/);
    const text = find<HTMLInputElement>('input[data-role="filter-contains"]');
    text.value = 'pkg-12';
    fire(text, 'input');
    const narrowed = values();
    assert.equal(narrowed.length, 10);
    assert.equal(narrowed.every((value) => value.startsWith('pkg-12')), true);
  });

  it('lists every value of a column that has 300 or fewer, with no note about more', () => {
    const few = JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': Array.from({ length: 300 }, (_, at) => ({ type: 'software_Package', spdxId: `urn:p${at}`, name: `pkg-${String(at).padStart(3, '0')}` })),
    });
    const { funnel, values, fire, root } = openFiltered(few);
    fire(funnel('name'), 'click');
    assert.equal(values().length, 300);
    assert.equal(root.querySelector('[data-role="filter-more"]'), null);
  });

  it('keeps the filters of each tab apart', () => {
    const { funnel, check, apply, names, tab, fire, cell } = openFiltered();
    fire(funnel('purpose'), 'click');
    check('install', false);
    apply();
    tab('files');
    assert.deepEqual(names(), ['a.tar', 'b.c']);
    assert.deepEqual([cell('a.tar', 'purpose').textContent, cell('b.c', 'purpose').textContent], ['archive', 'source']);
    fire(funnel('purpose'), 'click');
    check('source', false);
    apply();
    assert.deepEqual(names(), ['a.tar']);
    tab('packages');
    assert.deepEqual(names(), ['libfoo', 'libbar']);
  });
});

describe('editing a cell in place', () => {
  const EDITABLE = JSON.stringify({
    '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
    '@graph': [
      { type: 'Person', spdxId: 'urn:ann', name: 'Ann' },
      { type: 'Person', spdxId: 'urn:bob', name: 'Bob' },
      { type: 'software_Package', spdxId: 'urn:fw', name: 'firmware', software_packageVersion: '1.0', suppliedBy: 'urn:ann', originatedBy: ['urn:ann'], software_primaryPurpose: 'firmware', verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }] },
      { type: 'software_File', spdxId: 'urn:file', name: 'boot.bin', software_copyrightText: 'one\ntwo' },
      rel('urn:r1', 'urn:fw', 'contains', ['urn:file']),
    ],
  });
  const edit = () => open(EDITABLE, { mode: 'edit' });
  type Page = ReturnType<typeof open>;
  const stored = (page: Page, at: number, key: string): unknown => graphOf(page.mounted.getDocument())[at]?.[key];
  const editorIn = (holder: HTMLElement): HTMLInputElement | null => holder.querySelector<HTMLInputElement>('input[data-role="cell-editor"]');
  const begin = (page: Page, name: string, column: string): HTMLInputElement => {
    page.fire(page.cell(name, column), 'click');
    page.fire(page.cell(name, column), 'click');
    page.fire(page.cell(name, column), 'dblclick');
    const input = editorIn(page.cell(name, column));
    assert.ok(input, `${name}.${column} has no editor`);
    return input;
  };
  const undoDisabled = (page: Page): boolean => page.find<HTMLButtonElement>('button[data-role="undo"]').disabled;

  it('opens an editor with the stored value on a double click and commits on Enter as one history step', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'version');
    assert.equal(input.value, '1.0');
    assert.equal(input.getAttribute('aria-label'), 'Edit: software_packageVersion');
    input.value = '2.0';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'software_packageVersion'), '2.0');
    assert.equal(page.cell('firmware', 'version').textContent, '2.0');
    assert.equal(page.inspected(), 'firmware');
    assert.equal(page.find<HTMLTextAreaElement>('#inspector textarea[data-key="software_packageVersion"]').value, '2.0');
    page.click('button[data-role="undo"]');
    assert.equal(stored(page, 2, 'software_packageVersion'), '1.0');
    assert.equal(undoDisabled(page), true);
  });

  it('commits when the editor loses the focus, and refreshes the validation', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'purpose');
    input.value = 'not-a-purpose';
    page.fire(input, 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'not-a-purpose');
    assert.ok([...page.root.querySelectorAll('#validation [data-role="issue"]')].some((issue) => issue.textContent?.includes('software_primaryPurpose')));
  });

  it('cancels on Escape, and commits nothing for an unchanged value', () => {
    const page = edit();
    const cancelled = begin(page, 'firmware', 'version');
    cancelled.value = '9.9';
    page.fire(cancelled, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'version')) === cancelled, true);
    assert.equal(page.root.querySelector<HTMLElement>('.table-floating [data-role="combobox-list"]')?.hidden, true);
    page.fire(cancelled, 'keydown', 'Escape');
    assert.equal(editorIn(page.cell('firmware', 'version')) === null, true);
    assert.equal(page.cell('firmware', 'version').textContent, '1.0');
    const same = begin(page, 'firmware', 'version');
    page.fire(same, 'keydown', 'Enter');
    assert.equal(page.cell('firmware', 'version').textContent, '1.0');
    assert.equal(stored(page, 2, 'software_packageVersion'), '1.0');
    assert.equal(undoDisabled(page), true);
  });

  it('offers the values that the document stores under a text property, in the cell and in the inspector', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'version');
    const options = (scope: string): (string | undefined)[][] => [...page.root.querySelectorAll<HTMLElement>(`${scope} [data-role="combobox-option"]`)].map((item) => [item.textContent ?? '', item.dataset['count']]);
    assert.equal(input.getAttribute('role'), 'combobox');
    assert.deepEqual(options('.table-floating'), [['1.0', '1']]);
    page.fire(input, 'keydown', 'Escape');
    page.fire(input, 'keydown', 'Escape');
    const area = page.find<HTMLTextAreaElement>('#inspector textarea[data-key="suppliedBy"]');
    page.fire(area, 'focus');
    assert.deepEqual(options('#inspector'), [['urn:ann', '1']]);
  });

  it('adds a property that the element lacks', () => {
    const page = edit();
    const home = begin(page, 'firmware', 'homePage');
    home.value = 'https://fw.example';
    page.fire(home, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'software_homePage'), 'https://fw.example');
    page.tab('files');
    const input = begin(page, 'boot.bin', 'contentType');
    assert.equal(input.value, '');
    input.value = 'application/octet-stream';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 3, 'contentType'), 'application/octet-stream');
  });

  it('edits a single reference as its identifier', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'supplier');
    assert.equal(input.value, 'urn:ann');
    input.value = 'urn:bob';
    page.fire(input, 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'suppliedBy'), 'urn:bob');
    assert.equal(page.cell('firmware', 'supplier').textContent, 'Bob');
  });

  it('keeps an identifier that would be empty or that another object carries', () => {
    const page = edit();
    for (const refused of ['', 'urn:ann']) {
      const input = begin(page, 'firmware', 'id');
      input.value = refused;
      page.fire(input, 'keydown', 'Enter');
      assert.equal(stored(page, 2, 'spdxId'), 'urn:fw');
      assert.equal(page.cell('firmware', 'id').textContent, 'urn:fw');
    }
    assert.equal(undoDisabled(page), true);
  });

  it('selects the row and leaves a list, an overflow cell, and a text of several lines to the inspector', () => {
    const page = edit();
    page.fire(page.cell('firmware', 'originator'), 'dblclick');
    assert.equal(editorIn(page.cell('firmware', 'originator')), null);
    assert.equal(page.row('firmware').getAttribute('aria-selected'), 'true');
    assert.ok(page.root.querySelector('#inspector textarea[data-key="originatedBy"]'));
    page.tab('files');
    page.fire(page.cell('boot.bin', 'copyright'), 'dblclick');
    assert.equal(editorIn(page.cell('boot.bin', 'copyright')), null);
    assert.equal(page.inspected(), 'boot.bin');
  });

  it('takes the double click that the popup of an overflow cell received', () => {
    const page = edit();
    page.click('td[data-column="hashes"] button[data-role="cell-overflow"]');
    page.fire(page.find('[data-role="cell-popup"]'), 'dblclick');
    assert.equal(page.root.querySelectorAll('[data-role="cell-popup"]').length, 0);
    assert.equal(page.row('firmware').getAttribute('aria-selected'), 'true');
    assert.ok(page.root.querySelector('#inspector textarea[data-key="verifiedUsing"]'));
  });

  it('selects the row again when a chip of the cell took the clicks', () => {
    const page = edit();
    page.click('td[data-column="supplier"] button[data-role="chip"]');
    assert.equal(page.inspected(), 'Ann');
    page.fire(page.cell('firmware', 'supplier'), 'dblclick');
    assert.ok(editorIn(page.cell('firmware', 'supplier')));
    assert.equal(page.inspected(), 'firmware');
  });

  it('opens no editor for a derived cell, for the package name, and for the row menu', () => {
    const page = edit();
    for (const column of ['files', 'dependencies', 'declared', 'notice', 'name']) {
      page.fire(page.cell('firmware', column), 'dblclick');
      assert.equal(editorIn(page.cell('firmware', column)), null, column);
    }
    const menu = page.row('firmware').querySelector<HTMLElement>('td.menu-cell');
    assert.ok(menu);
    page.fire(menu, 'dblclick');
    assert.equal(page.root.querySelector('input[data-role="cell-editor"]'), null);
    assert.equal(page.page(), 'table');
  });

  it('only selects the row on a single click', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    assert.equal(page.row('firmware').getAttribute('aria-selected'), 'true');
    assert.equal(page.root.querySelector('input[data-role="cell-editor"]'), null);
  });

  it('offers the vocabulary of an enum property in the cell and writes the chosen value', () => {
    const page = edit();
    const input = begin(page, 'firmware', 'purpose');
    assert.equal(input.getAttribute('role'), 'combobox');
    page.fire(input, 'focus');
    const options = (): string[] => [...page.root.querySelectorAll('.table-floating [data-role="combobox-option"]')].map((item) => item.textContent ?? '');
    assert.ok(options().length > 20);
    assert.ok(options().includes('install'));
    input.value = 'ins';
    page.fire(input, 'input');
    assert.deepEqual(options(), ['install']);
    page.click('.table-floating [data-role="combobox-option"]');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'install');
    assert.equal(page.cell('firmware', 'purpose').textContent, 'install');
    assert.equal(page.root.querySelector('[data-role="combobox-list"]'), null);
    page.click('button[data-role="undo"]');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'firmware');
    assert.equal(undoDisabled(page), true);
  });

  it('offers the same vocabulary in the inspector, takes text outside it, and restores the value on Escape', () => {
    const page = edit();
    page.fire(page.row('firmware'), 'click');
    const field = (): HTMLInputElement => page.find<HTMLInputElement>('#inspector input[data-key="software_primaryPurpose"]');
    assert.equal(field().getAttribute('role'), 'combobox');
    assert.equal(field().value, 'firmware');
    page.fire(field(), 'focus');
    assert.ok([...page.root.querySelectorAll('#inspector [data-role="combobox-option"]')].some((item) => item.textContent === 'install'));
    field().value = 'ins';
    page.fire(field(), 'input');
    page.fire(field(), 'keydown', 'ArrowDown');
    page.fire(field(), 'keydown', 'Enter');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'install');
    assert.equal(field().value, 'install');
    field().value = 'homemade';
    page.fire(field(), 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'homemade');
    assert.ok([...page.root.querySelectorAll('#validation [data-role="issue"]')].some((issue) => issue.textContent?.includes('software_primaryPurpose')));
    field().value = 'abandoned';
    page.fire(field(), 'keydown', 'Escape');
    page.fire(field(), 'keydown', 'Escape');
    assert.equal(field().value, 'homemade');
    page.fire(field(), 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'homemade');
  });

  it('keeps the vocabulary closed and the value unchanged in View', () => {
    const page = open(EDITABLE);
    page.fire(page.row('firmware'), 'click');
    const field = page.find<HTMLInputElement>('#inspector input[data-key="software_primaryPurpose"]');
    assert.equal(field.hasAttribute('readonly'), true);
    page.fire(field, 'focus');
    assert.equal(page.root.querySelector('[data-role="combobox-list"]'), null);
    field.value = 'install';
    page.fire(field, 'blur');
    assert.equal(stored(page, 2, 'software_primaryPurpose'), 'firmware');
  });

  it('opens no editor in View and shows the notice', () => {
    const page = open(EDITABLE);
    page.fire(page.cell('firmware', 'version'), 'dblclick');
    assert.equal(editorIn(page.cell('firmware', 'version')), null);
    assert.equal(page.find('[data-role="view-notice"]').hidden, false);
    assert.equal(stored(page, 2, 'software_packageVersion'), '1.0');
  });
});

describe('hiding a column from its heading', () => {
  const menuOf = (page: ReturnType<typeof open>, column: string): void => page.fire(page.find(`thead button[data-column="${column}"]`).parentElement as Element, 'contextmenu');
  const heads = (page: ReturnType<typeof open>): string[] => [...page.root.querySelectorAll('thead button[data-column]')].map((button) => button.getAttribute('data-column') ?? '');
  const strips = (page: ReturnType<typeof open>): HTMLButtonElement[] => [...page.root.querySelectorAll<HTMLButtonElement>('thead button[data-role="column-strip"]')];

  it('opens a menu with the filter and the hide item, and prevents the browser menu on the heading only', () => {
    const page = open();
    const heading = page.find('thead button[data-column="supplier"]').parentElement as Element;
    const event = new (page.document.defaultView as Window & typeof globalThis).Event('contextmenu', { bubbles: true, cancelable: true });
    heading.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.deepEqual([...page.root.querySelectorAll('[data-role="column-menu"] button')].map((button) => button.getAttribute('data-role')), ['column-menu-filter', 'column-menu-hide', 'column-menu-select']);
    const elsewhere = new (page.document.defaultView as Window & typeof globalThis).Event('contextmenu', { bubbles: true, cancelable: true });
    page.find('.table-status').dispatchEvent(elsewhere);
    assert.equal(elsewhere.defaultPrevented, false);
  });

  it('closes the menu on Select column and leaves the column in place', () => {
    const page = open();
    const before = heads(page);
    menuOf(page, 'supplier');
    assert.equal(page.find('button[data-role="column-menu-select"]').textContent, 'Select column');
    page.click('button[data-role="column-menu-select"]');
    assert.equal(page.root.querySelector('[data-role="column-menu"]'), null);
    assert.deepEqual(heads(page), before);
  });

  it('leaves a strip button in place of the hidden column, and a click on the strip brings the column back', () => {
    const page = open();
    const before = heads(page);
    assert.ok(before.includes('supplier'));
    menuOf(page, 'supplier');
    page.click('button[data-role="column-menu-hide"]');
    assert.equal(page.root.querySelector('[data-role="column-menu"]'), null);
    assert.equal(heads(page).includes('supplier'), false);
    const [strip] = strips(page);
    assert.equal(strips(page).length, 1);
    assert.equal(strip?.getAttribute('aria-label'), 'Show column: suppliedBy');
    assert.equal(page.root.querySelectorAll('tbody tr').length, 3);
    page.fire(strip as Element, 'click');
    assert.deepEqual(heads(page), before);
    assert.equal(strips(page).length, 0);
  });

  it('does nothing on a right click of a strip', () => {
    const page = open();
    menuOf(page, 'supplier');
    page.click('button[data-role="column-menu-hide"]');
    const view = page.document.defaultView as Window & typeof globalThis;
    const event = new view.Event('contextmenu', { bubbles: true, cancelable: true });
    strips(page)[0]?.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
    assert.equal(page.root.querySelector('[data-role="column-menu"]'), null);
  });

  it('cannot hide the first column: the item is disabled with a reason and the column stays', () => {
    const page = open();
    menuOf(page, 'name');
    const hide = page.find<HTMLButtonElement>('button[data-role="column-menu-hide"]');
    assert.equal(hide.disabled, true);
    assert.equal(hide.getAttribute('aria-disabled'), 'true');
    assert.equal(hide.title, 'The first column always stays visible');
    page.fire(hide, 'click');
    assert.equal(heads(page)[0], 'name');
    assert.equal(strips(page).length, 0);
  });

  it('keeps the hidden columns of one tab out of the others and out of the saved document', () => {
    const page = open();
    const before = JSON.stringify(graphOf(page.mounted.getDocument()));
    menuOf(page, 'supplier');
    page.click('button[data-role="column-menu-hide"]');
    assert.equal(JSON.stringify(graphOf(page.mounted.getDocument())), before);
    page.tab('files');
    assert.equal(strips(page).length, 0);
    page.tab('packages');
    assert.equal(strips(page).length, 1);
  });

  it('expands every strip when the column picker says Show all', () => {
    const page = open();
    menuOf(page, 'supplier');
    page.click('button[data-role="column-menu-hide"]');
    menuOf(page, 'cpe');
    page.click('button[data-role="column-menu-hide"]');
    assert.equal(strips(page).length, 2);
    page.click('[data-role="columns-open"]');
    page.click('button[data-role="columns-all"]');
    assert.equal(strips(page).length, 0);
    assert.ok(heads(page).includes('supplier') && heads(page).includes('cpe'));
  });

  it('an unchecked column in the picker leaves the table without a strip', () => {
    const page = open();
    page.click('[data-role="columns-open"]');
    const box = page.find<HTMLInputElement>('input[data-role="column-toggle"][data-column="supplier"]');
    box.checked = false;
    page.fire(box, 'change');
    assert.equal(heads(page).includes('supplier'), false);
    assert.equal(strips(page).length, 0);
  });
});
