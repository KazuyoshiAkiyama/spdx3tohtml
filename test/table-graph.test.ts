import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fixture } from './fixture.ts';
import { cellSelector, NESTED, open, rel, SAMPLE } from './support/table-page.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { loadValidator } from './support/validation.ts';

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
    assert.equal(find('#graph-view [data-role="scope-chip"]').textContent, 'Scope: library×');
    assert.equal(root.querySelector<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]')?.value, 'library');
    click('#graph-view button[data-role="scope-clear"]');
    assert.equal(drawn().length, 9);
    assert.equal(find('#graph-view .scope-host').hidden, true);

    click('button[data-role="table-view"]');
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
      click('button[data-role="table-view"]');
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
    click('button[data-role="graph-full"]');
    assert.deepEqual(drawn(), ['MIT License', 'deep', 'doc', 'firmware', 'lib.c', 'library', 'model', 'snippet', 'urn:r1', 'urn:r10', 'urn:r11', 'urn:r12', 'urn:r13', 'urn:r2', 'urn:r3', 'urn:r4', 'urn:r5', 'urn:r6', 'urn:r9']);
    assert.equal(ends(), true);
    click('button[data-role="graph-simplified"]');
    scoped('firmware');
    assert.deepEqual(drawn(), ['MIT License', 'NOASSERTION', 'boot.bin', 'data', 'deep', 'firmware', 'library', 'model', 'urn:cc0']);
  });

  it('shows the license relationships of a package in the details panel, each with its comment, and opens one', () => {
    const source = JSON.parse(SAMPLE) as { '@graph': Record<string, unknown>[] };
    source['@graph'].push(
      { ...rel('urn:r5', 'urn:lib', 'hasConcludedLicense', ['urn:mit']), comment: 'Read from the headers\nof every file' },
      { ...rel('urn:r6', 'urn:lib', 'hasDeclaredLicense', ['urn:mit']), comment: 'From the manifest' },
    );
    const { row, fire, root, find, tab, inspected } = open(JSON.stringify(source));
    assert.equal(root.querySelector('.tabulator-header button[data-column="declaredComment"], .tabulator-header button[data-column="concludedComment"]'), null);
    fire(row('firmware'), 'click');
    assert.equal(root.querySelector('#details-panel [data-role="details-licenses"]'), null);
    fire(row('library'), 'click');
    const items = [...root.querySelectorAll<HTMLElement>('#details-panel [data-role="details-licenses"] li')];
    assert.deepEqual(items.map((item) => [item.querySelector('button')?.textContent, item.querySelector('[data-role="license-comment"]')?.textContent ?? null]), [
      ['hasDeclaredLicense: MIT', null],
      ['hasConcludedLicense: MIT', 'Read from the headers\nof every file'],
      ['hasDeclaredLicense: MIT', 'From the manifest'],
    ]);
    const opened = items[1]?.querySelector('button');
    assert.ok(opened);
    fire(opened, 'click');
    assert.equal(find<HTMLTextAreaElement>('#details-panel textarea[data-key="comment"]').value, 'Read from the headers\nof every file');
    assert.equal(find('#details-panel [data-role="details-type"]').textContent, 'Relationship');
    tab('licenses');
    fire(row('MIT'), 'click');
    assert.equal(inspected(), 'MIT');
    assert.equal(root.querySelector('#details-panel [data-role="details-licenses"]'), null);
  });

  it('names the SPDX 2.3 field under a property of the details panel, and nothing where SPDX 2.3 has none', () => {
    const { row, rows, fire, root, tab, click } = open();
    const former = (key: string): string | null => {
      const field = root.querySelector(`#details-panel [data-key="${key}"]`);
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
    assert.match(root.querySelector('#details-panel [data-role="spdx2-field"]')?.getAttribute('title') ?? '', /SPDX 2\.3 のフィールド: /);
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
    assert.equal(find('#graph-view [data-role="scope-chip"]').textContent, 'Scope: lib.c×');
    assert.equal(root.querySelector<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]')?.value, 'lib.c');
    click('button[data-role="table-view"]');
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
    assert.equal(find('#graph-view [data-role="scope-chip"]').textContent, 'Scope: MIT×');
    click('#graph-view button[data-role="scope-clear"]');
    assert.equal(drawn().length, 9);
  });

  it('returns in one press from a link to the table and the tab of the link, with the earlier graph behind it: its scope, its selection, and its camera', () => {
    const camera = { x: 0.25, y: 0.75, ratio: 2 };
    const placed: unknown[] = [];
    const { cell, fire, find, tab, click, row, root, inspected, page } = open(SAMPLE, {
      loadValidator,
      attachGraph: () => fakeGraph({ view: () => ({ ...camera }), setView: (view) => placed.push(view) }),
    });
    const scoped = (): string | null => root.querySelector('#graph-view [data-role="scope-chip"]')?.textContent ?? null;
    const back = (): HTMLElement | null => root.querySelector<HTMLElement>('#graph-view button[data-role="graph-return"]');
    fire(row('firmware'), 'contextmenu');
    fire(find('button[data-role="menu-package-graph"]'), 'click');
    assert.equal(back()?.textContent, 'Back to the table');
    click('#graph-view button[data-role="scope-clear"]');
    assert.equal(back(), null);
    click('button[data-role="table-view"]');
    fire(row('firmware'), 'contextmenu');
    fire(find('button[data-role="menu-scope"]'), 'click');
    fire(row('firmware'), 'click');
    click('button[data-role="graph-view"]');
    assert.equal(scoped(), 'Scope: firmware×');
    assert.equal(back(), null);
    click('button[data-role="table-view"]');
    tab('licenses');
    const link = cell('MIT', 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link);
    fire(link, 'click');
    assert.equal(scoped(), 'Scope: MIT×');
    assert.equal(inspected(), 'MIT');
    assert.equal(back()?.textContent, 'Back to the table');
    assert.equal(back()?.title, 'Back to the table that this link was opened from');
    assert.ok(back()?.querySelector('svg.icon'));
    assert.equal(find('#graph-view .scope-host').firstElementChild, back());
    click('button[data-lang="ja"]');
    assert.equal(back()?.textContent, '元の表に戻る');
    assert.equal(back()?.title, 'このリンクを開いた表へ戻ります');
    click('button[data-lang="en"]');
    assert.deepEqual(placed, []);
    click('#graph-view button[data-role="graph-return"]');
    assert.equal(page(), 'table');
    assert.equal(find('button[data-tab="licenses"]').getAttribute('aria-selected'), 'true');
    assert.ok(row('MIT'));
    assert.equal(inspected(), 'firmware');
    assert.equal(back(), null);
    assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Scope: firmware×');
    assert.deepEqual(placed, []);
    click('button[data-role="graph-view"]');
    assert.equal(scoped(), 'Scope: firmware×');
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
      loadValidator,
      attachGraph: () => fakeGraph({ view: () => ({ ...current }), setView: (view) => placed.push(view) }),
    });
    const openGraphOf = (name: string): void => {
      const link = cell(name, 'name').querySelector('button[data-role="package-graph"]');
      assert.ok(link);
      fire(link, 'click');
    };
    click('button[data-role="graph-view"]');
    click('button[data-role="table-view"]');
    tab('licenses');
    openGraphOf('MIT');
    current = { x: 0.5, y: 0.5, ratio: 4 };
    click('#graph-view button[data-role="graph-return"]');
    assert.equal(page(), 'table');
    openGraphOf('MIT');
    assert.deepEqual(placed, []);
    click('#graph-view button[data-role="graph-return"]');
    assert.equal(page(), 'table');
    assert.equal(find('button[data-tab="licenses"]').getAttribute('aria-selected'), 'true');
    assert.ok(row('MIT'));
    click('button[data-role="graph-view"]');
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
    const page = (): string | null => find('.shell').getAttribute('data-shown-view');
    for (const edge of [100, 101, 102, 158, 159, 160]) {
      press(edge);
      assert.equal(page(), 'table', String(edge));
    }
    assert.equal(inspected(), 'lib.c');
    press(130);
    assert.equal(page(), 'graph');
    find<HTMLElement>('button[data-role="table-view"]').dispatchEvent(new view.Event('click', { bubbles: true }));
    press(103);
    assert.equal(page(), 'graph');
    find<HTMLElement>('button[data-role="table-view"]').dispatchEvent(new view.Event('click', { bubbles: true }));
    press(157);
    assert.equal(page(), 'graph');
    find<HTMLElement>('button[data-role="table-view"]').dispatchEvent(new view.Event('click', { bubbles: true }));
    press(0, 0);
    assert.equal(page(), 'graph');
  });

  it('opens no editor on the name of a file, which is the link to its graph', () => {
    const { cell, fire, tab, click, root, page } = open();
    click('button[data-role="mode-edit"]');
    tab('files');
    fire(cell('lib.c', 'name'), 'dblclick');
    assert.equal(root.querySelector(`${cellSelector('name')} input, ${cellSelector('name')} textarea`), null);
    assert.equal(page(), 'table');
  });

  it('counts the depth from the package of the scope in a large document', () => {
    const { tab, cell, fire, seen, find, search, names } = open(fixture('agl-base-files.spdx.json'));
    tab('packages');
    search('base-files');
    assert.deepEqual(names(), ['base-files']);
    search('');
    const link = cell('base-files', 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link);
    fire(link, 'click');
    const drawn = seen.at(-1);
    assert.equal(drawn?.nodes.find((node) => node.data.label === 'base-files')?.data.depth, 0);
    assert.equal(drawn?.nodes.filter((node) => node.data.type === 'software_File').every((node) => node.data.depth === 1), true);
    assert.equal(drawn?.nodes.some((node) => node.data.type === 'SpdxDocument'), false);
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
    assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Scope: library×');

    tab('files');
    assert.deepEqual(names(), ['lib.c']);
    fire(row('lib.c'), 'contextmenu');
    fire(find('button[data-role="menu-show-graph"]'), 'click');
    assert.equal(page(), 'graph');
    assert.deepEqual(drawn(), ['MIT', 'firmware', 'lib.c', 'library']);
    click('button[data-role="table-view"]');
    tab('other');
    fire(row('Ann'), 'click');
    click('button[data-role="show-graph"]');
    assert.equal(page(), 'graph');
    assert.equal(root.querySelector('.scope-host [data-role="scope-chip"]'), null);
    assert.equal(drawn().length, 9);
    click('button[data-role="show-table"]');
    assert.equal(root.querySelector('[data-role="scope-chip"]'), null);
    assert.equal(find('button[data-tab="other"]').getAttribute('aria-selected'), 'true');
    assert.equal(row('Ann').getAttribute('aria-selected'), 'true');
  });
});

describe('the scope of a package graph opened from the table', () => {
  const breadcrumbOf = (page: ReturnType<typeof open>): string[] => [...page.root.querySelectorAll('[data-role="breadcrumb-step"]')].map((step) => step.textContent ?? '');
  const chips = (root: HTMLElement): string[] => [...root.querySelectorAll('[data-role="scope-chip"]')].map((chip) => chip.textContent ?? '');
  const openGraphOf = (page: ReturnType<typeof open>, name: string): void => {
    const link = page.cell(name, 'name').querySelector('button[data-role="package-graph"]');
    assert.ok(link, name);
    page.fire(link, 'click');
    assert.equal(page.page(), 'graph');
  };

  it('leaves no scope chip on the table after the name of a license opened the graph, by the return button and by the page switch', () => {
    const page = open();
    const { root, tab, click, find, counts } = page;
    tab('licenses');
    openGraphOf(page, 'MIT');
    assert.equal(find('#graph-view [data-role="scope-chip"]').textContent, 'Scope: MIT×');
    click('#graph-view button[data-role="graph-return"]');
    assert.equal(page.page(), 'table');
    assert.deepEqual(chips(root), []);
    assert.equal(page.row('MIT').classList.contains('row-marked'), false);
    openGraphOf(page, 'MIT');
    click('button[data-role="table-view"]');
    assert.equal(page.page(), 'table');
    assert.deepEqual(chips(root), []);
    assert.equal(page.row('MIT').classList.contains('row-marked'), false);
    assert.deepEqual(counts(), { packages: '3', vulnerabilities: '0', files: '3', licenses: '1', relationships: '5', document: '1', other: '1' });
    click('button[data-role="graph-view"]');
    assert.equal(root.querySelector('button[data-role="graph-return"]'), null);
    assert.equal(page.drawn().length, 9);
  });

  it('leaves no narrowed tab after the name of a package opened the graph, by the page switch and by a tab of the header', () => {
    const page = open();
    const { root, tab, click, names } = page;
    openGraphOf(page, 'library');
    click('button[data-role="table-view"]');
    assert.deepEqual(chips(root), []);
    tab('files');
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    tab('packages');
    page.fire(page.row('library'), 'contextmenu');
    page.fire(page.find('button[data-role="menu-package-graph"]'), 'click');
    assert.equal(page.page(), 'graph');
    click('[data-role="menu-tab"][data-menu-tab="files"]');
    assert.equal(page.page(), 'table');
    assert.deepEqual(chips(root), []);
    assert.deepEqual(names(), ['boot.bin', 'lib.c', 'stray.txt']);
    click('button[data-role="undo"]');
    assert.deepEqual(names(), ['lib.c']);
  });

  it('brings back the earlier scope on every way back to the table, and keeps the selection of the graph on the page switch', () => {
    const page = open();
    const { root, tab, click, names, find } = page;
    page.fire(page.row('firmware'), 'contextmenu');
    page.fire(find('button[data-role="menu-scope"]'), 'click');
    tab('licenses');
    openGraphOf(page, 'MIT');
    click('button[data-role="table-view"]');
    assert.deepEqual([...new Set(chips(root))], ['Scope: firmware×']);
    assert.equal(page.row('MIT').getAttribute('aria-selected'), 'true');
    assert.equal(page.inspected(), 'MIT');
    tab('files');
    assert.deepEqual(names(), ['boot.bin']);
  });

  it('ends the scope of the package graph when the selection of the graph is shown in the table', () => {
    const page = open();
    const { root, click, find } = page;
    openGraphOf(page, 'library');
    click('button[data-role="show-table"]');
    assert.equal(page.page(), 'table');
    assert.deepEqual(chips(root), []);
    assert.equal(find('button[data-tab="packages"]').getAttribute('aria-selected'), 'true');
    assert.equal(page.row('library').getAttribute('aria-selected'), 'true');
  });

  for (const [way, press] of [
    ['the name link', (page: ReturnType<typeof open>): void => openGraphOf(page, 'firmware')],
    ['Open graph of the row menu', (page: ReturnType<typeof open>): void => {
      page.fire(page.row('firmware'), 'contextmenu');
      page.fire(page.find('button[data-role="menu-package-graph"]'), 'click');
    }],
  ] as const) {
    it(`opens the graph of the package that is already the scope without the earlier neighbor graph, by ${way}`, () => {
      const cameras = { whole: { x: 0.1, y: 0.2, ratio: 1 }, opened: { x: 0.6, y: 0.7, ratio: 3 } };
      let current = cameras.whole;
      const placed: unknown[] = [];
      const page = open(SAMPLE, {
        loadValidator,
        attachGraph: () => fakeGraph({ view: () => ({ ...current }), setView: (view) => placed.push(view) }),
      });
      const { root, click, find, fire, row, drawn } = page;
      fire(row('firmware'), 'contextmenu');
      fire(find('button[data-role="menu-scope"]'), 'click');
      click('button[data-role="graph-view"]');
      const scoped = drawn();
      click('button[data-role="table-view"]');
      fire(row('library'), 'click');
      click('#details-panel button[data-role="show-neighbors"]');
      assert.deepEqual(breadcrumbOf(page), ['library']);
      current = cameras.opened;
      click('button[data-role="table-view"]');

      press(page);
      assert.equal(page.page(), 'graph');
      assert.deepEqual(breadcrumbOf(page), []);
      assert.deepEqual(drawn(), scoped);
      assert.equal(page.inspected(), 'firmware');
      assert.equal(find('#graph-view [data-role="scope-chip"]').textContent, 'Scope: firmware×');

      click('#graph-view button[data-role="graph-return"]');
      assert.equal(page.page(), 'table');
      assert.equal(find('button[data-tab="packages"]').getAttribute('aria-selected'), 'true');
      assert.equal(find('.table-status [data-role="scope-chip"]').textContent, 'Scope: firmware×');
      assert.equal(root.querySelector('button[data-role="graph-return"]'), null);
      click('button[data-role="graph-view"]');
      assert.deepEqual(breadcrumbOf(page), ['library']);
      assert.deepEqual(placed, [cameras.opened]);
      click('button[data-role="graph-back"]');
      assert.deepEqual(breadcrumbOf(page), []);
      assert.deepEqual(placed, [cameras.opened, cameras.whole]);
    });
  }

  it('undoes in one step the graph of the package that is already the scope, back to the earlier neighbor graph', () => {
    const page = open();
    const { click, find, fire, row } = page;
    fire(row('firmware'), 'contextmenu');
    fire(find('button[data-role="menu-scope"]'), 'click');
    fire(row('library'), 'click');
    click('#details-panel button[data-role="show-neighbors"]');
    click('button[data-role="table-view"]');
    openGraphOf(page, 'firmware');
    assert.deepEqual(breadcrumbOf(page), []);
    click('button[data-role="undo"]');
    assert.deepEqual(breadcrumbOf(page), ['library']);
    assert.equal(find('#graph-view [data-role="scope-chip"]').textContent, 'Scope: firmware×');
  });

  it('gives the camera under a neighbor graph back after the graph of another package and the return', () => {
    const cameras = { whole: { x: 0.1, y: 0.2, ratio: 1 }, opened: { x: 0.6, y: 0.7, ratio: 3 } };
    let current = cameras.whole;
    const placed: unknown[] = [];
    const page = open(SAMPLE, {
      loadValidator,
      attachGraph: () => fakeGraph({ view: () => ({ ...current }), setView: (view) => placed.push(view) }),
    });
    const { click, fire, row } = page;
    click('button[data-role="graph-view"]');
    click('button[data-role="table-view"]');
    fire(row('library'), 'click');
    click('#details-panel button[data-role="show-neighbors"]');
    current = cameras.opened;
    click('button[data-role="table-view"]');
    openGraphOf(page, 'firmware');
    assert.deepEqual(breadcrumbOf(page), []);
    click('#graph-view button[data-role="graph-return"]');
    click('button[data-role="graph-view"]');
    assert.deepEqual(breadcrumbOf(page), ['library']);
    click('button[data-role="graph-back"]');
    assert.deepEqual(placed, [cameras.opened, cameras.whole]);
  });
});
