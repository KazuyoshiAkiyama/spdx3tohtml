import assert from 'node:assert/strict';
import { graphOf, parseDocument } from '../../src/model/document.ts';
import type { GraphElements } from '../../src/model/presentation.ts';
import { readFindings, rowsOf, tableView } from '../../src/kernel/index.ts';
import { openText, runThrough } from '../../src/kernel/node.ts';
import type { Row } from '../../src/model/tables.ts';
import type { GridTab } from '../../src/model/tabs.ts';
import { mount, type MountOptions } from './mount.ts';
import { fakeGraph } from './fake-graph.ts';
import { freshRoot, pageParts, finder } from './page.ts';
import { mountPlainGrid } from './plain-grid.ts';
import { loadValidator } from './validation.ts';

export const docOf = (graph: unknown[]): string => JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': graph });

export function rel(id: string, from: string, relationshipType: string, to: string[]): Record<string, unknown> {
  return { type: 'Relationship', spdxId: id, from, relationshipType, to };
}

export const SAMPLE = JSON.stringify({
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

// The rows that the page shows in a tab. A scope is the place of an element in the document.
export function shownRows(source: string, tab: GridTab, scope?: number): Row[] {
  const side = openText(source), { given } = runThrough(readFindings(side)), view = tableView(side, { tab, ...(scope !== undefined && { scope }) });
  return rowsOf(side, view, 0, view.count(), given, scope ?? null);
}

export const PURL_GIVEN_TWICE = 'pkg:generic/model@3';

export const NESTED = JSON.stringify({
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

// A row of the grid, and the cell of a column in it, by the class and the attribute that Tabulator gives them.
export const ROW = '.tabulator-tableholder .tabulator-row';
export const cellSelector = (column: string): string => `.tabulator-cell[tabulator-field="c-${column}"]`;

export function fire(target: EventTarget, type: string, key?: string): boolean {
  const view = globalThis.document.defaultView;
  if (!view) throw new Error('The document has no window');
  const event = new view.Event(type, { bubbles: type !== 'focus', cancelable: true });
  if (key !== undefined) Object.defineProperty(event, 'key', { value: key });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

export const editorIn = (holder: Element): HTMLInputElement | null => holder.querySelector<HTMLInputElement>('input[data-role="cell-editor"]');

export function openEditor(cell: Element): HTMLInputElement | null {
  fire(cell, 'click');
  fire(cell, 'click');
  fire(cell, 'dblclick');
  return editorIn(cell);
}

type Page = ReturnType<typeof open>;

export const stored = (page: Pick<Page, 'mounted'>, at: number, key: string): unknown => graphOf(page.mounted.getDocument())[at]?.[key];

export const undoDisabled = (page: Pick<Page, 'find'>): boolean => page.find<HTMLButtonElement>('button[data-role="undo"]').disabled;

export function shownCellTexts(root: Element, columns: readonly string[]): string[][] {
  return [...root.querySelectorAll(ROW)].map((item) => columns.map((column) => {
    const held = item.querySelector(cellSelector(column));
    const chips = [...(held?.querySelectorAll('.chip') ?? [])].map((chip) => chip.textContent);
    return chips.length > 0 ? chips.join(', ') : held?.querySelector<HTMLElement>('button[data-role="cell-overflow"]')?.title ?? held?.textContent ?? '';
  }));
}

export function open(source: string = SAMPLE, extra: Partial<MountOptions> = {}) {
  const document = globalThis.document;
  const root = freshRoot();
  const seen: GraphElements[] = [];
  let attached = 0;
  const mounted = mount({
    root,
    document: parseDocument(source),
    parts: pageParts(),
    searchDelay: 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: () => {
      attached += 1;
      return fakeGraph({}, (elements) => void seen.push(elements));
    },
    ...extra,
  });
  const find = finder(root);
  const click = (selector: string): void => {
    fire(find(selector), 'click');
  };
  const tab = (id: string): void => click(`button[data-role="tab"][data-tab="${id}"]`);
  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(ROW)];
  const row = (name: string): HTMLElement => {
    const found = rows().find((item) => item.querySelector(cellSelector('name'))?.textContent === name);
    assert.ok(found, name);
    return found;
  };
  const cell = (name: string, column: string): HTMLElement => {
    const found = row(name).querySelector<HTMLElement>(cellSelector(column));
    assert.ok(found, `${name}.${column}`);
    return found;
  };
  const names = (): string[] => rows().map((item) => item.querySelector(cellSelector('name'))?.textContent ?? '');
  const table = (...columns: string[]): string[][] => shownCellTexts(root, columns);
  const counts = (): Record<string, string> => Object.fromEntries([...root.querySelectorAll('button[data-role="tab"]')].map((button) => [button.getAttribute('data-tab') ?? '', button.querySelector('.tab-count')?.textContent ?? '']));
  const inspected = (): string => root.querySelector<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]')?.value ?? '';
  const search = (value: string): void => {
    const input = find<HTMLInputElement>('input[data-role="search"]');
    input.value = value;
    fire(input, 'input');
  };
  const page = (): string | null => find('.shell').getAttribute('data-shown-view');
  const drawn = (): string[] => (seen.at(-1)?.nodes ?? []).map((node) => node.data.label).sort();
  return { document, root, mounted, seen, find, fire, click, tab, rows, row, cell, names, table, counts, inspected, search, page, drawn, attached: () => attached };
}
