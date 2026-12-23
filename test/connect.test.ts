import assert from 'node:assert/strict';
import { PALETTE_CLASSES } from '../src/model/catalog.ts';
import { describe, it } from 'node:test';
import { checkModelConformance } from '../src/model/conformance.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { validateDocument } from '../src/model/validate.ts';
import { mount } from '../src/app/mount.ts';
import type { ConnectHooks } from '../src/app/graph-binding.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { UUID, fixture, noticesJson } from './fixture.ts';

function page(source = fixture('agl-base-files.spdx.json')) {
  const document = globalThis.document;
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  const seen: GraphElements[] = [];
  const sources: (number | null)[] = [];
  let hooks: ConnectHooks | undefined;
  let onSelect: (index: number | null, origin: 'node' | 'edge' | 'canvas') => void = () => {};
  const mounted = mount({
    root,
    document: parseDocument(source),
    parts: { title: 'spdx3tohtml', css: '', js: '', graph: '', notices: noticesJson() },
    page: 'graph',
    searchDelay: 0,
    confirm: () => true,
    attachGraph: (_container, elements, _layout, select, _box, _wheel, connect) => {
      seen.push(elements);
      onSelect = select;
      hooks = connect;
      return {
        update: (next) => void seen.push(next),
        show() {},
        setBoxSelect() {},
        setConnect: (source) => void sources.push(source),
        destroy() {},
      };
    },
  });
  const find = <T extends Element>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const click = (selector: string): void => {
    find(selector).dispatchEvent(new view.Event('click', { bubbles: true }));
  };
  const nodeOf = (label: string): number => {
    const found = seen.at(-1)?.nodes.find((node) => node.data.label === label);
    assert.ok(found, label);
    return found.data.index;
  };
  const connect = (): ConnectHooks => {
    assert.ok(hooks);
    return hooks;
  };
  const relationships = (): Record<string, unknown>[] => graphOf(mounted.getDocument()).filter((obj) => obj['type'] === 'Relationship');
  return { root, view, mounted, seen, sources, find, click, nodeOf, connect, relationships, select: (index: number) => onSelect(index, 'node') };
}

describe('palette', () => {
  it('lists every creatable class under its profile with the legend shapes and sits beside the stage only in Edit mode', () => {
    const { root, find } = page();
    const types = [...root.querySelectorAll('[data-role="palette-type"]')].map((entry) => entry.getAttribute('data-type'));
    assert.deepEqual(types, [...PALETTE_CLASSES].sort((left, right) => types.indexOf(left) - types.indexOf(right)));
    assert.equal(types.length, PALETTE_CLASSES.length);
    const groups = [...root.querySelectorAll('[data-role="palette-group"]')];
    assert.deepEqual(groups.map((group) => group.querySelector('h3')?.textContent), ['Core', 'Software', 'Simple Licensing', 'Expanded Licensing', 'AI', 'Dataset', 'Build']);
    assert.deepEqual(
      [...(groups[1]?.querySelectorAll('[data-role="palette-type"]') ?? [])].map((entry) => entry.getAttribute('data-type')),
      ['software_File', 'software_Package', 'software_Sbom', 'software_Snippet'],
    );
    assert.ok(root.querySelector('[data-role="palette-filter"]'));
    for (const entry of root.querySelectorAll('[data-role="palette-type"]')) {
      assert.ok(entry.querySelector('svg path')?.getAttribute('d'), entry.textContent ?? '');
      assert.equal(entry.getAttribute('draggable'), 'true');
    }
    const palette = find('[data-role="palette"]');
    assert.equal(find('.graph-stage').contains(palette), false);
    assert.equal(palette.lastElementChild?.getAttribute('data-role'), 'open-element');
    assert.equal(palette.lastElementChild?.textContent, 'Other type…');
    assert.equal(find('.shell').getAttribute('data-mode'), 'view');
  });

  it('creates an element at once, selects it, and offers its name for editing', () => {
    const { click, find, mounted, root } = page();
    const before = graphOf(mounted.getDocument()).length;
    click('[data-role="palette-type"][data-type="software_Package"]');
    assert.equal(graphOf(mounted.getDocument()).length, before);
    assert.equal(find<HTMLElement>('[data-role="view-notice"]').hidden, false);

    click('button[data-role="mode-edit"]');
    click('[data-role="palette-type"][data-type="software_Package"]');
    const created = graphOf(mounted.getDocument()).at(-1);
    assert.equal(graphOf(mounted.getDocument()).length, before + 1);
    assert.equal(created?.['type'], 'software_Package');
    assert.equal(created?.['name'], 'New software_Package');
    assert.equal(root.querySelector('dialog[open]'), null);
    assert.equal(find<HTMLTextAreaElement>('#inspector textarea[data-key="name"]').value, 'New software_Package');
    assert.equal(find('[data-role="inspector-type"]').textContent, 'software_Package');
    click('button[data-role="undo"]');
    assert.equal(graphOf(mounted.getDocument()).length, before);
  });

  it('creates the element that is dragged from the palette and dropped on the graph, as one step', () => {
    const { click, find, mounted, view } = page();
    click('button[data-role="mode-edit"]');
    const before = graphOf(mounted.getDocument()).length;
    const carried = new Map<string, string>();
    const drag = (target: Element, type: string): void => {
      const event = new view.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { setData: (kind: string, value: string) => carried.set(kind, value), getData: (kind: string) => carried.get(kind) ?? '' } });
      target.dispatchEvent(event);
    };
    drag(find('[data-role="palette-type"][data-type="software_File"]'), 'dragstart');
    drag(find('.graph-stage'), 'drop');
    const created = graphOf(mounted.getDocument()).at(-1);
    assert.equal(graphOf(mounted.getDocument()).length, before + 1);
    assert.equal(created?.['type'], 'software_File');
    assert.equal(find<HTMLTextAreaElement>('#inspector textarea[data-key="name"]').value, 'New software_File');
    click('button[data-role="undo"]');
    assert.equal(graphOf(mounted.getDocument()).length, before);
  });

  it('creates every class of the palette valid for the schema and the model, and offers no Security class', () => {
    const { click, mounted, root } = page();
    click('button[data-role="mode-edit"]');
    const types = [...root.querySelectorAll('[data-role="palette-type"]')].map((entry) => entry.getAttribute('data-type') ?? '');
    assert.deepEqual([...types].sort(), [
      'Agent', 'Annotation', 'Bom', 'Bundle', 'Organization', 'Person', 'SoftwareAgent', 'SpdxDocument', 'Tool',
      'ai_AIPackage', 'build_Build', 'dataset_DatasetPackage',
      'expandedlicensing_ConjunctiveLicenseSet', 'expandedlicensing_CustomLicense', 'expandedlicensing_CustomLicenseAddition',
      'expandedlicensing_DisjunctiveLicenseSet', 'expandedlicensing_ListedLicense', 'expandedlicensing_ListedLicenseException',
      'expandedlicensing_OrLaterOperator', 'expandedlicensing_WithAdditionOperator',
      'simplelicensing_LicenseExpression', 'simplelicensing_SimpleLicensingText',
      'software_File', 'software_Package', 'software_Sbom', 'software_Snippet',
    ]);
    for (const type of types) {
      click(`[data-role="palette-type"][data-type="${type}"]`);
      assert.equal(graphOf(mounted.getDocument()).at(-1)?.['type'], type);
    }
    assert.deepEqual(validateDocument(mounted.getDocument()), []);
    assert.deepEqual(checkModelConformance(mounted.getDocument()), []);
  });

  it('declares the profile of a created element in the SpdxDocument, in the spelling of the schema', () => {
    const { click, mounted } = page();
    const declared = (): unknown => graphOf(mounted.getDocument()).find((obj) => obj['type'] === 'SpdxDocument')?.['profileConformance'];
    const read = ['build', 'core', 'security', 'simpleLicensing', 'software'];
    click('button[data-role="mode-edit"]');
    click('[data-role="palette-type"][data-type="software_File"]');
    assert.deepEqual(declared(), read);
    click('[data-role="palette-type"][data-type="ai_AIPackage"]');
    click('[data-role="palette-type"][data-type="expandedlicensing_ListedLicense"]');
    assert.deepEqual(declared(), [...read, 'ai', 'expandedLicensing']);
  });
});

describe('the identifier of a created object', () => {
  const last = (mounted: ReturnType<typeof page>['mounted']): string => String(graphOf(mounted.getDocument()).at(-1)?.['spdxId']);

  it('lies in the namespace of the document, for an element and for a relationship', () => {
    const { click, connect, nodeOf, mounted } = page();
    const namespace = new RegExp(`^http://spdx\\.org/spdxdocs/base-files-ee9424e3-1d7e-5739-b9cd-237a1a6f843f/e7cf8311c530385fdbbfb074271adbe5bd58ffdfacb5abce30eef873d86d4ba1/spdx3tohtml-${UUID}$`);
    click('button[data-role="mode-edit"]');
    click('[data-role="palette-type"][data-type="software_Package"]');
    assert.match(last(mounted), namespace);
    connect().complete(nodeOf('etc/fstab'), nodeOf('base-files'), { x: 1, y: 1 });
    click('[data-role="connect-type"][data-type="dependsOn"]');
    assert.match(last(mounted), namespace);
  });

  it('takes the namespace that the identifiers of a urn share, and the urn form when they share none', () => {
    for (const [document, root, expected] of [
      ['SPDXRef-DOCUMENT', 'SPDXRef-RootPackage', `^urn:spdx:spdx3tohtml:${UUID}$`],
      ['urn:uuid:5f0c7f8e-1b1e-4f4e-9c55-6a0c6a8e1d11', 'urn:uuid:0b6c1c55-8f0a-4c1b-9b8e-2f9f6f2e7a10', `^urn:spdx:spdx3tohtml:${UUID}$`],
      ['https://one.example/doc', 'https://two.example/pkg', `^urn:spdx:spdx3tohtml:${UUID}$`],
      ['urn:cdxgen:spdx:d867#SPDXRef-DOCUMENT', 'urn:cdxgen:spdx:d867#SPDXRef-pkg', `^urn:cdxgen:spdx:d867#spdx3tohtml-${UUID}$`],
    ] as const) {
      const { click, mounted } = page(JSON.stringify({
        '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
        '@graph': [{ type: 'SpdxDocument', spdxId: document, rootElement: [root] }, { type: 'software_Package', spdxId: root, name: 'root' }],
      }));
      click('button[data-role="mode-edit"]');
      click('[data-role="palette-type"][data-type="software_File"]');
      assert.match(last(mounted), new RegExp(expected), document);
    }
  });
});

describe('creating any class', () => {
  it('filters the palette by class or profile name', async () => {
    const { root, find, view } = page();
    const filter = find<HTMLInputElement>('[data-role="palette-filter"]');
    filter.value = 'dataset';
    filter.dispatchEvent(new view.Event('input'));
    await Promise.resolve();
    assert.deepEqual([...root.querySelectorAll('[data-role="palette-type"]')].map((entry) => entry.getAttribute('data-type')), ['dataset_DatasetPackage']);
    filter.value = '';
    filter.dispatchEvent(new view.Event('input'));
    await Promise.resolve();
    assert.equal(root.querySelectorAll('[data-role="palette-type"]').length, PALETTE_CLASSES.length);
  });

  it('creates a valid annotation about the selected element and offers the fields of its class', () => {
    const { click, find, mounted, root, select, nodeOf } = page();
    click('button[data-role="mode-edit"]');
    select(nodeOf('base-files'));
    const subject = graphOf(mounted.getDocument()).find((obj) => obj['name'] === 'base-files')?.['spdxId'];
    click('[data-role="palette-type"][data-type="Annotation"]');
    const created = graphOf(mounted.getDocument()).at(-1);
    assert.equal(created?.['type'], 'Annotation');
    assert.equal(created?.['subject'], subject);
    assert.deepEqual(validateDocument(mounted.getDocument()), []);
    const offered = [...root.querySelectorAll('[data-role="class-field"]')].map((entry) => entry.getAttribute('data-key'));
    assert.deepEqual(offered, ['contentType', 'statement']);
    click('[data-role="class-field"][data-key="statement"]');
    assert.equal(graphOf(mounted.getDocument()).at(-1)?.['statement'], '');
    assert.equal(find<HTMLTextAreaElement>('#inspector textarea[data-key="statement"]').value, '');
    assert.equal(root.querySelector('[data-role="class-field"][data-key="statement"]'), null);
    click('[data-role="palette-type"][data-type="dataset_DatasetPackage"]');
    click('[data-role="class-field"][data-key="dataset_datasetSize"]');
    assert.equal(graphOf(mounted.getDocument()).at(-1)?.['dataset_datasetSize'], 0);
    assert.deepEqual(validateDocument(mounted.getDocument()), []);
  });

  it('hides the class fields in View mode', () => {
    const { root, select, nodeOf } = page();
    select(nodeOf('base-files'));
    assert.equal(root.querySelector('[data-role="class-fields"]'), null);
  });
});

describe('connecting', () => {
  it('shows the handle for a selected element in Edit mode only', () => {
    const { sources, select, nodeOf, click } = page();
    const pkg = nodeOf('base-files');
    select(pkg);
    assert.equal(sources.at(-1), null);
    click('button[data-role="mode-edit"]');
    assert.equal(sources.at(-1), pkg);
    click('button[data-role="mode-view"]');
    assert.equal(sources.at(-1), null);
  });

  it('tells a legal target from an illegal one and labels the refusal', () => {
    const { connect, nodeOf, seen } = page();
    const pkg = nodeOf('base-files');
    const file = nodeOf('etc/fstab');
    const info = seen.at(-1)?.nodes.find((node) => node.data.type === 'CreationInfo')?.data.index ?? -1;
    assert.equal(connect().probe(file, pkg), true);
    assert.equal(connect().probe(pkg, info), false);
    assert.equal(connect().probe(pkg, pkg), false);
    assert.equal(connect().label('cannotConnect'), 'Cannot connect');
  });

  it('opens a chooser of the legal types at the drop point and adds the chosen relationship', () => {
    const { connect, nodeOf, click, find, root, relationships, view } = page();
    click('button[data-role="mode-edit"]');
    const pkg = nodeOf('base-files');
    const file = nodeOf('etc/fstab');
    const before = relationships().length;
    connect().complete(file, pkg, { x: 120, y: 90 });
    const chooser = find<HTMLElement>('[data-role="connect-chooser"]');
    assert.equal(chooser.style.left, '120px');
    assert.equal(chooser.style.top, '90px');
    assert.match(chooser.textContent ?? '', /etc\/fstab → base-files/);
    const offered = [...root.querySelectorAll('[data-role="connect-type"]')].map((entry) => entry.getAttribute('data-type'));
    assert.deepEqual(offered.slice(0, 2), ['contains', 'dependsOn']);
    assert.equal(offered.includes('hasDeclaredLicense'), false);
    assert.equal(offered.includes('affects'), false);
    assert.equal(relationships().length, before);

    const filter = find<HTMLInputElement>('[data-role="connect-filter"]');
    filter.value = 'dependson';
    filter.dispatchEvent(new view.Event('input'));
    assert.deepEqual([...root.querySelectorAll('[data-role="connect-type"]')].map((entry) => entry.getAttribute('data-type')), ['dependsOn']);
    click('[data-role="connect-type"][data-type="dependsOn"]');
    assert.equal(root.querySelector('[data-role="connect-chooser"]'), null);
    const added = relationships().at(-1);
    assert.equal(relationships().length, before + 1);
    assert.equal(added?.['relationshipType'], 'dependsOn');
    assert.equal(typeof added?.['from'], 'string');
    assert.equal(Array.isArray(added?.['to']), true);
    assert.equal(find('[data-role="bulk-status"]').textContent, 'Added dependsOn: etc/fstab → base-files');

    connect().complete(file, pkg, { x: 10, y: 10 });
    assert.equal(root.querySelector('[data-role="connect-type"][data-type="dependsOn"]'), null);
    click('button[data-role="connect-cancel"]');
    assert.equal(root.querySelector('[data-role="connect-chooser"]'), null);
    assert.equal(relationships().length, before + 1);
    click('button[data-role="undo"]');
    assert.equal(relationships().length, before);
  });

  it('creates the relationship class chosen in the chooser', () => {
    const { connect, nodeOf, click, find, mounted, view } = page();
    click('button[data-role="mode-edit"]');
    connect().complete(nodeOf('etc/fstab'), nodeOf('base-files'), { x: 1, y: 1 });
    const kind = find<HTMLSelectElement>('[data-role="connect-class"]');
    assert.equal(kind.hidden, false);
    const other = [...kind.options].find((option) => option.value !== 'Relationship');
    assert.ok(other);
    other.selected = true;
    kind.dispatchEvent(new view.Event('change'));
    const type = find('[data-role="connect-type"]').getAttribute('data-type');
    click('[data-role="connect-type"]');
    const added = graphOf(mounted.getDocument()).at(-1);
    assert.equal(added?.['type'], 'LifecycleScopedRelationship');
    assert.equal(added?.['relationshipType'], type);
    assert.deepEqual(validateDocument(mounted.getDocument()), []);
    assert.deepEqual(checkModelConformance(mounted.getDocument()), []);
  });

  it('offers a relationship type only in the direction of its rule, a general type to an unknown class, and no assessment class', () => {
    const { connect, nodeOf, click, root } = page(JSON.stringify({
      '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
      '@graph': [
        { type: 'software_Package', spdxId: 'urn:c:pkg', name: 'pkg' },
        { type: 'software_File', spdxId: 'urn:c:file', name: 'file' },
        { type: 'security_Vulnerability', spdxId: 'urn:c:cve', name: 'CVE-1' },
        { type: 'simplelicensing_LicenseExpression', spdxId: 'urn:c:mit', name: 'MIT', simplelicensing_licenseExpression: 'MIT' },
        { type: 'build_Build', spdxId: 'urn:c:build', name: 'build', build_buildType: 'urn:c:type' },
        { type: 'vendor_Widget', spdxId: 'urn:c:widget', name: 'widget' },
      ],
    }));
    click('button[data-role="mode-edit"]');
    const values = (selector: string, name: string): string[] => [...root.querySelectorAll(selector)].map((entry) => entry.getAttribute(name) ?? '');
    const offered = (from: string, to: string) => {
      connect().complete(nodeOf(from), nodeOf(to), { x: 1, y: 1 });
      const chosen = { types: values('[data-role="connect-type"]', 'data-type'), classes: values('[data-role="connect-class"] option', 'value') };
      click('button[data-role="connect-cancel"]');
      return chosen;
    };
    const vulnerability = offered('CVE-1', 'pkg');
    assert.ok(vulnerability.types.includes('affects'));
    assert.deepEqual(vulnerability.classes, ['Relationship', 'LifecycleScopedRelationship']);
    assert.ok(!offered('pkg', 'CVE-1').types.includes('affects'));
    assert.ok(offered('build', 'file').types.includes('hasOutput'));
    assert.ok(!offered('file', 'build').types.includes('hasOutput'));
    assert.ok(offered('file', 'MIT').types.includes('hasDeclaredLicense'));
    assert.ok(!offered('MIT', 'file').types.includes('hasDeclaredLicense'));
    assert.ok(offered('widget', 'pkg').types.includes('dependsOn'));
  });

  it('creates nothing in View mode or for an illegal pair', () => {
    const { connect, nodeOf, root, relationships, find, click } = page();
    const pkg = nodeOf('base-files');
    const file = nodeOf('etc/fstab');
    const before = relationships().length;
    connect().complete(file, pkg, { x: 1, y: 1 });
    assert.equal(root.querySelector('[data-role="connect-chooser"]'), null);
    assert.equal(find<HTMLElement>('[data-role="view-notice"]').hidden, false);
    click('button[data-role="mode-edit"]');
    connect().complete(pkg, pkg, { x: 1, y: 1 });
    assert.equal(root.querySelector('[data-role="connect-chooser"]'), null);
    assert.equal(relationships().length, before);
  });
});
