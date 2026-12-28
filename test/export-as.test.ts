import assert from 'node:assert/strict';
import { constants } from 'node:buffer';
import { describe, it } from 'node:test';
import { graphOf, parseDocument } from '../src/model/document.ts';
import { renameElement, setProperty } from '../src/model/edit.ts';
import { mount, type MountOptions } from './support/mount.ts';
import packageJson from '../package.json' with { type: 'json' };
import { embeddedJson, compressionsSettled } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { checkModelConformance, loadValidator, validateDocument } from './support/validation.ts';
import { freshRoot, openableDialogs, pageParts, finder } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, ROW } from './support/table-page.ts';
import { withNewCreationInfo } from './today/edited-export.ts';

const SOURCE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'CreationInfo', '@id': '_:info', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' },
    { type: 'Person', spdxId: 'urn:ann', creationInfo: '_:info', name: 'Ann' },
    { type: 'SpdxDocument', spdxId: 'urn:doc', creationInfo: '_:info', name: 'sample', rootElement: ['urn:p'], verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'cd' }] },
    { type: 'software_Package', spdxId: 'urn:p', creationInfo: '_:info', name: 'pkg', software_packageVersion: '1.0', verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }] },
  ],
});

interface Picked {
  proposed: string;
  written: string | null;
}

function open(pathname: string, protocol: string, choose?: (proposed: string) => string | null, title = 'spdx3tohtml', source = SOURCE, framed = false, write?: () => Promise<void>) {
  const document = globalThis.document;
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  const root = freshRoot();
  const picks: Picked[] = [];
  const opened: string[] = [];
  let reloads = 0;
  const host: MountOptions['host'] = {
    framed,
    location: { protocol, pathname, reload: () => { reloads += 1; } },
    open: (url) => opened.push(url),
    ...(choose ? {
      pick: async (proposed) => {
        const pick: Picked = { proposed, written: null };
        picks.push(pick);
        if (write) return { name: 'mine.html', write };
        const name = choose(proposed);
        return name === null ? null : { name, write: async (content) => { pick.written = await content.text(); } };
      },
    } : {}),
  };
  const mounted = mount({
    root,
    document: parseDocument(source),
    parts: pageParts({ title }),
    searchDelay: 0,
    host,
    now: () => new Date('2027-01-02T03:04:05.000Z'),
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: () => fakeGraph(),
  });
  const find = finder(root);
  const dialog = find<HTMLDialogElement>('dialog[data-role="exported-dialog"]');
  openableDialogs(root);
  const click = (selector: string): void => {
    find(selector).dispatchEvent(new view.Event('click', { bubbles: true, cancelable: true }));
  };
  const key = (name: string, modifiers: { ctrlKey?: boolean; metaKey?: boolean } = {}): Event => {
    const event = new view.Event('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'key', { value: name });
    Object.defineProperty(event, 'ctrlKey', { value: modifiers.ctrlKey === true });
    Object.defineProperty(event, 'metaKey', { value: modifiers.metaKey === true });
    Object.defineProperty(event, 'shiftKey', { value: false });
    document.dispatchEvent(event);
    return event;
  };
  const edit = (value: string, key = 'software_packageVersion'): void => {
    click('button[data-role="mode-edit"]');
    const row = [...root.querySelectorAll<HTMLElement>(ROW)].find((item) => item.querySelector(cellSelector('name'))?.textContent === 'pkg');
    assert.ok(row);
    row.dispatchEvent(new view.Event('click', { bubbles: true }));
    const field = find<HTMLTextAreaElement>(`#details-panel textarea[data-key="${key}"]`);
    field.value = value;
    field.dispatchEvent(new view.Event('change', { bubbles: true }));
  };
  const unload = (): Event => {
    const event = new view.Event('beforeunload', { cancelable: true });
    view.dispatchEvent(event);
    return event;
  };
  const settle = async (): Promise<void> => {
    await compressionsSettled();
  };
  return { root, view, mounted, find, click, key, edit, unload, settle, dialog, picks, opened, reloads: () => reloads };
}

type Root = { '@graph': Record<string, unknown>[]; [key: string]: unknown };

async function embedded(html: string | null | undefined): Promise<Root> {
  return JSON.parse(await embeddedJson(html ?? ''));
}

const notice = (find: ReturnType<typeof open>['find']): string | null => (find('[data-role="export-notice"]').hidden ? null : find('[data-role="export-notice-text"]').textContent);

function downloads(owner: Document): { names: string[]; restore(): void } {
  const names: string[] = [];
  const proto: { click(this: HTMLAnchorElement): void } = Object.getPrototypeOf(owner.createElement('a'));
  const original = proto.click;
  proto.click = function click(this: HTMLAnchorElement): void {
    names.push(this.download);
  };
  return { names, restore: () => { proto.click = original; } };
}

describe('exporting an edited document', () => {
  const byId = (graph: Record<string, unknown>[], id: string): Record<string, unknown> | undefined => graph.find((obj) => obj['spdxId'] === id || obj['@id'] === id);
  const sourceWith = (change: (graph: Record<string, unknown>[]) => void = () => {}): Root => {
    const source = JSON.parse(SOURCE) as Root;
    change(source['@graph']);
    return source;
  };
  const exported = async (source: Record<string, unknown>, edits: [string, string][] = [['software_packageVersion', '2.0']]): Promise<{ root: Root; notice: string }> => {
    const { click, edit, settle, picks, find } = open('/work/report.html', 'file:', (name) => name, undefined, JSON.stringify(source));
    for (const [key, value] of edits) edit(value, key);
    click('header button[data-role="export-as"]');
    await settle();
    return { root: await embedded(picks[0]?.written), notice: find('[data-role="export-notice"]').textContent ?? '' };
  };

  it('compares a document whose indented JSON is longer than one string can be', () => {
    const DEPTH = 400;
    const ZEROS = 700_000;
    const zeroLevel = DEPTH + ['root', '@graph', 'element'].length;
    assert.ok(ZEROS * (2 * zeroLevel + '0,\n'.length) > constants.MAX_STRING_LENGTH);
    const deep = `${'['.repeat(DEPTH)}${Array(ZEROS).fill(0).join(',')}${']'.repeat(DEPTH)}`;
    const text = `{"@graph":[{"type":"software_Package","spdxId":"urn:deep","name":"a","deep":${deep}}]}`;
    const initial = parseDocument(text);
    const input = { now: new Date(0), version: '0.0.0', renames: new Map() };
    assert.equal(withNewCreationInfo(initial, parseDocument(text), input), null);
    assert.notEqual(withNewCreationInfo(initial, setProperty(initial, 0, 'name', 'b'), input), null);
  });

  it('writes the document that was read byte for byte, and an edited one with new creation information from this tool', async () => {
    const { click, edit, settle, picks, dialog, find, mounted } = open('/work/report.html', 'file:', (name) => name);
    const notice = find('[data-role="export-notice"]');
    click('header button[data-role="export-as"]');
    await settle();
    dialog.close();
    assert.equal(JSON.stringify(await embedded(picks[0]?.written), null, 2), JSON.stringify(JSON.parse(SOURCE), null, 2));
    assert.equal(notice.hidden, true);

    edit('2.0');
    const held = JSON.stringify(mounted.getDocument().root);
    click('header button[data-role="export-as"]');
    await settle();
    dialog.close();
    const graph = (await embedded(picks[1]?.written))['@graph'];
    const document = byId(graph, 'urn:doc.edited');
    assert.ok(document);
    assert.equal(byId(graph, 'urn:doc'), undefined);
    assert.deepEqual(document['verifiedUsing'], [{ type: 'Hash', algorithm: 'sha256', hashValue: 'cd' }]);
    const info = byId(graph, String(document['creationInfo']));
    assert.equal(info?.['created'], '2027-01-02T03:04:05Z');
    assert.equal(info?.['specVersion'], '3.0.1');
    assert.equal(info?.['comment'], `Edited with spdx3tohtml ${packageJson.version}. Original document: urn:doc`);
    const tools = (info?.['createdUsing'] as string[]).map((id) => byId(graph, id));
    assert.deepEqual(tools.map((tool) => tool?.['type']), ['Tool']);
    assert.equal(String(tools[0]?.['name']), `spdx3tohtml ${packageJson.version}`);
    assert.deepEqual((info?.['createdBy'] as string[]).map((id) => byId(graph, id)?.['type']), ['SoftwareAgent']);
    const pkg = byId(graph, 'urn:p');
    assert.equal(pkg?.['creationInfo'], '_:info');
    assert.equal(pkg?.['software_packageVersion'], '2.0');
    assert.deepEqual(pkg?.['verifiedUsing'], [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }]);
    assert.equal(JSON.stringify(mounted.getDocument().root), held);
    assert.equal(notice.hidden, false);
    assert.match(notice.textContent ?? '', /The file is an edited document with a new CreationInfo, which spdx3tohtml created during the export\. The document identifier is now urn:doc\.edited\. The hashes and each PackageVerificationCode are written as they were read, and may no longer match the edited content\. The command spdx3tohtml rehash /);
    click('button[data-lang="ja"]');
    assert.match(notice.textContent ?? '', /ファイルは編集済みの文書です。.*urn:doc\.edited.*ハッシュと PackageVerificationCode は.*rehash/);
    click('button[data-lang="en"]');
    click('button[data-role="export-notice-close"]');
    assert.equal(notice.hidden, true);
  });

  it('writes the original again after Undo brings the document back, and the new identifier again after Redo', async () => {
    const { click, edit, settle, picks, dialog, find } = open('/work/report.html', 'file:', (name) => name);
    const exportFile = async (): Promise<string> => {
      click('header button[data-role="export-as"]');
      await settle();
      dialog.close();
      return picks.at(-1)?.written ?? '';
    };
    const original = await exportFile();
    edit('2.0');
    const changed = await exportFile();
    assert.notEqual(changed, original);
    assert.equal(find('[data-role="export-notice"]').hidden, false);
    click('button[data-role="undo"]');
    assert.equal(await exportFile(), original);
    assert.equal(find('[data-role="export-notice"]').hidden, true);
    click('button[data-role="redo"]');
    assert.equal(await exportFile(), changed);
    assert.ok((await embedded(picks.at(-1)?.written))['@graph'].some((obj) => obj['spdxId'] === 'urn:doc.edited'));
  });

  it('hides the notice while Undo shows the document from before the export, and shows it again on Redo', async () => {
    const { click, edit, settle, dialog, find } = open('/work/report.html', 'file:', (name) => name);
    edit('2.0');
    click('header button[data-role="export-as"]');
    await settle();
    dialog.close();
    assert.equal(find('[data-role="export-notice"]').hidden, false);
    click('button[data-role="undo"]');
    assert.equal(find('[data-role="not-exported"]').hidden, false);
    assert.equal(find('[data-role="export-notice"]').hidden, true);
    click('button[data-role="redo"]');
    assert.equal(find('[data-role="not-exported"]').hidden, true);
    assert.equal(find('[data-role="export-notice"]').hidden, false);
  });

  it('drops the notice with the next edit, also when Undo takes that edit back', async () => {
    const { click, edit, settle, dialog, find } = open('/work/report.html', 'file:', (name) => name);
    edit('2.0');
    click('header button[data-role="export-as"]');
    await settle();
    dialog.close();
    edit('3.0');
    click('button[data-role="undo"]');
    assert.equal(find('[data-role="not-exported"]').hidden, true);
    assert.equal(find('[data-role="export-notice"]').hidden, true);
  });

  it('writes a new CreationInfo and identifier for an edited document in Export JSON-LD and Export HTML too, and leaves an unedited one as it was read', async () => {
    const page = open('/work/report.html', 'file:');
    const blobs: Blob[] = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob: Blob): string => {
      blobs.push(blob);
      return 'blob:test';
    };
    const seen = downloads(globalThis.document);
    try {
      page.click('header button[data-role="export-json"]');
      page.edit('2.0');
      page.click('header button[data-role="export-json"]');
      page.click('header button[data-role="export-html"]');
      await compressionsSettled();
      assert.equal(page.find('[data-role="export-notice"]').hidden, false);
    } finally {
      URL.createObjectURL = create;
      seen.restore();
    }
    return Promise.all(blobs.map((blob) => blob.text())).then(async ([plain, json, html]) => {
      assert.equal(plain, `${JSON.stringify(JSON.parse(SOURCE), null, 2)}\n`);
      const exported = JSON.parse(json ?? '') as { '@graph': Record<string, unknown>[] };
      assert.ok(byId(exported['@graph'], 'urn:doc.edited'));
      assert.equal(exported['@graph'].length, 7);
      assert.ok(byId((await embedded(html))['@graph'], 'urn:doc.edited'));
    });
  });

  it('opens the exported page with the edit, the language and no Not exported mark, and exports it again with the next identifier', async () => {
    const first = open('/work/report.html', 'file:', (name) => name);
    first.click('button[data-lang="ja"]');
    first.edit('2.0');
    first.click('header button[data-role="export-as"]');
    await first.settle();
    const page = first.picks.at(-1)?.written ?? '';
    assert.match(page, /<html lang="ja">/);
    const second = open('/work/report.edited.html', 'file:', (name) => name, undefined, JSON.stringify(await embedded(page)));
    assert.equal(second.find('[data-role="not-exported"]').hidden, true);
    assert.equal(byId(second.mounted.getDocument().root['@graph'] as Record<string, unknown>[], 'urn:p')?.['software_packageVersion'], '2.0');
    second.edit('3.0');
    second.click('header button[data-role="export-as"]');
    await second.settle();
    const graph = (await embedded(second.picks.at(-1)?.written))['@graph'];
    assert.ok(byId(graph, 'urn:doc.edited-2'));
    assert.equal(byId(graph, 'urn:doc.edited'), undefined);
    assert.equal(byId(graph, 'urn:p')?.['software_packageVersion'], '3.0');
  });

  it('gives an element created in a document that has no SpdxDocument new creation information, and says that the identifier does not change', async () => {
    const source = sourceWith((items) => { items.splice(items.findIndex((obj) => obj['type'] === 'SpdxDocument'), 1); });
    const { click, settle, picks, find } = open('/work/report.html', 'file:', (name) => name, undefined, JSON.stringify(source));
    click('button[data-role="mode-edit"]');
    click('[data-role="palette-type"][data-type="software_File"]');
    click('header button[data-role="export-as"]');
    await settle();
    const graph = (await embedded(picks[0]?.written))['@graph'];
    const file = graph.find((obj) => obj['type'] === 'software_File');
    const info = byId(graph, String(file?.['creationInfo']));
    assert.equal(info?.['created'], '2027-01-02T03:04:05Z');
    assert.deepEqual(['urn:ann', 'urn:p'].map((id) => byId(graph, id)?.['creationInfo']), ['_:info', '_:info']);
    const written = parseDocument(JSON.stringify(await embedded(picks[0]?.written)));
    assert.deepEqual([...validateDocument(written), ...checkModelConformance(written)], []);
    assert.match(find('[data-role="export-notice"]').textContent ?? '', /with a new CreationInfo, which spdx3tohtml created during the export\. The document has no SpdxDocument element, so its identifier does not change, and only the elements created in this page refer to the new CreationInfo\./);
  });

  it('keeps the edit of a document that has no SpdxDocument, and adds no creation information, agent or tool to it', async () => {
    const source = sourceWith((items) => { items.splice(items.findIndex((obj) => obj['type'] === 'SpdxDocument'), 1); });
    const { root, notice } = await exported(source);
    const graph = root['@graph'];
    assert.equal(byId(graph, 'urn:p')?.['software_packageVersion'], '2.0');
    const ids = (items: Record<string, unknown>[]): unknown[] => items.map((obj) => obj['spdxId'] ?? obj['@id']);
    assert.deepEqual(ids(graph), ids(source['@graph']));
    assert.match(notice, /^The file is an edited document\. It has no SpdxDocument element and no element created in this page, so its identifier and its CreationInfo do not change\./);
  });

  it('gives an SpdxDocument without spdxId new creation information and leaves it without an identifier', async () => {
    const { root, notice } = await exported(sourceWith((items) => { delete byId(items, 'urn:doc')?.['spdxId']; }));
    const graph = root['@graph'];
    const document = graph.find((obj) => obj['type'] === 'SpdxDocument');
    assert.equal(document?.['spdxId'], undefined);
    assert.equal(byId(graph, String(document?.['creationInfo']))?.['created'], '2027-01-02T03:04:05Z');
    assert.match(notice, /which spdx3tohtml created during the export\. The SpdxDocument element has no spdxId, so the document identifier does not change\./);
  });

  it('points an element that was created in the page at the new creation information', async () => {
    const { click, find, settle, picks, dialog, view, mounted } = open('/work/report.html', 'file:', (name) => name);
    click('button[data-role="mode-edit"]');
    const create = find('button[data-role="create-element"]');
    const type = create.closest('dialog')?.querySelector('input');
    assert.ok(type);
    type.value = 'software_File';
    create.dispatchEvent(new view.Event('click', { bubbles: true }));
    const made = mounted.getDocument().root['@graph'];
    assert.ok(Array.isArray(made));
    const file = made.at(-1) as Record<string, unknown>;
    assert.equal(file['type'], 'software_File');
    assert.equal(file['creationInfo'], '_:info');
    click('header button[data-role="export-as"]');
    await settle();
    dialog.close();
    const graph = (await embedded(picks[0]?.written))['@graph'];
    const exported = byId(graph, String(file['spdxId']));
    assert.equal(exported?.['creationInfo'], byId(graph, 'urn:doc.edited')?.['creationInfo']);
    assert.notEqual(exported?.['creationInfo'], '_:info');
    assert.equal(byId(graph, 'urn:p')?.['creationInfo'], '_:info');
  });

  it('writes the other root keys back in the order that was read, also a key before @context', async () => {
    const { '@context': context, '@graph': graph } = sourceWith();
    const { root } = await exported({ 'x-first': 1, '@context': context, note: { b: 1, a: 2 }, '@graph': graph, 'x-last': [3] });
    assert.deepEqual(Object.keys(root), ['x-first', '@context', 'note', '@graph', 'x-last']);
    assert.deepEqual(Object.keys(root['note'] as object), ['b', 'a']);
    assert.deepEqual(root['x-last'], [3]);
  });

  it('lists the agent and the tool of the export in the element list of the exported SpdxDocument', async () => {
    const graph = (await exported(sourceWith((items) => { (byId(items, 'urn:doc') ?? {})['element'] = ['urn:p']; }))).root['@graph'];
    const added = graph.filter((obj) => obj['type'] === 'SoftwareAgent' || obj['type'] === 'Tool').map((obj) => obj['spdxId']);
    assert.equal(added.length, 2);
    assert.deepEqual(byId(graph, 'urn:doc.edited')?.['element'], ['urn:p', ...added]);
  });

  it('starts no element list in an SpdxDocument that has none when a palette class is created and exported', async () => {
    const { click, settle, picks } = open('/work/report.html', 'file:', (name) => name);
    click('button[data-role="mode-edit"]');
    click('[data-role="palette-type"][data-type="software_File"]');
    click('header button[data-role="export-as"]');
    await settle();
    const unlisted = (await embedded(picks[0]?.written))['@graph'];
    assert.ok(unlisted.some((obj) => obj['type'] === 'software_File'));
    const holder = byId(unlisted, 'urn:doc.edited');
    assert.ok(holder);
    assert.equal(Object.hasOwn(holder, 'element'), false);
  });

  it('maps each new reference to another document once in the import list, and no element of the document, no individual, no term of the specification, no blank, no placeholder and no text', async () => {
    const old = 'https://other.example/old';
    const supplied = sourceWith((graph) => {
      Object.assign(byId(graph, 'urn:p') ?? {}, { suppliedBy: 'urn:ann', originatedBy: [old] });
      graph.push({ type: 'Person', '@id': 'urn:at', creationInfo: '_:info', name: 'At' });
    });
    const [outside, fresh] = ['https://other.example/x', 'https://other.example/new'];
    const inline = { type: 'Person', spdxId: 'urn:inline', name: 'In' };
    const textUrl = 'https://other.example/version';
    const unmapped = {
      'an element of the document': ['urn:ann'],
      'an element written inline': ['urn:inline'],
      'an element with @id only': ['urn:at'],
      'an individual': ['NoAssertionElement', 'NoneElement', 'SpdxOrganization', 'expandedlicensing_NoAssertionLicense', 'expandedlicensing_NoneLicense'],
      'a term of the specification': ['https://spdx.org/rdf/3.0.1/terms/Core/NoneElement'],
      'a blank': [' '],
      'a blank node': ['_:b0'],
      'a placeholder': ['urn:spdx:spdx3tohtml:todo', 'urn:spdx:spdx3tohtml:todo:2'],
      'an identifier that the property held before': [old],
    };
    const { root } = await exported(supplied, [
      ['suppliedBy', outside],
      ['suppliedBy', 'urn:ann'],
      ['suppliedBy', outside],
      ['software_packageVersion', textUrl],
      ['originatedBy', JSON.stringify([inline, ...Object.values(unmapped).flat(), fresh, fresh])],
    ]);
    const imports = byId(root['@graph'], 'urn:doc.edited')?.['import'];
    const mapped = Array.isArray(imports) ? imports.map((map: Record<string, unknown>) => map['externalSpdxId']) : [];
    for (const [kind, ids] of Object.entries({ ...unmapped, 'a URL in a text property': [textUrl] })) {
      assert.deepEqual(ids.filter((id) => mapped.includes(id)), [], `${kind} got an ExternalMap`);
    }
    assert.deepEqual(imports, [outside, fresh].map((id) => ({ type: 'ExternalMap', externalSpdxId: id })), 'one ExternalMap for the supplier set twice and one for the identifier listed twice');
  });

  it('writes the creation information, the agent and the tool of the export, renames the SpdxDocument and the Sbom everywhere else, and stays valid', async () => {
    const source = sourceWith((graph) => {
      (byId(graph, 'urn:doc') ?? {})['rootElement'] = ['urn:sbom'];
      graph.push(
        { type: 'software_Sbom', spdxId: 'urn:sbom', creationInfo: '_:info', rootElement: ['urn:p'], element: ['urn:p'] },
        { type: 'Relationship', spdxId: 'urn:r', creationInfo: '_:info', from: 'urn:doc', relationshipType: 'describes', to: ['urn:sbom', 'urn:p'] },
        { type: 'Annotation', spdxId: 'urn:note', creationInfo: '_:info', annotationType: 'review', subject: 'urn:doc', statement: 'See urn:doc for details' },
      );
    });
    const { root } = await exported(source);
    const graph = root['@graph'];
    assert.deepEqual(byId(graph, '_:spdx3tohtmlCreationInfo'), {
      type: 'CreationInfo',
      '@id': '_:spdx3tohtmlCreationInfo',
      created: '2027-01-02T03:04:05Z',
      createdBy: ['urn:doc.edited-spdx3tohtml-agent'],
      createdUsing: ['urn:doc.edited-spdx3tohtml-tool'],
      specVersion: '3.0.1',
      comment: `Edited with spdx3tohtml ${packageJson.version}. Original document: urn:doc`,
    });
    assert.deepEqual(byId(graph, 'urn:doc.edited-spdx3tohtml-agent'), { type: 'SoftwareAgent', spdxId: 'urn:doc.edited-spdx3tohtml-agent', creationInfo: '_:spdx3tohtmlCreationInfo', name: 'spdx3tohtml' });
    assert.deepEqual(byId(graph, 'urn:doc.edited-spdx3tohtml-tool'), { type: 'Tool', spdxId: 'urn:doc.edited-spdx3tohtml-tool', creationInfo: '_:spdx3tohtmlCreationInfo', name: `spdx3tohtml ${packageJson.version}` });
    assert.deepEqual(byId(graph, '_:info'), byId(source['@graph'], '_:info'));
    assert.deepEqual(['urn:ann', 'urn:sbom.edited', 'urn:p', 'urn:r', 'urn:note'].map((id) => byId(graph, id)?.['creationInfo']), Array(5).fill('_:info'));
    assert.deepEqual(byId(graph, 'urn:doc.edited')?.['rootElement'], ['urn:sbom.edited']);
    assert.deepEqual([byId(graph, 'urn:r')?.['from'], byId(graph, 'urn:r')?.['to']], ['urn:doc.edited', ['urn:sbom.edited', 'urn:p']]);
    assert.deepEqual([byId(graph, 'urn:note')?.['subject'], byId(graph, 'urn:note')?.['statement']], ['urn:doc.edited', 'See urn:doc for details']);
    assert.deepEqual([byId(graph, 'urn:doc'), byId(graph, 'urn:sbom')], [undefined, undefined]);
    const written = parseDocument(JSON.stringify(root));
    assert.deepEqual([...validateDocument(written), ...checkModelConformance(written)], []);
  });

  it('takes the next number for a document that is already an edited one, and steps over an identifier that is taken', async () => {
    const graph = (await exported(sourceWith((items) => {
      (byId(items, 'urn:doc') ?? {})['spdxId'] = 'urn:doc.edited';
      items.push(
        { type: 'software_Sbom', spdxId: 'urn:sbom.edited-4', creationInfo: '_:info', rootElement: ['urn:p'] },
        { type: 'software_Package', spdxId: 'urn:doc.edited-2', creationInfo: '_:info', name: 'in the way' },
        { type: 'CreationInfo', '@id': '_:spdx3tohtmlCreationInfo', created: '2026-06-01T00:00:00Z', createdBy: ['urn:ann'], specVersion: '3.0.1' },
      );
    }))).root['@graph'];
    assert.equal(byId(graph, 'urn:doc.edited-3')?.['creationInfo'], '_:spdx3tohtmlCreationInfo-2');
    assert.ok(byId(graph, 'urn:sbom.edited-5'));
    assert.match(String(byId(graph, '_:spdx3tohtmlCreationInfo-2')?.['comment']), /Original document: urn:doc\.edited$/);
    const ids = graph.map((obj) => obj['spdxId'] ?? obj['@id']);
    assert.equal(new Set(ids).size, ids.length);
  });

  it('moves every reference to an element renamed in the details panel, keeps its creation information, and counts the moved references', async () => {
    const { root, notice } = await exported(sourceWith((graph) => {
      (byId(graph, 'urn:ann') ?? {})['comment'] = 'urn:p';
      graph.push(
        { type: 'Relationship', spdxId: 'urn:r', creationInfo: '_:info', from: 'urn:ann', relationshipType: 'other', to: ['urn:p'] },
        { type: 'Annotation', spdxId: 'urn:note', creationInfo: '_:info', annotationType: 'review', subject: 'urn:p', statement: 'ok' },
      );
    }), [['spdxId', 'urn:q']]);
    const graph = root['@graph'];
    assert.equal(byId(graph, 'urn:q')?.['creationInfo'], '_:info');
    assert.deepEqual([byId(graph, 'urn:doc.edited')?.['rootElement'], byId(graph, 'urn:r')?.['to'], byId(graph, 'urn:note')?.['subject']], [['urn:q'], ['urn:q'], 'urn:q']);
    assert.equal(byId(graph, 'urn:ann')?.['comment'], 'urn:p');
    assert.match(notice, /References updated to a changed spdxId or @id: 3\./);
  });

  it('moves every reference to an element whose @id changed in the details panel', async () => {
    const { root } = await exported(sourceWith((graph) => {
      const pkg = byId(graph, 'urn:p') ?? {};
      delete pkg['spdxId'];
      pkg['@id'] = 'urn:p';
      graph.push({ type: 'Relationship', spdxId: 'urn:r', creationInfo: '_:info', from: 'urn:ann', relationshipType: 'other', to: ['urn:p'] });
    }), [['@id', 'urn:q']]);
    const graph = root['@graph'];
    assert.deepEqual([byId(graph, 'urn:doc.edited')?.['rootElement'], byId(graph, 'urn:r')?.['to']], [['urn:q'], ['urn:q']]);
  });

  it('points every element at a CreationInfo whose @id changed', () => {
    const read = parseDocument(SOURCE);
    const { document, renames } = renameElement(read, graphOf(read).findIndex((obj) => obj['@id'] === '_:info'), '@id', '_:mine', new Map());
    const graph = graphOf(withNewCreationInfo(read, document, { now: new Date('2027-01-02T03:04:05Z'), version: '1.0.0', renames })?.document ?? document);
    assert.deepEqual(['urn:ann', 'urn:p'].map((id) => byId(graph, id)?.['creationInfo']), ['_:mine', '_:mine']);
  });

  it('leaves a value that equals the identifier of the SpdxDocument as it is when the export renames the document', async () => {
    const graph = (await exported(sourceWith((items) => {
      Object.assign(byId(items, 'urn:ann') ?? {}, { name: 'urn:doc', externalRef: [{ type: 'ExternalRef', externalRefType: 'other', locator: ['urn:doc'] }] });
      (byId(items, 'urn:p') ?? {})['software_homePage'] = 'urn:doc';
    }))).root['@graph'];
    assert.ok(byId(graph, 'urn:doc.edited'));
    assert.deepEqual([byId(graph, 'urn:ann')?.['name'], byId(graph, 'urn:ann')?.['externalRef'], byId(graph, 'urn:p')?.['software_homePage']], ['urn:doc', [{ type: 'ExternalRef', externalRefType: 'other', locator: ['urn:doc'] }], 'urn:doc']);
  });

  it('asks for spdx3tohtml rehash when only a package holds a verification code', async () => {
    const { notice } = await exported(sourceWith((graph) => {
      delete byId(graph, 'urn:doc')?.['verifiedUsing'];
      (byId(graph, 'urn:p') ?? {})['verifiedUsing'] = [{ type: 'PackageVerificationCode', algorithm: 'sha1', hashValue: 'ef'.repeat(20) }];
    }));
    assert.match(notice, /rehash/);
  });

  it('writes the document that was read under the plain name when an edit is typed back', async () => {
    const { edit, click, settle, picks } = open('/work/report.html', 'file:', (name) => name);
    edit('2.0');
    edit('1.0');
    click('header button[data-role="export-as"]');
    await settle();
    assert.deepEqual(picks.map((pick) => pick.proposed), ['report.html']);
    assert.equal(JSON.stringify(await embedded(picks[0]?.written)), JSON.stringify(JSON.parse(SOURCE)));
  });

  it('gives a document with no CreationInfo a new one with specVersion 3.0.1, and says nothing of hashes', async () => {
    const { root, notice } = await exported({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [{ type: 'SpdxDocument', spdxId: 'urn:doc', name: 'doc' }, { type: 'software_Package', spdxId: 'urn:p', name: 'pkg', software_packageVersion: '1.0' }] });
    assert.equal(byId(root['@graph'], 'urn:doc.edited')?.['creationInfo'], '_:spdx3tohtmlCreationInfo');
    assert.equal(byId(root['@graph'], '_:spdx3tohtmlCreationInfo')?.['specVersion'], '3.0.1');
    assert.doesNotMatch(notice, /hashes/);
  });

  it('frees the address of the downloaded data later, not at the click that starts the download', (t) => {
    const page = open('/work/report.html', 'file:');
    const freed: string[] = [];
    t.mock.method(URL, 'createObjectURL', () => 'blob:test');
    t.mock.method(URL, 'revokeObjectURL', (url: string) => void freed.push(url));
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const seen = downloads(globalThis.document);
    try {
      page.click('header button[data-role="export-json"]');
    } finally {
      seen.restore();
    }
    assert.equal(seen.names.length, 1);
    assert.deepEqual(freed, []);
    t.mock.timers.tick(60_000);
    assert.deepEqual(freed, ['blob:test']);
  });
});

describe('the name of a download', () => {
  async function namesFor(title: string): Promise<string[]> {
    const page = open('/work/report.html', 'file:', undefined, title);
    const create = URL.createObjectURL;
    URL.createObjectURL = (): string => 'blob:test';
    const seen = downloads(globalThis.document);
    try {
      page.click('header button[data-role="export-json"]');
      page.click('header button[data-role="export-html"]');
      await compressionsSettled();
      return seen.names.map((name) => decodeURIComponent(name));
    } finally {
      URL.createObjectURL = create;
      seen.restore();
    }
  }

  it('turns each run of disallowed characters in the title into one hyphen', async () => {
    assert.deepEqual(await namesFor('My  Report: v1/2'), ['My-Report-v1-2.json', 'My-Report-v1-2.html']);
    assert.deepEqual(await namesFor('a.b_c-d'), ['a.b_c-d.json', 'a.b_c-d.html']);
    assert.deepEqual(await namesFor('レポート 2026'), ['レポート-2026.json', 'レポート-2026.html']);
  });

  it('strips a leading or trailing hyphen or dot', async () => {
    assert.deepEqual(await namesFor('..-name-..'), ['name.json', 'name.html']);
    assert.deepEqual(await namesFor('  name  '), ['name.json', 'name.html']);
    assert.deepEqual(await namesFor('a. b'), ['a.-b.json', 'a.-b.html']);
  });

  it('cuts the name to 80 characters', async () => {
    const stem = 'a'.repeat(80);
    assert.deepEqual(await namesFor('a'.repeat(100)), [`${stem}.json`, `${stem}.html`]);
    const exact = 'b'.repeat(80);
    assert.deepEqual(await namesFor(exact), [`${exact}.json`, `${exact}.html`]);
  });

  it('falls back to spdx3tohtml when nothing is left', async () => {
    assert.deepEqual(await namesFor('***'), ['spdx3tohtml.json', 'spdx3tohtml.html']);
    assert.deepEqual(await namesFor(''), ['spdx3tohtml.json', 'spdx3tohtml.html']);
    assert.deepEqual(await namesFor('-.-'), ['spdx3tohtml.json', 'spdx3tohtml.html']);
  });
});

describe('Export as', () => {
  it('shows the button as a toolbar icon that is always enabled, with or without a save picker', () => {
    for (const choose of [undefined, (name: string) => name]) {
      const { find, click } = open('/work/report.html', 'file:', choose);
      const button = find<HTMLButtonElement>('header button[data-role="export-as"]');
      assert.equal(button.disabled, false);
      assert.equal(button.hasAttribute('aria-disabled'), false);
      assert.ok(button.querySelector('svg.icon path'));
      assert.equal(button.getAttribute('aria-label'), 'Export as (Ctrl+S): choose a file and export this page with its edits');
      assert.equal(button.title, button.getAttribute('aria-label'));
      click('button[data-lang="ja"]');
      assert.match(button.getAttribute('aria-label') ?? '', /^名前を付けてエクスポート \(Ctrl\+S\)/);
      assert.ok(find('header button[data-role="export-json"]'));
      assert.ok(find('header button[data-role="export-html"]'));
    }
  });

  it('opens the picker every time with the name of the open file, and with .edited once the document is edited', async () => {
    const { click, edit, settle, picks, dialog } = open('/work/My%20report.html', 'file:', (name) => name);
    click('header button[data-role="export-as"]');
    await settle();
    assert.deepEqual(picks.map((pick) => pick.proposed), ['My report.html']);
    assert.match(picks[0]?.written ?? '', /^<!doctype html>/i);
    assert.match(await embeddedJson(picks[0]?.written ?? ''), /"software_packageVersion": ?"1\.0"/);
    dialog.close();
    edit('2.0');
    click('header button[data-role="export-as"]');
    await settle();
    dialog.close();
    click('header button[data-role="export-as"]');
    await settle();
    assert.deepEqual(picks.map((pick) => pick.proposed), ['My report.html', 'My report.edited.html', 'My report.edited.html']);
    assert.match(await embeddedJson(picks[2]?.written ?? ''), /"software_packageVersion": ?"2\.0"/);
  });

  it('takes the next number from a file that is already an edited one, and the title where the location names no HTML file', async () => {
    const numbered = open('/work/report.edited-2.html', 'file:', (name) => name);
    numbered.edit('2.0');
    numbered.click('header button[data-role="export-as"]');
    await numbered.settle();
    assert.deepEqual(numbered.picks.map((pick) => pick.proposed), ['report.edited-3.html']);
    const served = open('/', 'http:', (name) => name);
    served.edit('2.0');
    served.click('header button[data-role="export-as"]');
    await served.settle();
    assert.deepEqual(served.picks.map((pick) => pick.proposed), ['spdx3tohtml.edited.html']);
  });

  it('proposes for an edited document the stem of the open file with .edited or its next number', async () => {
    for (const [pathname, proposed] of [
      ['/work/100%.html', '100%.edited.html'],
      ['/work/page.HTM', 'page.edited.html'],
      ['/work/My%20SBOM.edited.html', 'My SBOM.edited-2.html'],
      ['/work/yocto-like-sample.en.html', 'yocto-like-sample.en.edited.html'],
      ['/work/edited.html', 'edited.edited.html'],
      ['/work/report.edited.final.html', 'report.edited.final.edited.html'],
      ['/work/report.edited-9.html', 'report.edited-10.html'],
      ['/work/report.edited-0.html', 'report.edited-2.html'],
      ['/work/data.json', 'spdx3tohtml.edited.html'],
      ['/work/.html', 'spdx3tohtml.edited.html'],
    ] as const) {
      const page = open(pathname, 'file:', (name) => name);
      page.edit('2.0');
      page.click('header button[data-role="export-as"]');
      await page.settle();
      assert.deepEqual(page.picks.map((pick) => pick.proposed), [proposed], pathname);
    }
  });

  it('goes back to the plain name when Undo brings back the document that was read', async () => {
    const { click, edit, settle, picks, dialog } = open('/work/report.html', 'file:', (name) => name);
    edit('2.0');
    click('button[data-role="undo"]');
    click('header button[data-role="export-as"]');
    await settle();
    dialog.close();
    click('button[data-role="redo"]');
    click('header button[data-role="export-as"]');
    await settle();
    assert.deepEqual(picks.map((pick) => pick.proposed), ['report.html', 'report.edited.html']);
  });

  it('runs on Ctrl+S and on Command+S in the place of the save of the browser, and not on a plain s', async () => {
    const { key, settle, picks, dialog } = open('/work/report.html', 'file:', (name) => name);
    assert.equal(key('s').defaultPrevented, false);
    await settle();
    assert.equal(picks.length, 0);
    assert.equal(key('s', { ctrlKey: true }).defaultPrevented, true);
    await settle();
    assert.equal(picks.length, 1);
    assert.equal(dialog.hasAttribute('open'), true);
    assert.equal(key('S', { metaKey: true }).defaultPrevented, true);
    await settle();
    assert.equal(picks.length, 1);
    dialog.close();
    key('S', { metaKey: true });
    await settle();
    assert.equal(picks.length, 2);
  });

  it('exports nothing and asks nothing when the person cancels the picker', async () => {
    const { click, edit, settle, picks, dialog, find } = open('/work/report.html', 'file:', () => null);
    edit('2.0');
    click('header button[data-role="export-as"]');
    await settle();
    assert.equal(picks.length, 1);
    assert.equal(dialog.hasAttribute('open'), false);
    assert.equal(find('[data-role="not-exported"]').hidden, false);
  });

  it('says why it exported nothing, keeps the mark, and says it no longer after an export that works', async () => {
    const { click, edit, settle, dialog, find } = open('/work/report.html', 'file:');
    const seen = downloads(globalThis.document), { CompressionStream: packs, Blob: blobs } = globalThis;
    const broken = class { constructor() { throw new RangeError('Out of space'); } };
    const failing = async (kind: string): Promise<string> => {
      Object.assign(globalThis, kind === 'export-json' ? { Blob: broken } : { CompressionStream: broken });
      try {
        click(`header button[data-role="${kind}"]`);
        await settle();
      } finally {
        Object.assign(globalThis, { CompressionStream: packs, Blob: blobs });
      }
      return notice(find) ?? '';
    };
    try {
      edit('2.0');
      for (const [kind, name] of [['export-json', 'spdx3tohtml.json'], ['export-html', 'spdx3tohtml.html'], ['export-as', 'report.edited.html']] as const) {
        assert.equal(await failing(kind), `Nothing was exported to ${name}, because of an error: Out of space.`);
        assert.equal(find('[data-role="export-notice"]').hidden, false);
        assert.equal(find('button[data-role="export-notice-received"]').hidden, true);
        assert.equal(find('[data-role="not-exported"]').hidden, false);
      }
      assert.deepEqual(seen.names, []);
      assert.equal(dialog.hasAttribute('open'), false);
      click('button[data-lang="ja"]');
      assert.equal(notice(find), 'エラーのため、report.edited.html には何もエクスポートしていません: Out of space。');
      click('button[data-lang="en"]');
      click('header button[data-role="export-json"]');
      await settle();
      assert.doesNotMatch(notice(find) ?? '', /error/);
      assert.equal(find('[data-role="not-exported"]').hidden, true);
    } finally {
      seen.restore();
    }
  });

  it('says that the chosen file could not be written when it downloads instead', async () => {
    const { click, edit, settle, dialog, find } = open('/work/report.html', 'file:', (name) => name, undefined, undefined, false, () => Promise.reject(new Error('The disk is full')));
    const seen = downloads(globalThis.document);
    try {
      edit('2.0');
      click('header button[data-role="export-as"]');
      await settle();
      assert.deepEqual(seen.names, ['report.edited.html']);
      assert.match(notice(find) ?? '', /^mine\.html could not be written, because of an error: The disk is full\. The browser was asked to download the page instead\./);
      assert.equal(dialog.dataset['kind'], 'other');
    } finally {
      seen.restore();
    }
  });

  it('says that the chosen file could not be written also after an edit during the export', async () => {
    let refuse = (_error: Error): void => {};
    const { click, edit, settle, find } = open('/work/report.html', 'file:', (name) => name, undefined, undefined, false, () => new Promise((_, reject) => { refuse = reject; }));
    const seen = downloads(globalThis.document);
    try {
      edit('2.0');
      click('header button[data-role="export-as"]');
      await settle();
      edit('3.0');
      refuse(new Error('The disk is full.'));
      await settle();
      assert.equal(notice(find), 'mine.html could not be written, because of an error: The disk is full. The browser was asked to download the page instead.');
      assert.equal(find('[data-role="not-exported"]').hidden, false);
    } finally {
      seen.restore();
    }
  });

  it('keeps the button for the file of an earlier export when a later export fails', async () => {
    const { click, edit, settle, find } = open('/work/report.html', 'file:', undefined, undefined, undefined, true);
    const seen = downloads(globalThis.document), { CompressionStream: packs } = globalThis;
    try {
      edit('2.0');
      click('header button[data-role="export-json"]');
      await settle();
      Object.assign(globalThis, { CompressionStream: class { constructor() { throw new RangeError('Out of space'); } } });
      click('header button[data-role="export-html"]');
      await settle();
      assert.match(notice(find) ?? '', /^Nothing was exported to spdx3tohtml\.html, .* The browser was asked to download spdx3tohtml\.json/);
      click('button[data-role="export-notice-received"]');
      assert.equal(find('[data-role="not-exported"]').hidden, true);
      assert.doesNotMatch(notice(find) ?? '', /Nothing was exported/);
    } finally {
      Object.assign(globalThis, { CompressionStream: packs });
      seen.restore();
    }
  });

  it('downloads under the same proposed name where the browser has no save picker', async () => {
    const { click, edit, key, settle, dialog, opened, reloads } = open('/work/report.html', 'file:');
    const seen = downloads(globalThis.document);
    try {
      click('header button[data-role="export-as"]');
      await settle();
      dialog.close();
      edit('2.0');
      key('s', { ctrlKey: true });
      await settle();
      assert.deepEqual(seen.names, ['report.html', 'report.edited.html']);
      assert.equal(dialog.dataset['kind'], 'other');
      click('button[data-role="exported-open"]');
      assert.equal(opened.length, 1);
      assert.equal(reloads(), 0);
    } finally {
      seen.restore();
    }
  });

  it('asks after an export under another name whether to open the file, and opens what was exported in a new tab', async () => {
    const { click, edit, settle, dialog, find, opened, reloads } = open('/work/report.html', 'file:', (name) => name);
    edit('2.0');
    assert.equal(find('[data-role="not-exported"]').hidden, false);
    click('header button[data-role="export-as"]');
    await settle();
    assert.equal(dialog.hasAttribute('open'), true);
    assert.equal(dialog.dataset['kind'], 'other');
    assert.equal(find('[data-role="exported-text"]').textContent, 'Exported as report.edited.html. Open the exported file?');
    assert.equal(find('button[data-role="exported-open"]').textContent, 'Open');
    assert.equal(find('button[data-role="exported-open"]').className, 'action');
    assert.equal(find('button[data-role="exported-decline"]').textContent, 'Do not open');
    assert.equal(find('[data-role="not-exported"]').hidden, true);
    click('button[data-lang="ja"]');
    assert.equal(find('[data-role="exported-text"]').textContent, 'report.edited.html としてエクスポートしました。エクスポートしたファイルを開きますか？');
    click('button[data-lang="en"]');
    click('button[data-role="exported-decline"]');
    assert.equal(dialog.hasAttribute('open'), false);
    assert.deepEqual(opened, []);
    click('header button[data-role="export-as"]');
    await settle();
    click('button[data-role="exported-open"]');
    assert.equal(dialog.hasAttribute('open'), false);
    assert.equal(opened.length, 1);
    assert.match(opened[0] ?? '', /^blob:/);
    assert.equal(reloads(), 0);
  });

  it('presses for reopening after an export over the open file, and reads a local file again from the disk', async () => {
    const { click, edit, settle, dialog, find, opened, reloads } = open('/work/report.html', 'file:', () => 'report.html');
    edit('2.0');
    click('header button[data-role="export-as"]');
    await settle();
    assert.equal(dialog.dataset['kind'], 'same');
    assert.match(find('[data-role="exported-text"]').textContent ?? '', /^Exported over report\.html, the file that is open\. Reopen it/);
    assert.equal(find('button[data-role="exported-open"]').textContent, 'Reopen');
    assert.equal(find('button[data-role="exported-open"]').className, 'primary');
    assert.equal(find('button[data-role="exported-decline"]').textContent, 'Stay on this page');
    click('button[data-role="exported-open"]');
    assert.equal(reloads(), 1);
    assert.deepEqual(opened, []);
  });

  it('shows what was exported in a new tab after an export over the open file of a page that is not a local file', async () => {
    const { click, settle, dialog, opened, reloads } = open('/pages/report.html', 'https:', () => 'report.html');
    click('header button[data-role="export-as"]');
    await settle();
    assert.equal(dialog.dataset['kind'], 'same');
    click('button[data-role="exported-open"]');
    assert.equal(reloads(), 0);
    assert.equal(opened.length, 1);
  });

  it('warns before the tab closes or reloads only while changes are not exported', async () => {
    const { click, edit, unload, settle, dialog } = open('/work/report.html', 'file:', (name) => name);
    assert.equal(unload().defaultPrevented, false);
    edit('2.0');
    assert.equal(unload().defaultPrevented, true);
    click('button[data-role="undo"]');
    assert.equal(unload().defaultPrevented, false);
    click('button[data-role="redo"]');
    assert.equal(unload().defaultPrevented, true);
    click('header button[data-role="export-as"]');
    await settle();
    dialog.close();
    assert.equal(unload().defaultPrevented, false);
  });
});

describe('exporting from a page in a frame', () => {
  // An embedding page that sandboxes the frame without allow-downloads blocks the download, and the page sees no sign of it.
  const framed = (choose?: (proposed: string) => string | null) => open('/sbom.html', 'http:', choose, 'sbom', SOURCE, true);

  const EXPORTED = 'The file is an edited document with a new CreationInfo, which spdx3tohtml created during the export. The document identifier is now urn:doc.edited. The hashes and each PackageVerificationCode are written as they were read, and may no longer match the edited content. The command spdx3tohtml rehash computes each PackageVerificationCode again.';

  it('keeps the Not exported mark after a download, says that the embedding page can block it, and says what the export changed', async () => {
    const { click, edit, find, settle, unload, dialog } = framed();
    const seen = downloads(globalThis.document);
    try {
      click('header button[data-role="export-json"]');
      await settle();
      assert.equal(notice(find), null, 'a download of the document as it was read loses nothing, so the page says nothing');
      edit('2.0');
      for (const [role, name] of [['export-json', 'sbom.json'], ['export-html', 'sbom.html'], ['export-as', 'sbom.edited.html']] as const) {
        click(`header button[data-role="${role}"]`);
        await settle();
        assert.equal(seen.names.at(-1), name);
        assert.equal(find('[data-role="not-exported"]').hidden, false, role);
        assert.equal(notice(find), `The browser was asked to download ${name}, but this page is embedded in another page, which can block downloads without a message. Check that the file arrived. This page cannot tell whether it did, so the Not exported mark stays until you click I have the file. ${EXPORTED}`);
        assert.equal(dialog.hasAttribute('open'), false, role);
        assert.equal(unload().defaultPrevented, true, role);
      }
    } finally {
      seen.restore();
    }
  });

  it('says so in Japanese on a Japanese page', async () => {
    const { click, edit, find, settle } = framed();
    const seen = downloads(globalThis.document);
    try {
      click('button[data-lang="ja"]');
      edit('2.0');
      click('header button[data-role="export-json"]');
      await settle();
      assert.equal(notice(find), 'ブラウザに sbom.json のダウンロードを依頼しました。このページは別のページに埋め込まれており、埋め込み元のページはダウンロードを知らせずに止めることがあります。ファイルが届いたか確認してください。このページからは届いたかどうか分からないため、「ファイルを受け取りました」を押すまで未エクスポートの表示は残ります。 ファイルは編集済みの文書です。エクスポート時に、spdx3tohtml が新しい CreationInfo を作成しました。 文書の識別子を urn:doc.edited にしました。 ハッシュと PackageVerificationCode は読み込んだ値のまま出力しており、編集によって内容と一致しなくなっている可能性があります。PackageVerificationCode は CLI の spdx3tohtml rehash で再計算できます。');
      click('button[data-role="export-notice-received"]');
      assert.equal(notice(find), 'ファイルは編集済みの文書です。エクスポート時に、spdx3tohtml が新しい CreationInfo を作成しました。 文書の識別子を urn:doc.edited にしました。 ハッシュと PackageVerificationCode は読み込んだ値のまま出力しており、編集によって内容と一致しなくなっている可能性があります。PackageVerificationCode は CLI の spdx3tohtml rehash で再計算できます。');
    } finally {
      seen.restore();
    }
  });

  it('hides the notice with the mark when Undo brings back the document that was exported', async () => {
    const { click, edit, find, settle } = framed();
    const seen = downloads(globalThis.document);
    try {
      edit('2.0');
      click('header button[data-role="export-json"]');
      await settle();
      assert.notEqual(notice(find), null);
      click('button[data-role="undo"]');
      assert.equal(find('[data-role="not-exported"]').hidden, true);
      assert.equal(notice(find), null);
    } finally {
      seen.restore();
    }
  });

  it('clears the mark when the person says the file arrived, and then tells what a top-level page tells', async () => {
    const { click, edit, find, settle, unload } = framed();
    const seen = downloads(globalThis.document);
    try {
      edit('2.0');
      click('header button[data-role="export-html"]');
      await settle();
      const received = find('button[data-role="export-notice-received"]');
      assert.equal(received.hidden, false);
      assert.equal(received.textContent, 'I have the file');
      click('button[data-role="export-notice-received"]');
      assert.equal(find('[data-role="not-exported"]').hidden, true);
      assert.equal(unload().defaultPrevented, false);
      assert.equal(notice(find), EXPORTED);
      assert.equal(received.hidden, true);
      click('button[data-role="undo"]');
      assert.equal(find('[data-role="not-exported"]').hidden, false);
      click('button[data-role="redo"]');
      assert.equal(find('[data-role="not-exported"]').hidden, true);
      assert.equal(notice(find), EXPORTED);
      edit('3.0');
      assert.equal(find('[data-role="not-exported"]').hidden, false);
    } finally {
      seen.restore();
    }
  });

  it('hides the notice when the person says the file arrived and nothing else is left to tell', async () => {
    const { click, edit, find, settle } = framed();
    const seen = downloads(globalThis.document);
    try {
      edit('2.0');
      click('header button[data-role="export-json"]');
      await settle();
      click('button[data-role="export-notice-received"]');
      click('button[data-role="undo"]');
      click('header button[data-role="export-json"]');
      await settle();
      assert.match(notice(find) ?? '', /^The browser was asked to download sbom\.json, .*the Not exported mark stays until you click I have the file\.$/);
      click('button[data-role="export-notice-received"]');
      assert.equal(find('[data-role="export-notice"]').hidden, true);
      assert.equal(find('button[data-role="export-notice-received"]').hidden, true);
      assert.equal(find('[data-role="not-exported"]').hidden, true);
    } finally {
      seen.restore();
    }
  });

  it('offers the button only while the notice of an unconfirmed download shows', async () => {
    const { click, edit, find, settle } = framed();
    const seen = downloads(globalThis.document);
    try {
      edit('2.0');
      click('header button[data-role="export-json"]');
      await settle();
      click('button[data-role="undo"]');
      assert.equal(find('[data-role="export-notice"]').hidden, true);
      click('button[data-role="redo"]');
      assert.equal(find('button[data-role="export-notice-received"]').hidden, false);
      edit('3.0');
      assert.equal(find('[data-role="export-notice"]').hidden, true);
      click('header button[data-role="export-json"]');
      await settle();
      click('button[data-role="export-notice-close"]');
      assert.equal(find('[data-role="export-notice"]').hidden, true);
      assert.equal(find('[data-role="not-exported"]').hidden, false, 'Close is no confirmation');
      click('button[data-lang="ja"]');
      click('header button[data-role="export-json"]');
      await settle();
      assert.equal(find('button[data-role="export-notice-received"]').textContent, 'ファイルを受け取りました');
    } finally {
      seen.restore();
    }
    const top = open('/sbom.html', 'http:', undefined, 'sbom');
    const topSeen = downloads(globalThis.document);
    try {
      top.edit('2.0');
      top.click('header button[data-role="export-json"]');
      await top.settle();
      assert.equal(notice(top.find), EXPORTED);
      assert.equal(top.find('button[data-role="export-notice-received"]').hidden, true);
    } finally {
      topSeen.restore();
    }
  });

  it('clears the mark when Export as wrote the file through the picker', async () => {
    const { click, edit, find, settle, dialog } = framed((name) => name);
    edit('2.0');
    click('header button[data-role="export-as"]');
    await settle();
    assert.equal(find('[data-role="not-exported"]').hidden, true);
    assert.equal(dialog.hasAttribute('open'), true);
  });
});
