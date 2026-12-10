import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDocument } from '../src/model/document.ts';
import { mount, type MountOptions } from '../src/app/mount.ts';

const SOURCE = JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'sample', rootElement: ['urn:p'] },
    { type: 'software_Package', spdxId: 'urn:p', name: 'pkg', software_packageVersion: '1.0' },
  ],
});

interface Picked {
  proposed: string;
  written: string | null;
}

// Mounts the page on a location and a save picker of the test. `choose`
// gives the name that the person picks for a proposed name, or null to
// cancel. Without `choose` the browser has no save picker.
function open(pathname: string, protocol: string, choose?: (proposed: string) => string | null) {
  const document = globalThis.document;
  const view = document.defaultView;
  if (!view) throw new Error('The document has no window');
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  const picks: Picked[] = [];
  const opened: string[] = [];
  let reloads = 0;
  const host: MountOptions['host'] = {
    location: { protocol, pathname, reload: () => { reloads += 1; } },
    open: (url) => opened.push(url),
    ...(choose ? {
      pick: async (proposed) => {
        const pick: Picked = { proposed, written: null };
        picks.push(pick);
        const name = choose(proposed);
        return name === null ? null : { name, write: async (content) => { pick.written = content; } };
      },
    } : {}),
  };
  const mounted = mount({
    root,
    document: parseDocument(SOURCE),
    parts: { title: 'spdx3tohtml', css: '', js: '' },
    searchDelay: 0,
    confirm: () => false,
    host,
    attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, destroy() {} }),
  });
  const find = <T extends Element = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const dialog = find<HTMLDialogElement>('dialog[data-role="saved-dialog"]');
  dialog.showModal = () => dialog.setAttribute('open', '');
  dialog.close = () => dialog.removeAttribute('open');
  // The DOM of the tests does not reflect the attribute in the property.
  Object.defineProperty(dialog, 'open', { get: () => dialog.hasAttribute('open') });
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
  // Changes the version of the package through its field in the inspector.
  const edit = (value: string): void => {
    click('button[data-role="mode-edit"]');
    const row = [...root.querySelectorAll<HTMLElement>('tbody tr')].find((item) => item.querySelector('td[data-column="name"]')?.textContent === 'pkg');
    assert.ok(row);
    row.dispatchEvent(new view.Event('click', { bubbles: true }));
    const field = find<HTMLTextAreaElement>('#inspector textarea[data-key="software_packageVersion"]');
    field.value = value;
    field.dispatchEvent(new view.Event('change', { bubbles: true }));
  };
  const unload = (): Event => {
    const event = new view.Event('beforeunload', { cancelable: true });
    view.dispatchEvent(event);
    return event;
  };
  // The save runs past the picker and the write, which are promises.
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  };
  return { root, view, mounted, find, click, key, edit, unload, settle, dialog, picks, opened, reloads: () => reloads };
}

// The names of the files that the fallback downloads, read from the anchor
// that the page clicks.
function downloads(owner: Document): { names: string[]; restore(): void } {
  const names: string[] = [];
  const proto: { click(this: HTMLAnchorElement): void } = Object.getPrototypeOf(owner.createElement('a'));
  const original = proto.click;
  proto.click = function click(this: HTMLAnchorElement): void {
    names.push(this.download);
  };
  return { names, restore: () => { proto.click = original; } };
}

describe('Save as', () => {
  it('shows the button as a toolbar icon that is always enabled, with or without a save picker', () => {
    for (const choose of [undefined, (name: string) => name]) {
      const { find, click } = open('/work/report.html', 'file:', choose);
      const button = find<HTMLButtonElement>('header button[data-role="save-as"]');
      assert.equal(button.disabled, false);
      assert.equal(button.hasAttribute('aria-disabled'), false);
      assert.ok(button.querySelector('svg.icon path'));
      assert.equal(button.getAttribute('aria-label'), 'Save as (Ctrl+S): choose a file and save this page with its edits');
      assert.equal(button.title, button.getAttribute('aria-label'));
      click('button[data-lang="ja"]');
      assert.match(button.getAttribute('aria-label') ?? '', /^名前を付けて保存 \(Ctrl\+S\)/);
      assert.ok(find('header button[data-role="save-json"]'));
      assert.ok(find('header button[data-role="save-html"]'));
    }
  });

  it('opens the picker every time with the name of the open file, and with .edited once the document is edited', async () => {
    const { click, edit, settle, picks, dialog } = open('/work/My%20report.html', 'file:', (name) => name);
    click('header button[data-role="save-as"]');
    await settle();
    assert.deepEqual(picks.map((pick) => pick.proposed), ['My report.html']);
    assert.match(picks[0]?.written ?? '', /^<!doctype html>/i);
    assert.match(picks[0]?.written ?? '', /"software_packageVersion": ?"1\.0"/);
    dialog.close();
    edit('2.0');
    click('header button[data-role="save-as"]');
    await settle();
    dialog.close();
    // No handle is kept: the picker opens again and proposes the name again.
    click('header button[data-role="save-as"]');
    await settle();
    assert.deepEqual(picks.map((pick) => pick.proposed), ['My report.html', 'My report.edited.html', 'My report.edited.html']);
    assert.match(picks[2]?.written ?? '', /"software_packageVersion": ?"2\.0"/);
  });

  it('takes the next number from a file that is already an edited one, and the title where the location names no HTML file', async () => {
    const numbered = open('/work/report.edited-2.html', 'file:', (name) => name);
    numbered.edit('2.0');
    numbered.click('header button[data-role="save-as"]');
    await numbered.settle();
    assert.deepEqual(numbered.picks.map((pick) => pick.proposed), ['report.edited-3.html']);
    const served = open('/', 'http:', (name) => name);
    served.edit('2.0');
    served.click('header button[data-role="save-as"]');
    await served.settle();
    assert.deepEqual(served.picks.map((pick) => pick.proposed), ['spdx3tohtml.edited.html']);
  });

  it('goes back to the plain name when Undo brings back the document that was read', async () => {
    const { click, edit, settle, picks, dialog } = open('/work/report.html', 'file:', (name) => name);
    edit('2.0');
    click('button[data-role="undo"]');
    click('header button[data-role="save-as"]');
    await settle();
    dialog.close();
    click('button[data-role="redo"]');
    click('header button[data-role="save-as"]');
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
    // While the dialog asks, the shortcut is taken and starts no second save.
    assert.equal(dialog.hasAttribute('open'), true);
    assert.equal(key('S', { metaKey: true }).defaultPrevented, true);
    await settle();
    assert.equal(picks.length, 1);
    dialog.close();
    key('S', { metaKey: true });
    await settle();
    assert.equal(picks.length, 2);
  });

  it('saves nothing and asks nothing when the person cancels the picker', async () => {
    const { click, edit, settle, picks, dialog, find } = open('/work/report.html', 'file:', () => null);
    edit('2.0');
    click('header button[data-role="save-as"]');
    await settle();
    assert.equal(picks.length, 1);
    assert.equal(dialog.hasAttribute('open'), false);
    assert.equal(find('[data-role="unsaved"]').hidden, false);
  });

  it('downloads under the same proposed name where the browser has no save picker', async () => {
    const { click, edit, key, settle, dialog, opened, reloads } = open('/work/report.html', 'file:');
    const seen = downloads(globalThis.document);
    try {
      click('header button[data-role="save-as"]');
      await settle();
      dialog.close();
      edit('2.0');
      key('s', { ctrlKey: true });
      await settle();
      assert.deepEqual(seen.names, ['report.html', 'report.edited.html']);
      // A download does not replace the open file, so the question is the optional one.
      assert.equal(dialog.dataset['kind'], 'other');
      click('button[data-role="saved-open"]');
      assert.equal(opened.length, 1);
      assert.equal(reloads(), 0);
    } finally {
      seen.restore();
    }
  });

  it('asks after a save under another name whether to open the file, and opens what was saved in a new tab', async () => {
    const { click, edit, settle, dialog, find, opened, reloads } = open('/work/report.html', 'file:', (name) => name);
    edit('2.0');
    assert.equal(find('[data-role="unsaved"]').hidden, false);
    click('header button[data-role="save-as"]');
    await settle();
    assert.equal(dialog.hasAttribute('open'), true);
    assert.equal(dialog.dataset['kind'], 'other');
    assert.equal(find('[data-role="saved-text"]').textContent, 'Saved as report.edited.html. Open the saved file?');
    assert.equal(find('button[data-role="saved-open"]').textContent, 'Open');
    assert.equal(find('button[data-role="saved-open"]').className, 'action');
    assert.equal(find('button[data-role="saved-decline"]').textContent, 'Do not open');
    assert.equal(find('[data-role="unsaved"]').hidden, true);
    click('button[data-lang="ja"]');
    assert.equal(find('[data-role="saved-text"]').textContent, 'report.edited.html として保存しました。保存したファイルを開きますか？');
    click('button[data-lang="en"]');
    click('button[data-role="saved-decline"]');
    assert.equal(dialog.hasAttribute('open'), false);
    assert.deepEqual(opened, []);
    click('header button[data-role="save-as"]');
    await settle();
    click('button[data-role="saved-open"]');
    assert.equal(dialog.hasAttribute('open'), false);
    assert.equal(opened.length, 1);
    assert.match(opened[0] ?? '', /^blob:/);
    assert.equal(reloads(), 0);
  });

  it('presses for reopening after a save over the open file, and reads a local file again from the disk', async () => {
    const { click, edit, settle, dialog, find, opened, reloads } = open('/work/report.html', 'file:', () => 'report.html');
    edit('2.0');
    click('header button[data-role="save-as"]');
    await settle();
    assert.equal(dialog.dataset['kind'], 'same');
    assert.match(find('[data-role="saved-text"]').textContent ?? '', /^Saved over report\.html, the file that is open\. Reopen it/);
    assert.equal(find('button[data-role="saved-open"]').textContent, 'Reopen');
    assert.equal(find('button[data-role="saved-open"]').className, 'primary');
    assert.equal(find('button[data-role="saved-decline"]').textContent, 'Stay on this page');
    click('button[data-role="saved-open"]');
    assert.equal(reloads(), 1);
    assert.deepEqual(opened, []);
  });

  it('shows what was saved in a new tab after a save over the open file of a page that is not a local file', async () => {
    const { click, settle, dialog, opened, reloads } = open('/pages/report.html', 'https:', () => 'report.html');
    click('header button[data-role="save-as"]');
    await settle();
    assert.equal(dialog.dataset['kind'], 'same');
    click('button[data-role="saved-open"]');
    assert.equal(reloads(), 0);
    assert.equal(opened.length, 1);
  });

  it('warns before the tab closes or reloads only while changes are unsaved', async () => {
    const { click, edit, unload, settle, dialog } = open('/work/report.html', 'file:', (name) => name);
    assert.equal(unload().defaultPrevented, false);
    edit('2.0');
    assert.equal(unload().defaultPrevented, true);
    click('button[data-role="undo"]');
    assert.equal(unload().defaultPrevented, false);
    click('button[data-role="redo"]');
    assert.equal(unload().defaultPrevented, true);
    click('header button[data-role="save-as"]');
    await settle();
    dialog.close();
    assert.equal(unload().defaultPrevented, false);
  });
});
