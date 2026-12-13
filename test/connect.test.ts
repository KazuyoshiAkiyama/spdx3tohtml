import assert from 'node:assert/strict';
import { PALETTE_CLASSES } from '../src/model/catalog.ts';
import { describe, it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { validateDocument } from '../src/model/validate.ts';
import { mount } from '../src/app/mount.ts';
import type { ConnectHooks } from '../src/app/graph-binding.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { fixture, noticesJson } from './fixture.ts';

function page() {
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
    document: parseDocument(fixture('agl-base-files.spdx.json')),
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson() },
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
    assert.deepEqual(groups.map((group) => group.querySelector('h3')?.textContent), ['Core', 'Software', 'Simple Licensing', 'Expanded Licensing', 'AI', 'Dataset', 'Build', 'Security']);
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
  });

  it('hides the class fields in View mode', () => {
    const { root, select, nodeOf } = page();
    select(nodeOf('base-files'));
    assert.equal(root.querySelector('[data-role="class-fields"]'), null);
  });

  it('connects a vulnerability to a package as an assessment relationship of a chosen class', () => {
    const { click, find, mounted, root, connect, nodeOf, view } = page();
    click('button[data-role="mode-edit"]');
    click('[data-role="palette-type"][data-type="security_Vulnerability"]');
    const vulnerability = graphOf(mounted.getDocument()).length - 1;
    connect().complete(vulnerability, nodeOf('base-files'), { x: 20, y: 20 });
    const kind = find<HTMLSelectElement>('[data-role="connect-class"]');
    assert.equal(kind.hidden, false);
    assert.equal(kind.options[0]?.value, 'Relationship');
    assert.ok(root.querySelector('[data-role="connect-type"][data-type="dependsOn"]'));
    const wanted = [...kind.options].find((option) => option.value === 'security_CvssV3VulnAssessmentRelationship');
    assert.ok(wanted);
    wanted.selected = true;
    kind.dispatchEvent(new view.Event('change'));
    assert.deepEqual([...root.querySelectorAll('[data-role="connect-type"]')].map((entry) => entry.getAttribute('data-type')), ['hasAssessmentFor']);
    click('[data-role="connect-type"][data-type="hasAssessmentFor"]');
    const added = graphOf(mounted.getDocument()).at(-1);
    assert.equal(added?.['type'], 'security_CvssV3VulnAssessmentRelationship');
    assert.equal(added?.['relationshipType'], 'hasAssessmentFor');
    assert.equal(added?.['security_score'], 0);
    assert.equal(added?.['security_severity'], 'none');
    assert.deepEqual(validateDocument(mounted.getDocument()), []);
  });
});

describe('connecting a vulnerability with an SSVC assessment', () => {
  it('starts the created assessment with the decision type track', () => {
    const { click, find, mounted, connect, nodeOf, view } = page();
    click('button[data-role="mode-edit"]');
    click('[data-role="palette-type"][data-type="security_Vulnerability"]');
    const vulnerability = graphOf(mounted.getDocument()).length - 1;
    connect().complete(vulnerability, nodeOf('base-files'), { x: 20, y: 20 });
    const kind = find<HTMLSelectElement>('[data-role="connect-class"]');
    const wanted = [...kind.options].find((option) => option.value === 'security_SsvcVulnAssessmentRelationship');
    assert.ok(wanted);
    wanted.selected = true;
    kind.dispatchEvent(new view.Event('change'));
    click('[data-role="connect-type"][data-type="hasAssessmentFor"]');
    const added = graphOf(mounted.getDocument()).at(-1);
    assert.equal(added?.['type'], 'security_SsvcVulnAssessmentRelationship');
    assert.equal(added?.['security_decisionType'], 'track');
    assert.deepEqual(validateDocument(mounted.getDocument()), []);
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
