import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { relationshipTypeValues } from '../src/model/validate.ts';
import { mount } from '../src/app/mount.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { fixture, repoPath, noticesJson } from './fixture.ts';
import { domEvent, freshPage, NEUTRAL, page } from './support/graph-page.ts';

describe('mount', () => {
  it('draws a package document without its relationships as nodes, narrows the graph and the rows to a match in any case, and keeps extension keys after a rename', () => {
    const { document, root } = freshPage();
    const source = parseDocument(fixture('agl-base-files.spdx.json'));
    const seen: GraphElements[] = [];
    const mounted = mount({
      root,
      document: source,
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: (_container, elements) => {
        seen.push(elements);
        return {
          update(next: GraphElements) {
            seen.push(next);
          },
          show() {},
          setBoxSelect() {},
          destroy() {},
        };
      },
    });

    assert.match(root.textContent ?? '', /base-files/);
    const hierarchy = root.querySelector('option[data-label="layoutHierarchy"]') as HTMLOptionElement;
    const radial = root.querySelector('option[data-label="layoutRadial"]') as HTMLOptionElement;
    assert.equal(root.querySelector('option[data-label="layoutOrganic"]'), null);
    assert.equal(hierarchy.value, 'dagre');
    assert.equal(hierarchy.selected, true);
    assert.equal(hierarchy.textContent, 'Hierarchy');
    assert.equal(radial.value, 'concentric');
    assert.equal(radial.textContent, 'Radial');
    const initial = seen.at(-1);
    const idOf = (label: string): string | undefined => initial?.nodes.find((node) => node.data.label === label)?.data.id;
    assert.equal(initial?.nodes.length, 18);
    assert.equal(initial?.nodes.filter((node) => /Relationship$/.test(node.data.type ?? '')).length, 0);
    assert.deepEqual(initial?.edges.map((edge) => edge.data.label).sort(), [...Array(12).fill('contains'), 'creationInfo', 'rootElement']);
    const spdxDocument = initial?.nodes.find((node) => node.data.type === 'SpdxDocument')?.data;
    assert.deepEqual([spdxDocument?.order, spdxDocument?.color], [0, '#5c3d8f']);
    const info = initial?.edges.find((edge) => edge.data.label === 'creationInfo')?.data;
    assert.deepEqual([info?.source, info?.target, info?.kind], [spdxDocument?.id, idOf('_:CreationInfo1'), 'provenance']);
    assert.equal(initial?.nodes.find((node) => node.data.label === '_:CreationInfo1')?.data.color, '#4d5560');
    (root.querySelector('button[data-role="view-graph"]') as HTMLButtonElement).dispatchEvent(domEvent(document, 'click'));
    assert.ok(seen.at(-1)?.edges.some((edge) => edge.data.label === 'creationInfo' && edge.data.source === idOf('base-files')));
    (root.querySelector('button[data-role="view-human"]') as HTMLButtonElement).dispatchEvent(domEvent(document, 'click'));

    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'FSTAB';
    search.dispatchEvent(domEvent(document, 'input'));
    openTab(root, document, 'files');
    const rows = [...root.querySelectorAll('tbody tr')];
    assert.equal(rows.length, 1);
    assert.match(rows[0]?.textContent ?? '', /etc\/fstab/);
    const focused = seen.at(-1);
    assert.deepEqual(focused?.nodes.map((node) => node.data.label), ['base-files', 'etc/fstab']);
    assert.deepEqual(focused?.edges.map((edge) => `${edge.data.label} ${edge.data.source}>${edge.data.target}`), [`contains ${idOf('base-files')}>${idOf('etc/fstab')}`]);

    rows[0]?.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    editMode(root, document);
    const name = root.querySelector('textarea[data-key="name"]') as HTMLInputElement;
    name.value = 'etc/fstab-renamed';
    name.dispatchEvent(domEvent(document, 'change'));
    const updated = graphOf(mounted.getDocument()).find((obj) => obj['name'] === 'etc/fstab-renamed');
    assert.ok(updated);
    assert.ok(Array.isArray(updated['extension']));
    assert.equal(root.querySelector('button[data-key="spdxId"]'), null);
  });

  it('selects the object named by a validation path', () => {
    const { document, root } = freshPage();
    const source = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [{ type: 'software_Package', name: 'broken' }],
    }));
    mount({
      root,
      document: source,
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => true,
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    });
    const issue = root.querySelector('button[data-role="issue"]') as HTMLButtonElement;
    assert.ok(issue);
    issue.dispatchEvent(domEvent(document, 'click'));
    const name = root.querySelector('textarea[data-key="name"]') as HTMLInputElement;
    assert.equal(name.value, 'broken');
  });

  it('lists what the model requires beyond the schema apart from the schema issues', () => {
    const { document, root } = freshPage();
    const source = parseDocument(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'CreationInfo', '@id': '_:info', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:v:ann'] },
        { type: 'Person', spdxId: 'urn:v:ann', name: 'Ann', creationInfo: '_:info' },
        { type: 'software_Package', spdxId: 'urn:v:pkg', summary: 'nameless', creationInfo: '_:info' },
      ],
    }));
    const mounted = mount({
      root,
      document: source,
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => true,
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    });
    assert.equal(root.querySelectorAll('[data-role="schema-issues"] button').length, 0);
    const issues = [...root.querySelectorAll('[data-role="model-issues"] button[data-role="model-issue"]')] as HTMLButtonElement[];
    assert.deepEqual(issues.map((issue) => issue.textContent), ['software_Package urn:v:pkg: name is missing (the model requires at least 1)']);
    issues[0]?.dispatchEvent(domEvent(document, 'click'));
    const summary = root.querySelector('textarea[data-key="summary"]') as HTMLInputElement;
    assert.equal(summary.value, 'nameless');
    assert.ok(graphOf(mounted.getDocument()).some((obj) => obj['spdxId'] === 'urn:v:pkg'));
  });

  it('judges each object by the bounds of its most specific class and its ancestors, and skips an unknown class', () => {
    const { root } = freshPage();
    mount({
      root,
      document: parseDocument(JSON.stringify({
        '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
        '@graph': [
          { type: 'CreationInfo', '@id': '_:info', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:v:ann'] },
          { type: 'Person', spdxId: 'urn:v:ann', name: 'Ann', creationInfo: '_:info' },
          { type: ['software_Package', 'ai_AIPackage'], spdxId: 'urn:v:both', creationInfo: '_:info' },
          { type: 'vendor_Widget', spdxId: 'urn:v:w' },
          {
            type: 'dataset_DatasetPackage', spdxId: 'urn:v:data', creationInfo: '_:info', name: '', dataset_datasetType: ['other'], builtTime: '2026-01-01T00:00:00Z',
            releaseTime: null, software_downloadLocation: 'urn:v:where', software_primaryPurpose: 'data', originatedBy: ['urn:v:ann', 'urn:v:ann2'],
          },
          { type: 'security_EpssVulnAssessmentRelationship', spdxId: 'urn:v:epss', from: 'urn:v:cve', to: ['urn:v:both'], relationshipType: 'hasAssessmentFor', security_probability: 0.5, creationInfo: '_:info' },
          {
            type: 'SpdxDocument', spdxId: 'urn:v:doc', creationInfo: '_:info',
            rootElement: [{ type: 'software_Sbom', spdxId: 'urn:v:sbom', creationInfo: '_:info', rootElement: [{ type: 'software_Package', spdxId: 'urn:v:inline', creationInfo: '_:info' }] }],
          },
        ],
      })),
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => true,
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    });
    const issues = [...root.querySelectorAll('[data-role="model-issues"] button[data-role="model-issue"]')].map((issue) => issue.textContent);
    assert.deepEqual(issues, [
      'ai_AIPackage urn:v:both: releaseTime is missing (the model requires at least 1)',
      'ai_AIPackage urn:v:both: suppliedBy is missing (the model requires at least 1)',
      'ai_AIPackage urn:v:both: software_downloadLocation is missing (the model requires at least 1)',
      'ai_AIPackage urn:v:both: software_packageVersion is missing (the model requires at least 1)',
      'ai_AIPackage urn:v:both: software_primaryPurpose is missing (the model requires at least 1)',
      'ai_AIPackage urn:v:both: name is missing (the model requires at least 1)',
      'dataset_DatasetPackage urn:v:data: originatedBy has 2 values (the model allows at most 1)',
      'dataset_DatasetPackage urn:v:data: releaseTime is missing (the model requires at least 1)',
      'security_EpssVulnAssessmentRelationship urn:v:epss: security_publishedTime is missing (the model requires at least 1)',
      'software_Package urn:v:inline: name is missing (the model requires at least 1)',
    ]);
  });

  it('does not inject markup from a property value', () => {
    const { document, root } = freshPage();
    mount({
      root,
      document: parseDocument(JSON.stringify({
        '@context': 'c',
        '@graph': [{
          type: 'software_Package',
          spdxId: 'urn:x',
          name: '<img src="https://evil.example/x">',
        }],
      })),
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    });
    assert.equal(root.querySelectorAll('img').length, 0);
    assert.match(root.textContent ?? '', /evil\.example/);
  });

  it('shows markup as text in the cells of a table page, in the cell popup and in the document panel', () => {
    const evil = '<img src="https://evil.example/x">';
    const { document, root } = freshPage();
    mount({
      root,
      document: parseDocument(JSON.stringify({
        '@context': 'c',
        '@graph': [
          { type: 'SpdxDocument', spdxId: 'urn:doc', name: evil, rootElement: ['urn:x'], namespaceMap: [{ type: 'NamespaceMap', prefix: evil, namespace: evil }] },
          { type: 'Person', spdxId: 'urn:p', name: evil },
          { type: 'security_Vulnerability', spdxId: 'urn:v', name: evil },
          { type: 'Relationship', spdxId: 'urn:rv', from: 'urn:x', relationshipType: 'hasAssociatedVulnerability', to: ['urn:v'] },
          {
            type: 'software_Package',
            spdxId: 'urn:x',
            name: evil,
            suppliedBy: 'urn:p',
            originatedBy: [evil],
            software_copyrightText: evil,
            verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: evil }, { type: 'Hash', algorithm: 'sha512', hashValue: evil }],
          },
        ],
      })),
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'table',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    });
    const cells = ['name', 'supplier', 'originator', 'copyright', 'hashes', 'vulnerabilities'].map((column) => root.querySelector(`tbody td[data-column="${column}"]`));
    root.querySelector('tbody td[data-column="hashes"] button[data-role="cell-overflow"]')?.dispatchEvent(domEvent(document, 'click'));
    cells.push(root.querySelector('[data-role="cell-popup"]'));
    openTab(root, document, 'document');
    for (const cell of [...cells, root.querySelector('[data-role="document-panel"]')]) {
      assert.ok(cell);
      assert.ok(cell.textContent?.includes('<img src='), cell.outerHTML);
      assert.equal(cell.querySelectorAll('img').length, 0, cell.outerHTML);
    }
    assert.equal(root.querySelectorAll('img').length, 0);
  });

  it('switches the interface language without changing the SPDX document', () => {
    const { document, root } = freshPage();
    const source = parseDocument(fixture('agl-base-files.spdx.json'));
    let asked = '';
    const mounted = mount({
      root,
      document: source,
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: (message) => {
        asked = message;
        return false;
      },
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    });
    const before = JSON.stringify(mounted.getDocument());
    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    const hierarchy = root.querySelector('option[data-label="layoutHierarchy"]') as HTMLOptionElement;
    const radial = root.querySelector('option[data-label="layoutRadial"]') as HTMLOptionElement;
    assert.equal(search.placeholder, 'Search the whole document');
    assert.equal(hierarchy.textContent, 'Hierarchy');
    assert.equal(radial.textContent, 'Radial');
    assert.equal(root.querySelector('[data-role="boxed-label"]'), null);
    assert.equal(root.querySelector('[data-role="box-select-label"]')?.textContent, 'Box select');
    assert.equal(root.querySelector('button[data-role="view-human"]')?.textContent, 'Human');
    assert.equal(root.querySelector('button[data-role="view-graph"]')?.textContent, 'Graph');
    assert.equal(root.querySelector('[data-role="legend-summary"]')?.textContent, 'Relationships');
    assert.equal(root.querySelector('button[data-role="save-json"]')?.getAttribute('title'), 'Save JSON-LD');
    assert.equal(document.documentElement.lang, 'en');

    const japanese = root.querySelector('button[data-lang="ja"]') as HTMLButtonElement;
    japanese.dispatchEvent(domEvent(document, 'click'));
    assert.equal(search.placeholder, 'ドキュメント全体を検索');
    assert.equal(hierarchy.textContent, '階層');
    assert.equal(radial.textContent, '放射');
    assert.equal(root.querySelector('[data-role="box-select-label"]')?.textContent, '範囲選択');
    assert.equal(root.querySelector('button[data-role="view-human"]')?.textContent, '見やすく');
    assert.equal(root.querySelector('button[data-role="view-graph"]')?.textContent, '厳密');
    assert.equal(root.querySelector('[data-role="legend-summary"]')?.textContent, '関係');
    assert.equal(root.querySelector('button[data-role="save-json"]')?.getAttribute('title'), 'JSON-LD を保存');
    assert.equal(root.querySelector('button[data-role="save-json"]')?.getAttribute('aria-label'), 'JSON-LD を保存');
    assert.equal(root.textContent?.includes('Zoom in'), false);
    assert.equal(document.documentElement.lang, 'ja');
    assert.equal(JSON.stringify(mounted.getDocument()), before);

    search.value = 'fstab';
    search.dispatchEvent(domEvent(document, 'input'));
    openTab(root, document, 'files');
    const row = root.querySelector('tbody tr');
    row?.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    editMode(root, document);
    const remove = root.querySelector('button[data-role="delete-object"]') as HTMLButtonElement;
    remove.dispatchEvent(domEvent(document, 'click'));
    assert.equal(asked, 'etc/fstab を削除します。あわせて Relationship 0 件を削除し、1 件を変更します。');
    assert.equal(JSON.stringify(mounted.getDocument()), before);

    const create = root.querySelector('button[data-role="create-element"]') as HTMLButtonElement;
    create.dispatchEvent(domEvent(document, 'click'));
    assert.match(root.textContent ?? '', /type が空です/);

    const english = root.querySelector('button[data-lang="en"]') as HTMLButtonElement;
    english.dispatchEvent(domEvent(document, 'click'));
    assert.equal(search.placeholder, 'Search the whole document');
    assert.match(root.textContent ?? '', /type is empty/);
    assert.equal(search.value, 'fstab');
    assert.equal(JSON.stringify(mounted.getDocument()), before);
  });

  it('starts in view mode and keeps an edit when the mode changes back', () => {
    const { document, root } = freshPage();
    const mounted = mount({
      root,
      document: parseDocument(JSON.stringify({
        '@context': 'c',
        '@graph': [{ type: 'software_Package', name: 'fstab', spdxId: 'urn:fstab' }],
      })),
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    });
    const shell = root.querySelector('.shell');
    assert.equal(shell?.getAttribute('data-mode'), 'view');
    assert.equal(root.querySelector('button[data-role="mode-view"]')?.getAttribute('aria-pressed'), 'true');
    const before = JSON.stringify(mounted.getDocument());
    const row = root.querySelector('tbody tr');
    row?.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    const blocked = root.querySelector('textarea[data-key="name"]') as HTMLInputElement;
    blocked.value = 'fstab-renamed';
    blocked.dispatchEvent(domEvent(document, 'change'));
    assert.equal(JSON.stringify(mounted.getDocument()), before);
    const notice = root.querySelector('[data-role="view-notice"]') as HTMLElement;
    assert.equal(notice.hidden, false);
    assert.match(notice.textContent ?? '', /You're in View mode/);
    assert.match(notice.textContent ?? '', /Switch to Edit/);
    const open = root.querySelector('button[data-role="open-element"]') as HTMLButtonElement;
    open.dispatchEvent(domEvent(document, 'click'));
    assert.equal(root.querySelector('dialog[open]'), null);
    const noticeEdit = root.querySelector('button[data-role="notice-edit"]') as HTMLButtonElement;
    noticeEdit.dispatchEvent(domEvent(document, 'click'));
    assert.equal(shell?.getAttribute('data-mode'), 'edit');
    const name = root.querySelector('textarea[data-key="name"]') as HTMLInputElement;
    name.value = 'fstab-renamed';
    name.dispatchEvent(domEvent(document, 'change'));
    assert.equal(graphOf(mounted.getDocument()).some((obj) => obj['name'] === 'fstab-renamed'), true);
    const view = root.querySelector('button[data-role="mode-view"]') as HTMLButtonElement;
    view.dispatchEvent(domEvent(document, 'click'));
    assert.equal(shell?.getAttribute('data-mode'), 'view');
    assert.equal(graphOf(mounted.getDocument()).some((obj) => obj['name'] === 'fstab-renamed'), true);
    const unsaved = root.querySelector('[data-role="unsaved"]') as HTMLElement;
    assert.equal(unsaved.hidden, false);
  });

  it('refuses an identifier that another object carries', () => {
    const { document, root } = freshPage();
    const mounted = mount({
      root,
      document: parseDocument(JSON.stringify({
        '@context': 'c',
        '@graph': [
          { type: 'software_Package', name: 'alpha', spdxId: 'urn:alpha' },
          { type: 'software_Package', name: 'beta', spdxId: 'urn:beta' },
        ],
      })),
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    });
    editMode(root, document);
    const beta = [...root.querySelectorAll('tbody tr')].find((row) => row.textContent?.includes('beta'));
    beta?.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    const before = JSON.stringify(mounted.getDocument());
    const field = root.querySelector('textarea[data-key="spdxId"]') as HTMLTextAreaElement;
    field.value = 'urn:alpha';
    field.dispatchEvent(domEvent(document, 'change'));
    assert.equal(JSON.stringify(mounted.getDocument()), before);
    assert.equal(field.value, 'urn:beta');
    assert.match(field.parentElement?.textContent ?? '', /another object already carries it/);

    field.value = 'urn:beta';
    field.dispatchEvent(domEvent(document, 'change'));
    assert.equal(JSON.stringify(mounted.getDocument()), before);
    field.value = 'urn:gamma';
    field.dispatchEvent(domEvent(document, 'change'));
    assert.deepEqual(graphOf(mounted.getDocument()).map((obj) => obj['spdxId']), ['urn:alpha', 'urn:gamma']);
  });

  it('draws an edge from each end of an array from, and keeps the shapes of from and to after an edit of the relationship', () => {
    const { document, root } = freshPage();
    const seen: GraphElements[] = [];
    let select: (index: number | null, origin: 'node' | 'edge' | 'canvas') => void = () => {};
    const mounted = mount({
      root,
      document: parseDocument(JSON.stringify({
        '@context': 'c',
        '@graph': [
          { type: 'software_Package', name: 'alpha', spdxId: 'urn:a' },
          { type: 'software_Package', name: 'beta', spdxId: 'urn:b' },
          { type: 'software_Package', name: 'gamma', spdxId: 'urn:c' },
          { type: 'Relationship', spdxId: 'urn:r', from: ['urn:a', 'urn:b'], to: 'urn:c', relationshipType: 'other', comment: 'before' },
        ],
      })),
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: (_container, elements, _layout, onSelect) => {
        seen.push(elements);
        select = onSelect;
        return { update: (next: GraphElements) => void seen.push(next), show() {}, setBoxSelect() {}, destroy() {} };
      },
    });
    const edges = (): string[] => (seen.at(-1)?.edges ?? []).filter((edge) => edge.data.label === 'other').map((edge) => `${edge.data.source}>${edge.data.target}`).sort();
    assert.deepEqual(edges(), ['n0>n2', 'n1>n2']);
    editMode(root, document);
    select(3, 'edge');
    const comment = root.querySelector('textarea[data-key="comment"]') as HTMLTextAreaElement;
    comment.value = 'after';
    comment.dispatchEvent(domEvent(document, 'change'));
    const relationship = graphOf(mounted.getDocument())[3];
    assert.equal(relationship?.['comment'], 'after');
    assert.deepEqual(relationship?.['from'], ['urn:a', 'urn:b']);
    assert.equal(relationship?.['to'], 'urn:c');
    assert.deepEqual(edges(), ['n0>n2', 'n1>n2']);
  });
});

function snapshot(elements: GraphElements, layout: string): { layout: string; nodes: number; externals: number } {
  return {
    layout,
    nodes: elements.nodes.length,
    externals: elements.nodes.filter((node) => node.data.index < 0).length,
  };
}

describe('graph controls', () => {
  it('opens a property card, drills into the element, and restores the main graph', () => {
    const { document, root } = freshPage();
    const seen: { layout: string; nodes: number; externals: number }[] = [];
    mount({
      root,
      document: parseDocument(fixture('agl-base-files.spdx.json')),
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: (_container, elements, layout) => {
        seen.push(snapshot(elements, layout));
        return {
          update(next, nextLayout) {
            seen.push(snapshot(next, nextLayout));
          },
          show() {},
          setBoxSelect() {},
          destroy() {},
        };
      },
    });

    const stage = root.querySelector('.graph-stage');
    assert.ok(stage);
    assert.equal(stage.contains(root.querySelector('.popup-host')), true);
    assert.equal(stage.contains(root.querySelector('[data-role="legend"]')), true);
    assert.equal(stage.contains(root.querySelector('#graph')), true);
    assert.equal(root.querySelector('input[data-role="boxed"]'), null);
    assert.equal(stage.contains(root.querySelector('[data-role="palette"]')), false);
    assert.equal(seen.at(-1)?.layout, 'dagre');
    const contains = root.querySelector('[data-role="legend"] [data-type="contains"]') as HTMLElement;
    assert.equal(contains.dataset['color'], '#2a9d8f');
    assert.equal(root.querySelector('[data-role="legend"] [data-type="dependsOn"]'), null);
    const back = root.querySelector('button[data-role="graph-back"]') as HTMLButtonElement;
    assert.equal(back.hidden, true);

    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'fstab';
    search.dispatchEvent(domEvent(document, 'input'));
    openTab(root, document, 'files');
    const row = root.querySelector('tbody tr');
    row?.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    const popup = root.querySelector('[data-role="graph-popup"]');
    assert.ok(popup);
    assert.match(popup.querySelector('[data-role="popup-title"]')?.textContent ?? '', /fstab/);
    assert.match(popup.querySelector('[data-role="popup-type"]')?.textContent ?? '', /software_File/);
    const coreKeys = [...popup.querySelectorAll('[data-role="popup-core"] dt')].map((node) => node.textContent);
    assert.equal(coreKeys[0], 'spdxId');
    assert.equal(popup.querySelector('[data-role="popup-core"] dd')?.textContent?.includes('name'), false);
    const identity = popup.querySelector('[data-role="popup-core"] dd') as HTMLElement;
    assert.equal(identity.title, identity.textContent);
    assert.ok(popup.querySelector('button[data-role="popup-edit"]'));
    assert.ok(root.querySelector('#inspector textarea[data-key="name"]'));

    const close = popup.querySelector('button[data-role="popup-close"]') as HTMLButtonElement;
    close.dispatchEvent(domEvent(document, 'click'));
    assert.equal(root.querySelector('[data-role="graph-popup"]'), null);
    assert.ok(root.querySelector('#inspector textarea[data-key="name"]'));

    const inspectorDrill = root.querySelector('#inspector button[data-role="drill-down"]') as HTMLButtonElement;
    inspectorDrill.dispatchEvent(domEvent(document, 'click'));
    assert.equal(root.querySelector('[data-role="graph-popup"]') !== null, true);
    assert.equal(seen.at(-1)?.layout, 'detail');
    assert.equal(back.hidden, false);
    assert.equal(back.textContent, '← Back');
    const trail = (): string[] => [...root.querySelectorAll('[data-role="trail"] button')].map((step) => step.textContent ?? '');
    assert.deepEqual(trail(), ['Graph', 'etc/fstab']);

    document.dispatchEvent(keyEvent(document, 'Escape'));
    assert.equal(root.querySelector('[data-role="graph-popup"]'), null);
    assert.equal(seen.at(-1)?.layout, 'detail');

    const popupDrill = root.querySelector('#inspector button[data-role="drill-down"]') as HTMLButtonElement;
    popupDrill.dispatchEvent(domEvent(document, 'click'));
    const japanese = root.querySelector('button[data-lang="ja"]') as HTMLButtonElement;
    japanese.dispatchEvent(domEvent(document, 'click'));
    assert.equal(back.textContent, '← 戻る');
    assert.deepEqual(trail(), ['グラフ', 'etc/fstab']);

    back.dispatchEvent(domEvent(document, 'click'));
    assert.equal(back.hidden, true);
    assert.equal(root.querySelector('[data-role="trail"]'), null);
    assert.equal(seen.at(-1)?.layout, 'dagre');
    assert.equal(root.querySelector('#inspector textarea[data-key="name"]') !== null, true);
    assert.equal(root.querySelector('[data-role="legend-summary"]')?.textContent, '関係');

    const radial = root.querySelector('option[data-label="layoutRadial"]') as HTMLOptionElement;
    const layout = radial.closest('select') as HTMLSelectElement;
    assert.ok(layout);
    radial.selected = true;
    layout.dispatchEvent(domEvent(document, 'change'));
    assert.equal(seen.at(-1)?.layout, 'concentric');

    const hierarchyOption = root.querySelector('option[data-label="layoutHierarchy"]') as HTMLOptionElement;
    hierarchyOption.selected = true;
    layout.dispatchEvent(domEvent(document, 'change'));
    assert.equal(seen.at(-1)?.layout, 'dagre');

    radial.selected = true;
    layout.dispatchEvent(domEvent(document, 'change'));
    assert.equal(seen.at(-1)?.layout, 'concentric');

    search.value = '';
    search.dispatchEvent(domEvent(document, 'input'));
    const humanNodes = seen.at(-1)?.nodes ?? 0;
    assert.equal(seen.at(-1)?.externals, 0);
    const graphView = root.querySelector('button[data-role="view-graph"]') as HTMLButtonElement;
    graphView.dispatchEvent(domEvent(document, 'click'));
    assert.equal(graphView.getAttribute('aria-pressed'), 'true');
    assert.equal(seen.at(-1)?.layout, 'concentric');
    assert.equal((seen.at(-1)?.nodes ?? 0) > humanNodes, true);
    assert.equal((seen.at(-1)?.externals ?? 0) > 0, true);
    assert.match((root.querySelector('#inspector textarea[data-key="name"]') as HTMLTextAreaElement).value, /fstab/);

    const humanView = root.querySelector('button[data-role="view-human"]') as HTMLButtonElement;
    humanView.dispatchEvent(domEvent(document, 'click'));
    hierarchyOption.selected = true;
    layout.dispatchEvent(domEvent(document, 'change'));
    assert.equal(humanView.getAttribute('aria-pressed'), 'true');
    assert.equal(seen.at(-1)?.layout, 'dagre');
  });

  it('creates one relationship for each selected row and reports the skip', () => {
    const { document, root } = freshPage();
    const mounted = mount({
      root,
      document: parseDocument(JSON.stringify({
        '@context': 'c',
        '@graph': [
          { type: 'software_Package', name: 'alpha', spdxId: 'alpha' },
          { type: 'software_Package', name: 'beta', spdxId: 'beta' },
          { type: 'software_File', name: 'gamma', spdxId: 'gamma' },
        ],
      })),
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
    });
    const bulk = root.querySelector('button[data-role="bulk"]') as HTMLButtonElement;
    const bulkTypes = [...root.querySelectorAll('select[data-role="bulk-type"] option')].map((option) => option.textContent);
    assert.deepEqual(bulkTypes, relationshipTypeValues());
    for (const t of ['contains', 'dependsOn', 'hasDeclaredLicense']) assert.ok(bulkTypes.includes(t), t);
    assert.equal(bulk.disabled, true);
    const alpha = [...root.querySelectorAll('tbody tr')].find((row) => row.textContent?.includes('alpha'));
    alpha?.dispatchEvent(domEvent(document, 'click', { bubbles: true }));
    assert.equal(bulk.disabled, false);
    const dialog = root.querySelector('dialog[data-role="bulk-dialog"]') as HTMLDialogElement;
    dialog.showModal = () => {
      dialog.setAttribute('open', '');
    };
    dialog.close = () => {
      dialog.removeAttribute('open');
    };
    editMode(root, document);
    bulk.dispatchEvent(domEvent(document, 'click'));
    const target = root.querySelector('select[data-role="bulk-target"]') as HTMLSelectElement;
    const targetSearch = root.querySelector('input[data-role="bulk-target-search"]') as HTMLInputElement;
    targetSearch.value = 'software_File';
    targetSearch.dispatchEvent(domEvent(document, 'input'));
    assert.equal([...target.options].some((option) => option.title === 'gamma'), true);
    assert.equal([...target.options].some((option) => option.title === 'beta'), false);
    targetSearch.value = '';
    targetSearch.dispatchEvent(domEvent(document, 'input'));
    const beta = [...target.options].find((option) => option.title === 'beta');
    assert.ok(beta);
    beta.selected = true;
    const apply = root.querySelector('button[data-role="bulk-apply"]') as HTMLButtonElement;
    apply.dispatchEvent(domEvent(document, 'click'));
    const created = graphOf(mounted.getDocument()).at(-1);
    assert.equal(created?.['type'], 'Relationship');
    assert.equal(created?.['relationshipType'], 'dependsOn');
    assert.equal(created?.['from'], 'alpha');
    assert.deepEqual(created?.['to'], ['beta']);
    assert.match(root.querySelector('[data-role="bulk-status"]')?.textContent ?? '', /Created 1\. Skipped 0\./);
    assert.match(root.textContent ?? '', /dependsOn/);
    assert.equal(root.querySelector('[data-role="legend"] [data-type="dependsOn"]') !== null, true);

    bulk.dispatchEvent(domEvent(document, 'click'));
    const betaAgain = [...target.options].find((option) => option.title === 'beta');
    assert.ok(betaAgain);
    betaAgain.selected = true;
    apply.dispatchEvent(domEvent(document, 'click'));
    assert.equal(graphOf(mounted.getDocument()).length, 4);
    assert.match(root.querySelector('[data-role="bulk-status"]')?.textContent ?? '', /Created 0\. Skipped 1\./);
  });

  it('closes a pure-view card that the human overview cannot draw as a node', () => {
    const { document, root } = freshPage();
    const doc = parseDocument(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', name: 'alpha', spdxId: 'alpha' },
        { type: 'software_Package', name: 'beta', spdxId: 'beta' },
        { type: 'Relationship', name: 'link', spdxId: 'link', relationshipType: 'dependsOn', from: 'alpha', to: ['beta'] },
        { type: 'Relationship', spdxId: 'ext', relationshipType: 'hasDeclaredLicense', from: 'alpha', to: ['http://external.example/mit'] },
      ],
    }));
    const layouts: string[] = [];
    let selectNode: ((index: number | null, origin: 'node' | 'edge' | 'canvas', externalId?: string) => void) | undefined;
    mount({
      root,
      document: doc,
      parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
      page: 'graph',
      searchDelay: 0,
      confirm: () => false,
      attachGraph: (_container, _elements, layout, onSelect) => {
        selectNode = onSelect;
        layouts.push(layout);
        return {
          update(_next, nextLayout) {
            layouts.push(nextLayout);
          },
          show() {},
          setBoxSelect() {},
          destroy() {},
        };
      },
    });
    const graph = graphOf(doc);
    const link = graph.findIndex((obj) => obj['name'] === 'link');
    const alpha = graph.findIndex((obj) => obj['name'] === 'alpha');
    const graphView = root.querySelector('button[data-role="view-graph"]') as HTMLButtonElement;
    const humanView = root.querySelector('button[data-role="view-human"]') as HTMLButtonElement;
    graphView.dispatchEvent(domEvent(document, 'click'));
    assert.ok(selectNode);
    selectNode(alpha, 'node');
    assert.match(root.querySelector('[data-role="popup-title"]')?.textContent ?? '', /alpha/);
    humanView.dispatchEvent(domEvent(document, 'click'));
    assert.match(root.querySelector('[data-role="popup-title"]')?.textContent ?? '', /alpha/);

    graphView.dispatchEvent(domEvent(document, 'click'));
    selectNode(link, 'node');
    assert.match(root.querySelector('[data-role="popup-title"]')?.textContent ?? '', /link/);
    humanView.dispatchEvent(domEvent(document, 'click'));
    assert.equal(root.querySelector('[data-role="graph-popup"]'), null);
    assert.equal((root.querySelector('#inspector textarea[data-key="name"]') as HTMLInputElement).value, 'link');

    graphView.dispatchEvent(domEvent(document, 'click'));
    selectNode(link, 'node');
    const drill = root.querySelector('#inspector button[data-role="drill-down"]') as HTMLButtonElement;
    drill.dispatchEvent(domEvent(document, 'click'));
    assert.equal(layouts.at(-1), 'detail');
    humanView.dispatchEvent(domEvent(document, 'click'));
    assert.equal(layouts.at(-1), 'detail');
    assert.match(root.querySelector('[data-role="popup-title"]')?.textContent ?? '', /link/);

    const back = root.querySelector('button[data-role="graph-back"]') as HTMLButtonElement;
    back.dispatchEvent(domEvent(document, 'click'));
    graphView.dispatchEvent(domEvent(document, 'click'));
    selectNode(null, 'node', 'http://external.example/mit');
    assert.match(root.querySelector('[data-role="popup-type"]')?.textContent ?? '', /external/);
    humanView.dispatchEvent(domEvent(document, 'click'));
    assert.equal(root.querySelector('[data-role="graph-popup"]'), null);
    assert.match(root.querySelector('#inspector')?.textContent ?? '', /No object is selected/);
  });
});

describe('navigation', () => {
  it('puts Menu first and keeps the primary controls out of it', () => {
    const { root } = page();
    const header = root.querySelector('header');
    assert.ok(header);
    assert.equal(header.firstElementChild?.getAttribute('data-role'), 'menu');
    assert.equal(header.firstElementChild?.textContent, 'Menu');
    for (const role of ['page-graph', 'page-table', 'search', 'mode-view', 'mode-edit', 'save-json', 'save-html']) {
      assert.ok(header.querySelector(`[data-role="${role}"]`), role);
    }
    const menu = root.querySelector('[data-role="menu-panel"]');
    assert.ok(menu);
    for (const role of ['type-filter', 'layout', 'lang', 'side-toggle', 'about', 'shortcuts']) {
      assert.ok(menu.querySelector(`[data-role="${role}"]`), role);
    }
    assert.equal(menu.querySelector('[data-role^="save"], [data-role^="mode"], [data-role="search"]'), null);
  });

  it('navigates from the menu and closes the panel behind each entry', () => {
    const { root, click } = page();
    const panel = root.querySelector<HTMLElement>('[data-role="menu-panel"]');
    const shell = root.querySelector('.shell');
    assert.ok(panel && shell);
    const pick = (selector: string): void => {
      click('button[data-role="menu"]');
      assert.equal(panel.hidden, false, selector);
      assert.equal(root.querySelector('button[data-role="menu"]')?.getAttribute('aria-expanded'), 'true');
      click(`[data-role="menu-nav"] ${selector}`);
      assert.equal(panel.hidden, true, selector);
      assert.equal(root.querySelector('button[data-role="menu"]')?.getAttribute('aria-expanded'), 'false');
    };
    assert.deepEqual(
      [...panel.querySelectorAll('[data-role="menu-nav"] section')].map((group) => group.getAttribute('data-group')),
      ['pages', 'sheets', 'actions', 'save', 'about'],
    );
    assert.deepEqual(
      [...panel.querySelectorAll('[data-role="menu-tab"]')].map((entry) => entry.getAttribute('data-sheet')),
      ['packages', 'vulnerabilities', 'files', 'licenses', 'relationships', 'document', 'other'],
    );
    assert.equal(shell.getAttribute('data-page'), 'graph');
    pick('[data-role="menu-tab"][data-sheet="files"]');
    assert.equal(shell.getAttribute('data-page'), 'table');
    assert.equal(root.querySelector('button[data-role="tab"][data-tab="files"]')?.getAttribute('aria-selected'), 'true');
    pick('[data-role="menu-page-graph"]');
    assert.equal(shell.getAttribute('data-page'), 'graph');
    pick('[data-role="menu-page-table"]');
    assert.equal(shell.getAttribute('data-page'), 'table');
    pick('[data-role="menu-page-graph"]');
    assert.equal(shell.getAttribute('data-side'), 'off');
    pick('[data-role="menu-validation"]');
    assert.equal(shell.getAttribute('data-side'), 'on');
    assert.deepEqual(
      [...panel.querySelectorAll('[data-role="menu-nav"] .edit-only')].map((entry) => entry.getAttribute('data-role')),
      ['menu-open-element', 'menu-open-relationship'],
    );
    click('button[data-role="mode-edit"]');
    for (const dialog of root.querySelectorAll('dialog')) {
      dialog.showModal = () => dialog.setAttribute('open', '');
    }
    pick('[data-role="menu-open-element"]');
    assert.ok(root.querySelector('dialog[open]'));
    for (const role of ['menu-search', 'menu-open-relationship', 'menu-save-json', 'menu-save-html']) {
      assert.ok(panel.querySelector(`[data-role="menu-nav"] [data-role="${role}"]`), role);
    }
    click('button[data-lang="ja"]');
    assert.equal(panel.querySelector('[data-group="sheets"] h2')?.textContent, 'シート');
    assert.equal(panel.querySelector('[data-role="menu-settings"] h2')?.textContent, '設定');
    assert.equal(panel.querySelector('[data-role="menu-tab"][data-sheet="files"]')?.textContent, 'ファイル');
  });

  it('gives the graph the whole width until a panel is asked for', () => {
    const { root, click, select, nodeOf, document } = page();
    const shell = root.querySelector('.shell');
    assert.ok(shell);
    assert.equal(shell.getAttribute('data-side'), 'off');
    select(nodeOf('base-files'));
    assert.ok(root.querySelector('[data-role="graph-popup"]'));
    assert.equal(shell.getAttribute('data-side'), 'off');
    click('button[data-role="popup-edit"]');
    assert.equal(shell.getAttribute('data-side'), 'on');
    const toggle = root.querySelector('input[data-role="side-toggle"]') as HTMLInputElement;
    assert.equal(toggle.checked, true);
    toggle.checked = false;
    toggle.dispatchEvent(domEvent(document, 'change'));
    assert.equal(shell.getAttribute('data-side'), 'off');
    click('button[data-role="popup-table"]');
    assert.equal(shell.getAttribute('data-page'), 'table');
    assert.equal(shell.getAttribute('data-side'), 'on');
    click('button[data-role="page-graph"]');
    assert.equal(shell.getAttribute('data-side'), 'off');
    click('button[data-role="mode-edit"]');
    assert.equal(shell.getAttribute('data-side'), 'on');
  });

  it('lists the drawn element types with a shape and a count, and filters the graph and the table by a clicked type, keeping the package that holds the chosen files', () => {
    const { root, seen, click } = page();
    const rows = [...root.querySelectorAll('[data-role="legend-type"]')];
    const facts = rows.map((row) => [row.getAttribute('data-node-type'), row.getAttribute('data-shape'), row.querySelector('.legend-count')?.textContent]);
    assert.deepEqual(facts[0], ['software_File', 'rectangle', '12']);
    assert.ok(facts.some((fact) => fact[0] === 'SpdxDocument' && fact[2] === '1'));
    assert.ok(rows[0]?.querySelector('svg path')?.getAttribute('d'));
    assert.equal(root.querySelector('[data-role="legend-types-summary"]')?.textContent, 'Elements');
    click('[data-role="legend-type"][data-node-type="software_Package"]');
    assert.equal(root.querySelector('[data-role="legend-type"][data-node-type="software_Package"]')?.getAttribute('aria-pressed'), 'true');
    const filtered = seen.at(-1)?.nodes.length ?? 0;
    click('[data-role="legend-type"][data-node-type="software_Package"]');
    assert.ok((seen.at(-1)?.nodes.length ?? 0) > filtered);
    click('[data-role="legend-type"][data-node-type="software_File"]');
    const labels = seen.at(-1)?.nodes.map((node) => node.data.label) ?? [];
    assert.ok(labels.includes('base-files') && labels.includes('etc/fstab'), labels.join());
    click('button[data-role="tab"][data-tab="files"]');
    click('thead button[data-column="name"]');
    const files = [...root.querySelectorAll('tbody tr')];
    assert.equal(files.length, 12);
    assert.match(files[0]?.textContent ?? '', /etc\/fstab/);
    click('button[data-role="tab"][data-tab="packages"]');
    assert.equal(root.querySelectorAll('tbody tr').length, 0);
  });

  it('names the filter that matches nothing and clears it', () => {
    const { root, document, seen, click } = page();
    assert.equal(root.querySelector('[data-role="empty"]'), null);
    const search = root.querySelector('input[data-role="search"]') as HTMLInputElement;
    search.value = 'no-such-thing';
    search.dispatchEvent(domEvent(document, 'input'));
    const empty = root.querySelector('[data-role="empty"]');
    assert.equal(empty?.getAttribute('data-kind'), 'filter');
    assert.match(empty?.textContent ?? '', /Nothing matches no-such-thing/);
    click('button[data-role="clear-filter"]');
    assert.equal(root.querySelector('[data-role="empty"]'), null);
    assert.equal(search.value, '');
    assert.equal(seen.at(-1)?.nodes.length, 18);
  });

  it('says that a document without objects is empty', () => {
    const { root } = page(JSON.stringify({ '@context': 'c', '@graph': [] }));
    const empty = root.querySelector('[data-role="empty"]');
    assert.equal(empty?.getAttribute('data-kind'), 'document');
    assert.equal(empty?.querySelector('button'), null);
  });

  it('keeps a trail through two drills and restores the overview camera', () => {
    const { root, views, click, select, nodeOf } = page();
    const trail = (): string[] => [...root.querySelectorAll('[data-role="trail"] button')].map((step) => step.textContent ?? '');
    const pkg = nodeOf('base-files');
    select(pkg);
    click('[data-role="graph-popup"] button[data-role="drill-down"]');
    select(nodeOf('etc/fstab'));
    click('[data-role="graph-popup"] button[data-role="drill-down"]');
    assert.deepEqual(trail(), ['Graph', 'base-files', 'etc/fstab']);
    assert.equal(root.querySelector('[data-role="trail-step"][aria-current="location"]')?.textContent, 'etc/fstab');
    click('button[data-role="graph-back"]');
    assert.deepEqual(trail(), ['Graph', 'base-files']);
    assert.match(root.querySelector('[data-role="popup-title"]')?.textContent ?? '', /base-files/);
    assert.deepEqual(views, []);
    select(nodeOf('etc/fstab'));
    click('[data-role="graph-popup"] button[data-role="drill-down"]');
    click('button[data-role="trail-root"]');
    assert.deepEqual(trail(), []);
    assert.deepEqual(views, [{ x: 0.2, y: 0.7, ratio: 0.5 }]);
    assert.match(root.querySelector('[data-role="popup-title"]')?.textContent ?? '', /base-files/);
  });

  function legendColors(root: ParentNode): Map<string, string> {
    const colors = new Map([...root.querySelectorAll('[data-role="legend"] li[data-type]')].map((item) => [item.getAttribute('data-type') ?? '', item.getAttribute('data-color') ?? '']));
    const byColor = new Map<string, string[]>();
    for (const type of relationshipTypeValues().filter((known) => colors.has(known))) {
      const color = colors.get(type) ?? '';
      assert.notEqual(color, NEUTRAL, type);
      byColor.set(color, [...(byColor.get(color) ?? []), type]);
    }
    for (const types of byColor.values()) if (types.length > 1) assert.deepEqual(types.sort(), ['other', 'otherRelationship']);
    return colors;
  }

  it('draws each class of a Zephyr build in its shape and color, shows the build card, and points the schema issues at generatedFrom', () => {
    const source = fixture('zephyr-shape.spdx.json');
    const { root, select, nodeOf } = page(source);
    const shapes = new Map([...root.querySelectorAll('[data-role="legend-type"]')].map((row) => [row.getAttribute('data-node-type'), row.getAttribute('data-shape')]));
    for (const [type, shape] of Object.entries({ build_Build: 'hexagon', software_Sbom: 'round-rectangle', software_File: 'rectangle', simplelicensing_LicenseExpression: 'tag', SoftwareAgent: 'ellipse' })) {
      assert.equal(shapes.get(type), shape, type);
    }
    const colors = legendColors(root);
    for (const type of ['contains', 'dependsOn', 'describes', 'hasConcludedLicense', 'hasDeclaredLicense', 'hasDistributionArtifact', 'hasDynamicLink', 'hasInput', 'hasOutput', 'hasPrerequisite', 'hasStaticLink', 'hasVariant', 'other', 'usesTool', 'generatedFrom']) {
      assert.ok(colors.has(type), type);
    }
    select(nodeOf('app build'));
    const core = root.querySelector('[data-role="popup-core"]');
    assert.ok([...(core?.querySelectorAll('dt') ?? [])].some((term) => term.textContent === 'build_buildId'));
    const values = [...(core?.querySelectorAll('dd') ?? [])].map((value) => value.textContent);
    assert.ok(values.includes('app-1') && values.includes('BOARD: qemu_x86'), values.join(' | '));
    const generated = graphOf(parseDocument(source)).findIndex((obj) => obj['relationshipType'] === 'generatedFrom');
    const issues = [...root.querySelectorAll('[data-role="schema-issues"] button')].map((issue) => issue.textContent ?? '');
    assert.ok(issues.length > 0);
    for (const issue of issues) assert.match(issue, new RegExp(`^/@graph/${generated}[/ ]`));
  });

  it('gives every drawn class of the rich sample a family color, and draws and names an object of two types by its more specific type', () => {
    const sample = JSON.parse(fixture('rich-sample.spdx.json')) as { '@graph': unknown[] };
    sample['@graph'].push({ type: ['software_Package', 'ai_AIPackage'], spdxId: 'urn:x:both', name: 'both' }, { type: 'extension_CdxPropertiesExtension', '@id': '_:ext' });
    const { root, seen, select, nodeOf } = page(JSON.stringify(sample));
    const nodes = seen.at(-1)?.nodes ?? [];
    for (const node of nodes) assert.ok(node.data.color !== undefined && node.data.color !== NEUTRAL, node.data.type);
    const colorOf = (type: string): string | undefined => nodes.find((node) => node.data.type === type)?.data.color;
    assert.deepEqual(
      ['software_Package', 'software_Sbom', 'security_Vulnerability', 'simplelicensing_LicenseExpression', 'Person', 'SpdxDocument', 'ai_AIPackage', 'dataset_DatasetPackage', 'build_Build', 'Bom', 'extension_CdxPropertiesExtension'].map(colorOf),
      ['#2f6f4e', '#2f6f4e', '#8f2d2d', '#8a6a12', '#1f4b99', '#5c3d8f', '#7c3a6b', '#0f6f8a', '#b45309', '#4d5560', '#3f4a3c'],
    );
    const both = nodes.find((node) => node.data.label === 'both')?.data;
    assert.deepEqual([both?.type, both?.shape], ['ai_AIPackage', 'round-rectangle']);
    select(nodeOf('both'));
    assert.equal(root.querySelector('[data-role="inspector-type"]')?.textContent, 'ai_AIPackage');
  });

  it('gives every relationship type of the schema its own color', () => {
    const types = relationshipTypeValues();
    const { root } = page(JSON.stringify({
      '@context': 'c',
      '@graph': [
        { type: 'software_Package', spdxId: 'a', name: 'a' },
        { type: 'software_File', spdxId: 'b', name: 'b' },
        ...types.map((relationshipType, at) => ({ type: 'Relationship', spdxId: `r${at}`, relationshipType, from: 'a', to: ['b'] })),
      ],
    }));
    assert.equal(legendColors(root).size, types.length);
  });

  it('names no SPDX 2.3 field for a class or a property named like a member of every object', () => {
    const { root, select, nodeOf } = page(JSON.stringify({
      '@context': 'c',
      '@graph': [{ type: 'software_Package', spdxId: 'p', name: 'p', toString: 'x' }, { type: 'constructor', spdxId: 'c', name: 'c' }],
    }));
    const named = (label: string): string[] => {
      select(nodeOf(label));
      return [...root.querySelectorAll('#inspector [data-role="spdx2-field"]')].map((field) => field.textContent ?? '');
    };
    assert.deepEqual(named('p'), ['SPDX 2.3: SPDX Identifier', 'SPDX 2.3: Package Name']);
    assert.deepEqual(named('c'), []);
  });
});

describe('app source', () => {
  it('does not assign HTML strings', () => {
    const files = sourceFiles(repoPath('src'));
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      assert.equal(/\binnerHTML\b/.test(text), false, file);
      assert.equal(/\binsertAdjacentHTML\b/.test(text), false, file);
      assert.equal(/\bdocument\.write\b/.test(text), false, file);
    }
  });
});

describe('module boundary', () => {
  it('keeps src/model free of imports from src/app, sigma, tabulator-tables and vue', () => {
    const appDir = repoPath('src', 'app');
    const forbidden = /^(sigma|tabulator-tables|vue|@vue\/.*|vue\/.*)$/;
    const specifier = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/g;
    const offences: string[] = [];
    for (const file of sourceFiles(repoPath('src', 'model'))) {
      if (!file.endsWith('.ts')) continue;
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(specifier)) {
        const target = match[2] ?? '';
        const intoApp = target.startsWith('.') && (resolve(join(file, '..'), target) + '/').startsWith(`${appDir}/`);
        if (intoApp || forbidden.test(target)) offences.push(`${file} imports ${target}`);
      }
    }
    assert.deepEqual(offences, [], 'src/model must not import from src/app, sigma, tabulator-tables or vue. Move the code that needs them to src/app and let src/app call into src/model.');
  });
});

function openTab(root: ParentNode, document: Document, tab: string): void {
  const button = root.querySelector(`button[data-role="tab"][data-tab="${tab}"]`);
  if (!button) throw new Error(`The ${tab} tab is missing`);
  button.dispatchEvent(domEvent(document, 'click'));
}

function editMode(root: ParentNode, document: Document): void {
  const button = root.querySelector('button[data-role="mode-edit"]');
  if (!(button instanceof HTMLButtonElement)) throw new Error('Edit mode is missing');
  button.dispatchEvent(domEvent(document, 'click'));
}

function keyEvent(document: Document, key: string): Event {
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  const event = new view.Event('keydown', { bubbles: true });
  Object.defineProperty(event, 'key', { value: key });
  return event;
}

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path));
    else if (name.endsWith('.ts') || name.endsWith('.css') || name.endsWith('.vue')) found.push(path);
  }
  return found;
}
