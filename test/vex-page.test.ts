import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOpenVex } from '../src/model/openvex.ts';
import { resolveLayout } from '../src/config/columns.ts';
import { parseDocument } from '../src/model/document.ts';
import type { VexStatement } from '../src/model/vex.ts';
import { mount, type MountOptions } from '../src/app/mount.ts';
import { fixture, compressionsSettled } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, openableDialogs, pageParts, finder } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { cellSelector, ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

const SBOM = fixture('vex/sbom.spdx.json');
const FILES = ['vendor.openvex.json', 'distributor.openvex.json'];
const VEX = FILES.flatMap((name) => parseOpenVex(fixture(`vex/${name}`), name));

interface Options {
  source?: string;
  statements?: boolean;
  vex?: readonly VexStatement[];
  view?: 'table';
  mode?: MountOptions['mode'];
  lang?: 'en' | 'ja';
  layout?: MountOptions['layout'];
}

function open({ source = SBOM, statements = true, vex = VEX, view, mode, lang = 'en', layout }: Options = {}) {
  const document = globalThis.document;
  const owner = document.defaultView as Window & typeof globalThis;
  const root = freshRoot(lang);
  let focused: HTMLElement | null = null;
  owner.HTMLElement.prototype.focus = function focus(this: HTMLElement): void { focused = this; };
  const mounted = mount({
    root,
    document: parseDocument(source),
    parts: pageParts({ ...(view ? { view } : {}), ...(statements ? { vex: JSON.stringify(vex) } : {}) }),
    ...(statements ? { vex } : {}),
    ...(mode ? { mode } : {}),
    ...(layout ? { layout } : {}),
    lang,
    searchDelay: 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: () => fakeGraph(),
  });
  const find = finder(root);
  const fire = (target: Element, type: string): void => void target.dispatchEvent(new owner.Event(type, { bubbles: true, cancelable: true }));
  const tab = (id: string): void => fire(find(`button[data-role="tab"][data-tab="${id}"]`), 'click');
  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(ROW)];
  const rowWhere = (column: string, text: string, other?: [string, string]): HTMLElement => {
    const found = rows().find((item) => item.querySelector(cellSelector(column))?.textContent === text && (other === undefined || item.querySelector(cellSelector(other[0]))?.textContent?.endsWith(other[1])));
    assert.ok(found, `${column} ${text}`);
    return found;
  };
  const cell = (row: HTMLElement, column: string): HTMLElement => {
    const found = row.querySelector<HTMLElement>(cellSelector(column));
    assert.ok(found, column);
    return found;
  };
  const tabs = (): string[] => [...root.querySelectorAll('button[data-role="tab"]')].map((button) => button.getAttribute('data-tab') ?? '');
  const inspected = (): string => root.querySelector<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]')?.value ?? '';
  openableDialogs(root);
  const exportFiles = async (...buttons: string[]): Promise<string[]> => {
    const blobs: Blob[] = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob: Blob): string => {
      blobs.push(blob);
      return 'blob:test';
    };
    const proto: { click(this: HTMLAnchorElement): void } = Object.getPrototypeOf(document.createElement('a'));
    const original = proto.click;
    proto.click = () => undefined;
    try {
      for (const button of buttons) fire(find(`header button[data-role="${button}"]`), 'click');
      await compressionsSettled();
    } finally {
      URL.createObjectURL = create;
      proto.click = original;
    }
    return Promise.all(blobs.map((blob) => blob.text()));
  };
  return { root, mounted, find, fire, tab, rows, rowWhere, cell, tabs, inspected, exportFiles, focused: () => focused, shell: () => find('.shell').getAttribute('data-shown-view') };
}

describe('the Vulnerabilities tab of a page', () => {
  it('stands right after Packages, with its count, and is there when no statement or vulnerability exists', () => {
    const page = open();
    assert.deepEqual(page.tabs(), ['packages', 'vulnerabilities', 'files', 'licenses', 'relationships', 'document', 'other']);
    assert.equal(page.find('button[data-tab="vulnerabilities"]').textContent, 'Vulnerabilities13');
    const empty = open({ source: JSON.stringify({ '@context': 'c', '@graph': [{ type: 'software_Package', spdxId: 'urn:p', name: 'p' }] }), statements: false });
    assert.equal(empty.tabs()[1], 'vulnerabilities');
    assert.equal(empty.find('button[data-tab="vulnerabilities"]').textContent, 'Vulnerabilities0');
  });

  it('is named 脆弱性 in Japanese', () => {
    assert.equal(open({ lang: 'ja' }).find('button[data-tab="vulnerabilities"]').textContent, '脆弱性13');
  });

  it('shows a row for each pair, and the status written out', () => {
    const page = open();
    page.tab('vulnerabilities');
    assert.equal(page.rows().length, 13);
    const row = page.rowWhere('vulnerability', 'CVE-2026-1001', ['product', 'alpha']);
    assert.equal(page.cell(row, 'status').textContent, 'not_affected');
    assert.equal(page.cell(row, 'status').querySelector('.vex-badge')?.getAttribute('data-status'), 'not_affected');
    assert.equal(page.cell(row, 'conflict').textContent?.startsWith('⚠ affected · vendor.openvex.json'), true);
  });

  it('shows the end of the identifier of a vulnerability first and keeps the whole of it in the title', () => {
    const page = open();
    page.tab('vulnerabilities');
    const id = page.cell(page.rowWhere('vulnerability', 'CVE-2026-1001', ['product', 'alpha']), 'id').firstElementChild;
    const whole = 'https://example.org/spdx/vex/vulnerability/CVE-2026-1001';
    assert.deepEqual([id?.classList.contains('tail-first'), id?.textContent, id?.getAttribute('title')], [true, whole, whole]);
  });

  it('marks a product that matches no package as text, and a product that does as a link', () => {
    const page = open();
    page.tab('vulnerabilities');
    const zeta = page.cell(page.rowWhere('vulnerability', 'CVE-2026-1002', ['product', 'pkg:npm/zeta']), 'product');
    assert.equal(zeta.querySelector('button'), null);
    assert.equal(zeta.querySelector('.mark-unmatched')?.textContent, 'Unmatched');
    const alpha = page.cell(page.rowWhere('product', 'alpha', ['vulnerability', 'CVE-2026-1002']), 'product');
    assert.notEqual(alpha.querySelector('button'), null);
    assert.equal(alpha.querySelector('.mark-unmatched'), null);
  });

  it('opens the graph of the package from its product', () => {
    const page = open();
    page.tab('vulnerabilities');
    page.fire(page.cell(page.rowWhere('product', 'beta'), 'product').querySelector('button') as Element, 'click');
    assert.equal(page.shell(), 'graph');
  });

  it('selects the package in the details panel on a page that has the tables only', () => {
    const page = open({ view: 'table' });
    page.tab('vulnerabilities');
    page.fire(page.cell(page.rowWhere('product', 'beta'), 'product').querySelector('button') as Element, 'click');
    assert.equal(page.shell(), 'table');
    assert.equal(page.inspected(), 'beta');
  });

  it('selects nothing, and opens no menu, for a row that only OpenVEX names', () => {
    const page = open({ view: 'table' });
    page.tab('vulnerabilities');
    const row = page.rowWhere('vulnerability', 'CVE-2026-2001');
    page.fire(row, 'click');
    assert.equal(page.inspected(), '');
    page.fire(row, 'contextmenu');
    assert.equal(page.root.querySelector('[data-role="row-menu"]'), null);
    const other = page.rowWhere('vulnerability', 'CVE-2026-1002', ['product', 'alpha']);
    page.fire(other, 'click');
    assert.equal(page.inspected(), 'CVE-2026-1002');
  });

  it('marks no row of another tab for a row that only OpenVEX names', () => {
    const bom = JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': ['zero', 'one'].map((name) => ({ type: 'software_Package', spdxId: `urn:${name}`, name, software_packageUrl: `pkg:npm/${name}@1` })) });
    const statement = JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp: '2026-01-01T00:00:00Z', version: 1, statements: [{ vulnerability: { name: 'CVE-9' }, products: [{ '@id': 'pkg:npm/one@1' }], status: 'fixed' }] });
    const page = open({ source: bom, vex: parseOpenVex(statement, 'a.json') });
    page.tab('vulnerabilities');
    page.fire(page.rowWhere('vulnerability', 'CVE-9'), 'click');
    const selected = (): number => page.rows().filter((row) => row.getAttribute('aria-selected') === 'true').length;
    assert.equal(selected(), 1);
    page.tab('packages');
    assert.equal(selected(), 0);
    page.tab('vulnerabilities');
    assert.equal(selected(), 1);
  });

  it('filters the rows by status, the rows with no claim too, together with the filter of another column', () => {
    const page = open();
    page.tab('vulnerabilities');
    const popup = (column: string): HTMLElement => {
      page.fire(page.find(`button[data-role="column-filter"][data-filter-column="${column}"]`), 'click');
      return page.find('[data-role="filter-popup"]');
    };
    const keep = (box: HTMLElement, ...values: string[]): void => {
      for (const check of box.querySelectorAll<HTMLInputElement>('input[data-role="filter-value"]')) {
        check.checked = values.includes(check.dataset['value'] ?? '');
        page.fire(check, 'change');
      }
      page.fire(box, 'submit');
    };
    const pairs = (): string[] => page.rows().map((row) => `${page.cell(row, 'vulnerability').textContent} ${page.cell(row, 'product').textContent}`);
    const offered = popup('status');
    assert.deepEqual([...offered.querySelectorAll('ul[data-role="filter-values"] label')].map((label) => `${label.querySelector('.filter-name')?.textContent} ${label.querySelector('.tab-count')?.textContent}`), ['affected 2', 'fixed 1', 'not_affected 5', 'under_investigation 3', '(blank) 2']);
    keep(offered, 'affected');
    assert.deepEqual(pairs(), ['CVE-2026-1001 Unmatched pkg:npm/epsilon@5.0.1', 'VULN-1003 delta']);
    keep(popup('status'), 'affected', '');
    assert.deepEqual(pairs(), ['CVE-2026-1001 Unmatched pkg:npm/epsilon@5.0.1', 'VULN-1003 delta', 'CVE-2026-1004 ', 'CVE-2026-1005 epsilon']);
    keep(popup('status'), 'not_affected');
    const product = popup('product');
    page.find<HTMLInputElement>('[data-role="filter-popup"] input[data-role="filter-contains"]').value = 'alpha';
    page.fire(product, 'submit');
    assert.deepEqual(page.rows().map((row) => page.cell(row, 'vulnerability').textContent), ['CVE-2026-1001']);
  });

  it('opens no editor for a double click in Edit mode', () => {
    const page = open({ mode: 'edit' });
    page.tab('vulnerabilities');
    const row = page.rowWhere('vulnerability', 'CVE-2026-1001', ['product', 'beta']);
    for (const step of ['click', 'click', 'dblclick']) page.fire(page.cell(row, 'vulnerability'), step);
    for (const column of ['status', 'details', 'source']) page.fire(page.cell(row, column), 'dblclick');
    assert.equal(page.root.querySelector('input[data-role="cell-editor"], textarea[data-role="cell-editor"]'), null);
  });
});

const WITH_VEX = resolveLayout({ version: 1, tables: { packages: { columns: { name: {}, vex: {}, vulnerabilities: {} } } } });

describe('the VEX column of the Packages tab', () => {
  it('is absent by default, and draws one badge for each status of a package when a configuration names it', () => {
    assert.equal(open().root.querySelector('[data-column="vex"], [tabulator-field="c-vex"]'), null);
    const page = open({ layout: WITH_VEX });
    const badges = [...page.cell(page.rowWhere('name', 'alpha'), 'vex').querySelectorAll('.vex-badge')];
    assert.deepEqual(badges.map((badge) => [badge.getAttribute('data-status'), badge.textContent]), [
      ['under_investigation', 'under_investigation 1'],
      ['fixed', 'fixed 1'],
      ['not_affected', 'not_affected 1'],
    ]);
    assert.equal(page.cell(page.rowWhere('name', 'epsilon'), 'vex').textContent, '');
  });
});

describe('the Vulnerabilities column of the Packages tab', () => {
  const entries = (page: ReturnType<typeof open>, name: string): HTMLElement[] => [...page.cell(page.rowWhere('name', name), 'vulnerabilities').querySelectorAll<HTMLElement>('button[data-role="package-finding"]')];
  const marked = (page: ReturnType<typeof open>): HTMLElement[] => page.rows().filter((row) => row.getAttribute('aria-selected') === 'true');
  const current = (page: ReturnType<typeof open>): string | null => page.find('button[data-role="tab"][aria-selected="true"]').getAttribute('data-tab');

  it('names each vulnerability of a package with its status, the most severe first, and one that has no status', () => {
    const page = open();
    const seen = (name: string): (string | null)[] => entries(page, name).map((entry) => entry.textContent);
    assert.deepEqual(seen('alpha'), ['CVE-2026-2001 under_investigation', 'CVE-2026-1002 fixed', 'CVE-2026-1001 not_affected']);
    assert.deepEqual(seen('delta'), ['VULN-1003 affected']);
    assert.deepEqual(seen('epsilon'), ['CVE-2026-1005']);
    const total = (held: ReturnType<typeof open>, name: string): string | undefined => held.cell(held.rowWhere('name', name), 'vulnerabilities').querySelector('[data-role="package-findings-total"]')?.textContent ?? undefined;
    assert.deepEqual(['alpha', 'epsilon', 'zeta'].map((name) => total(page, name)), ['Total 3 · No status 0', 'Total 1 · No status 1', undefined]);
    assert.equal(total(open({ lang: 'ja' }), 'epsilon'), '合計 1 · 状態なし 1');
  });

  it('offers the vulnerabilities of the packages as the values of the filter, and keeps the packages that have a chosen one', () => {
    const page = open();
    page.fire(page.find('[data-role="column-filter"][data-filter-column="vulnerabilities"]'), 'click');
    const values = [...page.root.querySelectorAll<HTMLInputElement>('input[data-role="filter-value"]')];
    assert.deepEqual(values.map((value) => value.dataset['value']), ['CVE-2026-1001', 'CVE-2026-1002', 'CVE-2026-1005', 'CVE-2026-2001', 'VULN-1003', '']);
    for (const value of values) {
      value.checked = value.dataset['value'] === 'VULN-1003';
      page.fire(value, 'change');
    }
    page.fire(page.find('[data-role="filter-popup"]'), 'submit');
    assert.deepEqual(page.rows().map((row) => page.cell(row, 'name').textContent), ['gamma', 'delta']);
  });

  it('shows three vulnerabilities of a package and leads from the count of the others to all of them', () => {
    const graph = JSON.parse(SBOM);
    const zeta = 'https://example.org/spdx/vex/package/zeta';
    graph['@graph'].push(
      { type: 'security_Vulnerability', spdxId: 'urn:vuln-3004', name: 'VULN-3004' },
      { type: 'security_Vulnerability', spdxId: 'urn:vuln-3005', name: 'VULN-3005' },
      { type: 'Relationship', spdxId: 'urn:zeta-vulns', from: zeta, relationshipType: 'hasAssociatedVulnerability', to: ['urn:vuln-3004', 'urn:vuln-3005'] },
    );
    const statements = ['CVE-2026-3001', 'CVE-2026-3002', 'CVE-2026-3003'].map((name) => ({ vulnerability: { name }, products: [{ identifiers: { purl: 'pkg:npm/zeta@6.0.0' } }], status: 'affected', action_statement: 'Upgrade zeta.' }));
    const more = parseOpenVex(JSON.stringify({ '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex/more', author: 'Example', timestamp: '2026-12-14T00:00:00Z', version: 1, statements }), 'more.openvex.json');
    const page = open({ source: JSON.stringify(graph), vex: [...VEX, ...more] });
    const zetaCell = page.cell(page.rowWhere('name', 'zeta'), 'vulnerabilities');
    assert.deepEqual(entries(page, 'zeta').map((entry) => entry.textContent), ['CVE-2026-3001 affected', 'CVE-2026-3002 affected', 'CVE-2026-3003 affected']);
    assert.equal(zetaCell.querySelector('[data-role="package-findings-total"]')?.textContent, 'Total 5 · No status 2');
    const rest = page.find('button[data-role="package-findings-more"]');
    assert.equal(rest.textContent, '+2');
    page.fire(rest, 'click');
    assert.equal(current(page), 'vulnerabilities');
    assert.match(page.find('[data-role="scope-chip"]').textContent ?? '', /zeta/);
    assert.deepEqual(page.rows().map((row) => page.cell(row, 'vulnerability').textContent).sort(), ['CVE-2026-3001', 'CVE-2026-3002', 'CVE-2026-3003', 'VULN-3004', 'VULN-3005']);
    assert.deepEqual(marked(page).map((row) => page.cell(row, 'vulnerability').textContent), ['VULN-3004']);
  });

  it('stands after the dependencies, and a configuration can leave it out or move it', () => {
    const columns = (page: ReturnType<typeof open>): (string | null)[] => [...(page.rows()[0]?.querySelectorAll('.tabulator-cell[tabulator-field^="c-"]') ?? [])].map((cell) => cell.getAttribute('tabulator-field')?.slice(2) ?? null);
    assert.deepEqual(columns(open()).slice(-2), ['dependencies', 'vulnerabilities']);
    const layoutOf = (names: object): MountOptions['layout'] => resolveLayout({ version: 1, tables: { packages: { columns: { name: {}, ...names } } } });
    assert.deepEqual(columns(open({ layout: layoutOf({ vulnerabilities: { width: 400 }, vex: {} }) })), ['name', 'vulnerabilities', 'vex']);
    const without = open({ layout: layoutOf({ vex: {} }) });
    assert.deepEqual(columns(without), ['name', 'vex']);
    pressBadge(without, 'delta', 'affected');
    assert.equal(current(without), 'vulnerabilities');
  });

  for (const view of [undefined, 'table'] as const) {
    it(`leads from every entry of every package to its own row${view ? ' on a page with only the table' : ''}`, () => {
      const names = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'eta'];
      let followed = 0;
      for (const name of names) {
        for (let at = 0; ; at += 1) {
          const page = open(view ? { view } : {});
          const entry = entries(page, name)[at];
          if (!entry) break;
          const label = entry.firstChild?.textContent ?? '';
          page.fire(entry, 'click');
          assert.equal(current(page), 'vulnerabilities');
          const [row, ...more] = marked(page);
          assert.ok(row, `${name} ${label}`);
          assert.equal(more.length, 0, `${name} ${label}`);
          assert.equal(page.cell(row, 'vulnerability').textContent, label);
          assert.ok(page.cell(row, 'product').textContent?.endsWith(name));
          assert.equal(page.inspected(), page.cell(row, 'id').textContent === '' ? '' : label);
          assert.equal(page.focused(), row);
          followed += 1;
        }
      }
      assert.equal(followed, 9);
    });
  }

  it('takes away the scope, the search and the filter that hide the row', () => {
    const page = open({ layout: WITH_VEX });
    const type = (selector: string, value: string): void => {
      const input = page.find<HTMLInputElement>(selector);
      input.value = value;
      page.fire(input, 'input');
    };
    pressBadge(page, 'alpha', 'fixed');
    type('input[data-role="table-search"]', 'CVE-2026-1001');
    assert.equal(page.rows().length, 1);
    page.tab('packages');
    page.fire(entries(page, 'delta')[0] as Element, 'click');
    assert.equal(page.cell(marked(page)[0] as HTMLElement, 'product').textContent, 'delta');
    assert.equal(page.root.querySelector('[data-role="scope-chip"]'), null);
    page.tab('packages');
    type('input[data-role="search"]', 'urn:nothing');
    type('input[data-role="search"]', 'package/alpha');
    page.fire(entries(page, 'alpha')[0] as Element, 'click');
    assert.equal(page.cell(marked(page)[0] as HTMLElement, 'vulnerability').textContent, 'CVE-2026-2001');
  });

  it('narrows the tab to the package from a badge, and goes to the first row with that status', () => {
    const page = open({ layout: WITH_VEX });
    pressBadge(page, 'alpha', 'fixed');
    assert.equal(current(page), 'vulnerabilities');
    assert.equal(page.rows().length, 3);
    assert.match(page.find('[data-role="scope-chip"]').textContent ?? '', /alpha/);
    assert.deepEqual(marked(page).map((row) => page.cell(row, 'vulnerability').textContent), ['CVE-2026-1002']);
  });

  it('marks the chosen row again after undo and redo, and no row that was not chosen after the selection moves on', () => {
    const page = open({ mode: 'edit' });
    page.fire(page.rowWhere('name', 'delta'), 'click');
    const name = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]');
    name.value = 'delta2';
    page.fire(name, 'change');
    const second = entries(page, 'beta').find((entry) => entry.textContent?.startsWith('CVE-2026-1002'));
    page.fire(second as Element, 'click');
    const chosen = marked(page).map((row) => page.cell(row, 'product').textContent);
    assert.deepEqual(chosen, ['beta']);
    page.fire(page.find('button[data-role="undo"]'), 'click');
    page.fire(page.find('button[data-role="redo"]'), 'click');
    assert.deepEqual(marked(page).map((row) => page.cell(row, 'product').textContent), chosen);
    page.fire(page.find('button[data-role="palette-type"][data-type="Agent"]'), 'click');
    assert.deepEqual(marked(page), []);
  });

  it('follows the package URL of a package, with undo and redo too', () => {
    const page = open({ mode: 'edit' }), seen = (): (string | null)[][] => ['alpha', 'eta'].map((name) => entries(page, name).map((entry) => entry.textContent));
    const before = seen(), [ofAlpha] = before, after = [ofAlpha, ofAlpha];
    page.fire(page.rowWhere('name', 'eta'), 'click');
    const url = page.find<HTMLTextAreaElement>('#details-panel textarea[data-key="software_packageUrl"]');
    url.value = 'pkg:npm/alpha@1.0.0';
    page.fire(url, 'change');
    assert.deepEqual([ofAlpha?.length, before[1], seen()], [3, ['CVE-2026-1001 not_affected'], after]);
    page.fire(page.find('button[data-role="undo"]'), 'click');
    assert.deepEqual(seen(), before);
    page.fire(page.find('button[data-role="redo"]'), 'click');
    assert.deepEqual(seen(), after);
  });

  it('shows every vulnerability of the package from a badge, whatever the tab was narrowed to', () => {
    const page = open({ layout: WITH_VEX });
    page.tab('vulnerabilities');
    const input = page.find<HTMLInputElement>('input[data-role="table-search"]');
    input.value = 'fixed';
    page.fire(input, 'input');
    page.tab('packages');
    pressBadge(page, 'alpha', 'fixed');
    assert.equal(page.rows().length, 3);
  });

  it('finds the packages of a vulnerability with the search and the filter of the column', () => {
    const page = open();
    const input = page.find<HTMLInputElement>('input[data-role="table-search"]');
    input.value = 'VULN-1003 affected';
    page.fire(input, 'input');
    assert.deepEqual(page.rows().map((row) => page.cell(row, 'name').textContent), ['delta']);
  });

  it('keeps its links in Japanese and in Edit', () => {
    const page = open({ lang: 'ja', mode: 'edit' });
    page.fire(entries(page, 'delta')[0] as Element, 'click');
    assert.equal(page.cell(marked(page)[0] as HTMLElement, 'product').textContent, 'delta');
  });
});

function pressBadge(page: ReturnType<typeof open>, name: string, status: string): void {
  page.fire(page.cell(page.rowWhere('name', name), 'vex').querySelector(`button[data-status="${status}"]`) as Element, 'click');
}

describe('exporting a page that has statements', () => {
  const plain = `${JSON.stringify(JSON.parse(SBOM), null, 2)}\n`;

  it('writes the document with no OpenVEX data and no new identifier, and leaves the page unedited', async () => {
    const page = open();
    const [json] = await page.exportFiles('export-json');
    assert.equal(json, plain);
    assert.equal(json?.includes('CVE-2026-2001'), false);
    assert.equal(page.find('[data-role="not-exported"]').hidden, true);
    assert.equal(JSON.stringify(page.mounted.getDocument()).includes('.edited'), false);
  });

  it('keeps the statements in the HTML that it writes', async () => {
    const [html] = await open().exportFiles('export-html');
    const found = /<script type="application\/json" id="vex-statements">([\s\S]*?)<\/script>/.exec(html ?? '');
    assert.deepEqual(JSON.parse(found?.[1] ?? 'null'), JSON.parse(JSON.stringify(VEX)));
  });

  it('writes no element for the statements when the page has none', async () => {
    const [html] = await open({ statements: false }).exportFiles('export-html');
    assert.equal(html?.includes('vex-statements'), false);
  });
});
