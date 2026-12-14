import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOpenVex } from '../src/cli/openvex.ts';
import { parseDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from '../src/app/mount.ts';
import { fixture, noticesJson } from './fixture.ts';

const SBOM = fixture('vex/sbom.spdx.json');
const FILES = ['vendor.openvex.json', 'distributor.openvex.json'];
const vex = FILES.flatMap((name) => parseOpenVex(fixture(`vex/${name}`), name));

interface Options {
  source?: string;
  statements?: boolean;
  view?: 'table';
  mode?: MountOptions['mode'];
  lang?: 'en' | 'ja';
}

function open({ source = SBOM, statements = true, view, mode, lang = 'en' }: Options = {}) {
  const document = globalThis.document;
  const owner = document.defaultView as Window & typeof globalThis;
  document.documentElement.lang = lang;
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const mounted = mount({
    root,
    document: parseDocument(source),
    parts: { title: 'spdx3tohtml', css: '', js: '', notices: noticesJson(), ...(view ? { view } : {}), ...(statements ? { vex: JSON.stringify(vex) } : {}) },
    ...(statements ? { vex } : {}),
    ...(mode ? { mode } : {}),
    lang,
    searchDelay: 0,
    confirm: () => false,
    attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, setConnect() {}, destroy() {} }),
  });
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const fire = (target: Element, type: string): void => void target.dispatchEvent(new owner.Event(type, { bubbles: true, cancelable: true }));
  const tab = (id: string): void => fire(find(`button[data-role="tab"][data-tab="${id}"]`), 'click');
  const rows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('tbody tr')];
  const rowWhere = (column: string, text: string, other?: [string, string]): HTMLElement => {
    const found = rows().find((item) => item.querySelector(`td[data-column="${column}"]`)?.textContent === text && (other === undefined || item.querySelector(`td[data-column="${other[0]}"]`)?.textContent?.endsWith(other[1])));
    assert.ok(found, `${column} ${text}`);
    return found;
  };
  const cell = (row: HTMLElement, column: string): HTMLElement => {
    const found = row.querySelector<HTMLElement>(`td[data-column="${column}"]`);
    assert.ok(found, column);
    return found;
  };
  const tabs = (): string[] => [...root.querySelectorAll('button[data-role="tab"]')].map((button) => button.getAttribute('data-tab') ?? '');
  const inspected = (): string => root.querySelector<HTMLTextAreaElement>('#inspector textarea[data-key="name"]')?.value ?? '';
  const saved = find<HTMLDialogElement>('dialog[data-role="saved-dialog"]');
  saved.showModal = () => saved.setAttribute('open', '');
  saved.close = () => saved.removeAttribute('open');
  const saves = async (...buttons: string[]): Promise<string[]> => {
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
    } finally {
      URL.createObjectURL = create;
      proto.click = original;
    }
    return Promise.all(blobs.map((blob) => blob.text()));
  };
  return { root, mounted, find, fire, tab, rows, rowWhere, cell, tabs, inspected, saves, shell: () => find('.shell').getAttribute('data-page') };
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

  it('opens no editor for a double click in Edit mode', () => {
    const page = open({ mode: 'edit' });
    page.tab('vulnerabilities');
    const row = page.rowWhere('vulnerability', 'CVE-2026-1001', ['product', 'beta']);
    for (const step of ['click', 'click', 'dblclick']) page.fire(page.cell(row, 'vulnerability'), step);
    for (const column of ['status', 'details', 'source']) page.fire(page.cell(row, column), 'dblclick');
    assert.equal(page.root.querySelector('input[data-role="cell-editor"], textarea[data-role="cell-editor"]'), null);
  });
});

describe('the VEX column of the Packages tab', () => {
  it('draws one badge for each status of a package, written out, in order of severity', () => {
    const page = open();
    const badges = [...page.cell(page.rowWhere('name', 'alpha'), 'vex').querySelectorAll('.vex-badge')];
    assert.deepEqual(badges.map((badge) => [badge.getAttribute('data-status'), badge.textContent]), [
      ['under_investigation', 'under_investigation 1'],
      ['fixed', 'fixed 1'],
      ['not_affected', 'not_affected 1'],
    ]);
    assert.equal(page.cell(page.rowWhere('name', 'epsilon'), 'vex').textContent, '');
  });
});

describe('saving a page that has statements', () => {
  const plain = `${JSON.stringify(JSON.parse(SBOM), null, 2)}\n`;

  it('writes the document with no OpenVEX data and no new identity, and leaves the page unedited', async () => {
    const page = open();
    const [json] = await page.saves('save-json');
    assert.equal(json, plain);
    assert.equal(json?.includes('CVE-2026-2001'), false);
    assert.equal(page.find('[data-role="unsaved"]').hidden, true);
    assert.equal(JSON.stringify(page.mounted.getDocument()).includes('.edited'), false);
  });

  it('keeps the statements in the HTML that it writes', async () => {
    const [html] = await open().saves('save-html');
    const found = /<script type="application\/json" id="vex-statements">([\s\S]*?)<\/script>/.exec(html ?? '');
    assert.deepEqual(JSON.parse(found?.[1] ?? 'null'), JSON.parse(JSON.stringify(vex)));
  });

  it('writes no element for the statements when the page has none', async () => {
    const [html] = await open({ statements: false }).saves('save-html');
    assert.equal(html?.includes('vex-statements'), false);
  });
});
