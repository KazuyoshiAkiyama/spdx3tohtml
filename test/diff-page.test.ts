import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mount } from '../src/app/mount.ts';
import type { NavHost } from '../src/app/nav-history.ts';
import { parseDocument } from '../src/model/document.ts';
import { fixture } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { fakeHistory } from './support/fake-history.ts';
import { freshRoot, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

const BEFORE = fixture('diff/before.spdx.json');
const AFTER = fixture('diff/after.spdx.json');

function open({ old = BEFORE, next = AFTER, diff = true, lang = 'en', mode, nav }: { old?: string; next?: string; diff?: boolean; lang?: 'en' | 'ja'; mode?: 'edit'; nav?: NavHost } = {}) {
  const document = globalThis.document;
  const owner = document.defaultView as Window & typeof globalThis;
  const root = freshRoot(lang);
  mount({
    root,
    document: parseDocument(next),
    parts: pageParts(),
    ...(diff ? { diff: { name: 'before.spdx.json', doc: parseDocument(old) } } : {}),
    ...(mode ? { mode } : {}),
    ...(nav ? { nav } : {}),
    lang,
    searchDelay: 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: () => fakeGraph(),
  });
  const all = (selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
  const find = (selector: string): HTMLElement => {
    const found = root.querySelector<HTMLElement>(selector);
    assert.ok(found, selector);
    return found;
  };
  const click = (target: string | Element): void => void (typeof target === 'string' ? find(target) : target).dispatchEvent(new owner.Event('click', { bubbles: true, cancelable: true }));
  const names = (): string[] => all(ROW).map((row) => `${row.querySelector(cellSelector('name'))?.textContent} ${row.querySelector('.change-mark')?.textContent?.split(':')[0] ?? ''}`);
  const row = (name: string): HTMLElement => {
    const found = all(ROW).find((item) => item.querySelector(cellSelector('name'))?.textContent === name);
    assert.ok(found, name);
    return found;
  };
  const key = (name: string): Event => {
    const event = Object.assign(new owner.Event('keydown', { bubbles: true, cancelable: true }), { key: name, ctrlKey: true });
    document.dispatchEvent(event);
    return event;
  };
  return { root, all, find, click, names, row, key };
}

const tab = (id: string): string => `button[data-role="tab"][data-tab="${id}"]`;

describe('the page of a diff', () => {
  it('marks every row of the packages, with the removed ones at the end', () => {
    const page = open();
    assert.deepEqual(page.names(), ['alpha Changed', 'new-lib Added', 'beta Changed', 'gamma Same', 'delta Changed', 'zeta Changed', 'eta Changed', 'old-lib Removed']);
    assert.equal(page.find(tab('packages')).textContent, 'Packages8');
    assert.equal(page.find('[data-role="diff-base"]').textContent, 'Compared with before.spdx.json');
  });

  it('names the basis that matched a row after its state and a colon', () => {
    const mark = (page: ReturnType<typeof open>, name: string): string | undefined => page.row(name).querySelector('.change-mark')?.textContent ?? undefined;
    const english = open();
    assert.deepEqual(['alpha', 'beta', 'gamma', 'new-lib'].map((name) => mark(english, name)), ['Changed: spdxId match', 'Changed: package URL match', 'Same: name match', 'Added']);
    const japanese = open({ lang: 'ja' });
    assert.deepEqual(['alpha', 'beta', 'gamma', 'new-lib'].map((name) => mark(japanese, name)), ['変更あり: spdxId が一致', '変更あり: package URL が一致', '変更なし: 名前が一致', '追加']);
  });

  it('shows the first change of a row as signed lines, a value change as a removed and an added line', () => {
    const page = open();
    const summary = (name: string): string[] => [...page.row(name).querySelectorAll<HTMLElement>(`${cellSelector('change')} button .diff-line`)].map((line) => `${line.dataset['sign']}|${line.textContent}`);
    assert.deepEqual(summary('alpha'), ['-|- software_packageVersion: 1.0.0', '+|+ software_packageVersion: 1.1.0']);
    assert.equal(page.row('alpha').querySelector('.cell-more'), null);
    assert.deepEqual(summary('delta'), ['-|- contains gone.c']);
    assert.deepEqual(summary('eta'), ['-|- software_homePage: https://example.org/eta']);
    assert.equal(page.row('beta').querySelector('.cell-more')?.textContent, '+1');
    assert.equal((page.row('beta').querySelector(`${cellSelector('change')} button`) as HTMLElement).title, ['- software_packageVersion: 1.0.0', '+ software_packageVersion: 2.0.0', '- externalIdentifier: packageUrl pkg:npm/beta@1.0.0', '+ externalIdentifier: packageUrl pkg:npm/beta@2.0.0'].join('\n'));
  });

  it('keeps the rows of the chosen changes, and all rows again when none is chosen', () => {
    const page = open();
    assert.deepEqual(page.all('[data-role="change-switch"] button').map((button) => button.textContent), ['Added 1', 'Removed 1', 'Changed 5']);
    page.click('[data-role="show-removed"]');
    assert.deepEqual(page.names(), ['old-lib Removed']);
    assert.equal(page.find('[data-role="show-removed"]').getAttribute('aria-pressed'), 'true');
    page.click('[data-role="show-added"]');
    assert.deepEqual(page.names(), ['new-lib Added', 'old-lib Removed']);
    page.click('[data-role="show-removed"]');
    page.click('[data-role="show-added"]');
    assert.equal(page.names().length, 8);
  });

  it('lists the changes of a row in a popup and in the details of the element', () => {
    const page = open();
    assert.equal(page.row('delta').querySelector('.cell-more')?.textContent, '+2');
    page.click(page.row('delta').querySelector(`${cellSelector('change')} button`) as Element);
    const expected = ['-|- contains gone.c', '+|+ contains new.c', '+|+ CVE-2026-3001: affected'];
    const lines = (selector: string): string[] => page.all(selector).map((item) => `${item.dataset['sign']}|${item.textContent}`);
    assert.deepEqual(lines('[data-role="cell-popup"] li.diff-line'), expected);
    page.click('[data-role="cell-popup-close"]');
    page.click(page.row('delta').querySelector(cellSelector('version')) as Element);
    assert.deepEqual(lines('[data-role="details-changes"] li.diff-line'), expected);
    page.click(page.row('zeta').querySelector(cellSelector('version')) as Element);
    assert.deepEqual(lines('[data-role="details-changes"] li'), ['-|- CVE-2026-3001: affected', '+|+ CVE-2026-3001: fixed']);
    page.click(page.row('gamma').querySelector(cellSelector('version')) as Element);
    assert.equal(page.root.querySelector('[data-role="details-changes"]'), null);
  });

  it('shows a removed row without a link, and a click on it marks the row and clears the details', () => {
    const page = open();
    page.click(page.row('delta').querySelector(cellSelector('version')) as Element);
    const old = page.row('old-lib');
    assert.deepEqual([...old.querySelectorAll('[data-role="package-graph"], button.chip')], []);
    page.click(old.querySelector(cellSelector('version')) as Element);
    assert.equal(page.find('#details-panel').textContent?.includes('No object is selected'), true);
    assert.deepEqual(page.all(`${ROW}[aria-selected="true"] ${cellSelector('name')}`).map((cell) => cell.textContent), ['old-lib']);
  });

  it('writes a removed row and the chosen changes to the address, and Back and Forward come back to them', () => {
    const history = fakeHistory(), page = open({ nav: history.host });
    const marked = (): (string | null)[] => page.all(`${ROW}[aria-selected="true"] ${cellSelector('name')}`).map((cell) => cell.textContent);
    page.click('[data-role="show-removed"]');
    page.click(page.row('old-lib').querySelector(cellSelector('version')) as Element);
    assert.match(history.entries.at(-1) ?? '', /row=old%3A\d+/);
    history.back();
    assert.deepEqual([page.names(), marked()], [['old-lib Removed'], []]);
    history.back();
    assert.deepEqual([page.names().length, marked()], [8, []]);
    history.go(history.entries.length - 1);
    assert.deepEqual([page.names(), marked()], [['old-lib Removed'], ['old-lib']]);
  });

  it('links a removed row only to the elements that the newer document still has', () => {
    const doc = (...names: string[]): string => JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [
      ...names.map((name) => ({ type: 'software_Package', spdxId: `urn:${name}`, name })),
      ...(names.includes('gone') ? [{ type: 'Relationship', spdxId: 'urn:link', from: 'urn:gone', relationshipType: 'dependsOn', to: ['urn:lost', 'urn:kept'] }] : []),
    ] });
    const page = open({ old: doc('gone', 'lost', 'kept'), next: doc('other', 'kept', 'more') });
    const cell = page.row('gone').querySelector(cellSelector('dependencies'));
    assert.match(cell?.textContent ?? '', /lost/);
    const links = [...cell?.querySelectorAll('button.chip') ?? []];
    assert.deepEqual(links.map((link) => link.textContent), ['kept']);
    page.click(links[0] as Element);
    assert.deepEqual(page.all(`${ROW}[aria-selected="true"] ${cellSelector('name')}`).map((name) => name.textContent), ['kept']);
  });

  it('keeps the total and the names of the vulnerabilities of a removed package, without links', () => {
    const vulnerable = (...names: string[]): string => JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [
      ...names.map((name) => ({ type: 'software_Package', spdxId: `urn:${name}`, name })),
      ...['1', '2', '3', '4'].flatMap((cve) => [{ type: 'security_Vulnerability', spdxId: `urn:cve:${cve}`, name: `CVE-${cve}` },
        ...names.map((name) => ({ type: 'Relationship', spdxId: `urn:${name}:${cve}`, from: `urn:${name}`, relationshipType: 'hasAssociatedVulnerability', to: [`urn:cve:${cve}`] }))]),
    ] });
    const page = open({ old: vulnerable('gone', 'kept'), next: vulnerable('kept') });
    const cell = page.row('gone').querySelector(cellSelector('vulnerabilities'));
    assert.equal(cell?.querySelector('[data-role="package-findings-total"]')?.textContent, 'Total 4 · No status 4');
    assert.match(cell?.textContent ?? '', /CVE-1.*\+1$/);
    assert.equal(cell?.querySelector('button'), null);
    assert.ok(page.row('kept').querySelector(`${cellSelector('vulnerabilities')} button`));
  });

  it('filters a removed row by its type, like the others', () => {
    const page = open();
    const choose = (wanted: string): void => {
      const type = page.find('select[data-role="type-filter"]') as HTMLSelectElement;
      const option = [...type.options].find((item) => item.value === wanted);
      assert.ok(option, wanted);
      option.selected = true;
      type.dispatchEvent(new (globalThis.document.defaultView as Window & typeof globalThis).Event('change', { bubbles: true }));
    };
    choose('software_Package');
    assert.equal(page.names().length, 8);
    choose('software_File');
    assert.deepEqual(page.names(), []);
  });

  it('has no Edit mode and no control that exports, also when Edit is asked for', () => {
    const page = open({ mode: 'edit' });
    const forbidden = ['modes', 'history', 'mode-edit', 'export-as', 'export-json', 'export-html', 'open-relationship', 'not-exported'].map((role) => `[data-role="${role}"]`).join();
    assert.deepEqual(page.all(forbidden), []);
    page.click('[data-role="menu"]');
    assert.deepEqual(page.all('[data-role^="menu-export"]'), []);
    assert.equal(page.key('s').defaultPrevented, false);
  });

  it('is in Japanese', () => {
    const page = open({ lang: 'ja' });
    assert.deepEqual(page.names().slice(0, 2), ['alpha 変更あり', 'new-lib 追加']);
    assert.equal(page.find('[data-role="diff-base"]').textContent, 'before.spdx.json と比較');
  });

  it('counts no change for a document compared with itself', () => {
    const page = open({ old: AFTER });
    assert.deepEqual(page.all('[data-role="change-switch"] button').map((button) => button.textContent), ['Added 0', 'Removed 0', 'Changed 0']);
  });
});

describe('a page without a second document', () => {
  it('has no mark, no switch, and no change column, and keeps its controls', () => {
    const page = open({ diff: false });
    assert.deepEqual(page.all('.change-mark, [data-role="change-switch"], [data-column="change"], [tabulator-field="c-change"], [data-change], .diff-line, [data-role="details-changes"]'), []);
    page.click(page.row('alpha').querySelector(cellSelector('version')) as Element);
    assert.deepEqual(page.all('.diff-line, [data-role="details-changes"]'), []);
    assert.equal(page.all('[data-role="export-json"]').length, 1);
    assert.equal(page.all('[data-role="mode-edit"]').length, 1);
  });
});
