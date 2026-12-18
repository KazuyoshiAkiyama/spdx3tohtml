import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { mount } from '../src/app/mount.ts';
import { run } from '../src/cli/run.ts';
import { parseDocument } from '../src/model/document.ts';
import type { JsonObject } from '../src/model/json.ts';
import { listedText } from '../src/model/license-texts.ts';
import { DATA_CREDITS, LICENSE_LIST } from '../src/notice/declared.ts';
import { embeddedJson, licenseTexts, noticesJson, compressionsSettled } from './fixture.ts';

const LIST = licenseTexts();
const MIT = LIST.texts['MIT'] ?? '';
const CI = { type: 'CreationInfo', '@id': '_:ci', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:p'] };
const expression = (text: string): JsonObject => ({ type: 'simplelicensing_LicenseExpression', spdxId: `urn:${text.length}`, creationInfo: '_:ci', simplelicensing_licenseExpression: text });
const listed = (more: JsonObject): JsonObject => ({ type: 'expandedlicensing_ListedLicense', spdxId: 'urn:l', creationInfo: '_:ci', ...more });
const source = (...graph: JsonObject[]): string => JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [CI, ...graph] });

describe('the list in the package', () => {
  it('is the pinned version, has a text for every license, and is named in the notices', () => {
    assert.equal(LIST.version, LICENSE_LIST.version);
    assert.ok(Object.keys(LIST.texts).length > 700);
    assert.deepEqual(Object.entries(LIST.texts).filter(([, text]) => text.trim() === ''), []);
    assert.match(MIT, /Permission is hereby granted, free of charge/);
    assert.ok(DATA_CREDITS.some(({ name }) => name.includes(`SPDX License List ${LIST.version}`)));
  });
});

describe('the text of a license', () => {
  const found = (obj: JsonObject): string | undefined => listedText(LIST, obj)?.license;

  it('is found by one identifier of the list, in any case', () => {
    assert.deepEqual(listedText(LIST, expression('MIT')), { license: 'MIT', version: LIST.version, text: MIT });
    assert.equal(found(expression(' apache-2.0 ')), 'Apache-2.0');
    assert.equal(found(expression('GPL-2.0')), 'GPL-2.0');
  });

  it('is found for a listed license by its address or its name', () => {
    assert.equal(found(listed({ spdxId: 'http://spdx.org/licenses/EPL-2.0' })), 'EPL-2.0');
    assert.equal(found(listed({ spdxId: 'https://spdx.org/licenses/MIT.html', name: 'MIT License' })), 'MIT');
    assert.equal(found(listed({ name: 'ISC' })), 'ISC');
    assert.equal(found(listed({ name: 'My own license' })), undefined);
  });

  it('is not looked up for a compound expression, a LicenseRef, an exception, or an unknown identifier', () => {
    for (const text of ['MIT OR Apache-2.0', 'MIT AND ISC', '(MIT)', 'LicenseRef-MIT', 'DocumentRef-a:LicenseRef-MIT', 'GPL-2.0-only WITH Classpath-exception-2.0', 'Apache-2.0+', 'Classpath-exception-2.0', 'NOASSERTION', 'constructor', '__proto__', '']) {
      assert.equal(found(expression(text)), undefined, text);
    }
  });

  it('is not looked up when the document has one, or for a license of another class', () => {
    assert.equal(found(listed({ name: 'MIT', simplelicensing_licenseText: 'Our own copy' })), undefined);
    assert.equal(found(listed({ name: 'MIT', simplelicensing_licenseText: ' ' })), 'MIT');
    assert.equal(found({ ...listed({ name: 'MIT' }), type: 'expandedlicensing_CustomLicense' }), undefined);
    assert.equal(found({ type: 'software_Package', spdxId: 'urn:q', name: 'MIT' }), undefined);
  });
});

describe('--license-texts', () => {
  async function convert(argv: string[], input: string): Promise<{ code: number; out: string; err: string }> {
    const held = { out: '', err: '' };
    const [stdout, stderr] = [new PassThrough(), new PassThrough()];
    stdout.on('data', (chunk: Buffer) => { held.out += chunk.toString(); });
    stderr.on('data', (chunk: Buffer) => { held.err += chunk.toString(); });
    const code = await run([...argv, '-o', '-'], { stdin: [input], stdout, stderr, cwd: tmpdir(), stdinIsTTY: false }, { css: '', js: '', notices: noticesJson(), defaultConfig: '', licenseTexts });
    return { code, ...held };
  }
  const embedded = (html: string): unknown => JSON.parse(/<script type="application\/json" id="license-texts">(.*?)<\/script>/s.exec(html)?.[1] ?? 'null');

  it('is on by default, and embeds the texts that the document uses and no other', async () => {
    for (const argv of [[], ['--license-texts', 'on'], ['--view', 'graph'], ['--edit', 'off']]) {
      const { code, out, err } = await convert(argv, source(expression('MIT')));
      assert.deepEqual([code, err, embedded(out)], [0, '', { version: LIST.version, texts: { MIT } }], argv.join(' '));
    }
  });

  it('off embeds none, and the rest of the page stays the same', async () => {
    const on = (await convert([], source(expression('MIT')))).out;
    const off = (await convert(['--license-texts', 'off'], source(expression('MIT')))).out;
    assert.equal(embedded(off), null);
    assert.equal(on.replace(/\n<script type="application\/json" id="license-texts">.*?<\/script>/s, ''), off);
  });

  it('embeds each license once, also when an earlier element holds its own text, and none for a compound expression', async () => {
    const { out } = await convert([], source(listed({ name: 'MIT', simplelicensing_licenseText: 'Our own copy' }), expression('MIT'), listed({ name: 'mit' }), expression('ISC'), expression('MIT OR Zlib')));
    assert.deepEqual(embedded(out), { version: LIST.version, texts: { ISC: LIST.texts['ISC'], MIT } });
    assert.equal(embedded((await convert([], source(expression('MIT OR ISC')))).out), null);
  });

  it('embeds the texts of the licenses that the document names by one identifier of the list, and none for another form', async () => {
    const named: JsonObject[] = [
      ...[' apache-2.0 ', 'GPL-2.0', 'MIT OR Apache-2.0', 'MIT AND ISC', '(MIT)', 'LicenseRef-MIT', 'DocumentRef-a:LicenseRef-MIT', 'GPL-2.0-only WITH Classpath-exception-2.0', 'Apache-2.0+', 'Classpath-exception-2.0', 'NOASSERTION', 'constructor', '__proto__', '']
        .map((text, at) => ({ ...expression(text), spdxId: `urn:e${at}` })),
      listed({ spdxId: 'http://spdx.org/licenses/EPL-2.0' }),
      listed({ spdxId: 'https://spdx.org/licenses/BSD-2-Clause.html', name: 'BSD 2-Clause License' }),
      listed({ spdxId: 'urn:l-isc', name: 'ISC' }),
      listed({ spdxId: 'urn:l-own', name: 'My own license' }),
      listed({ spdxId: 'urn:l-text', name: 'Zlib', simplelicensing_licenseText: 'Our own copy' }),
      listed({ spdxId: 'urn:l-blank', name: 'Unlicense', simplelicensing_licenseText: ' ' }),
      { ...listed({ spdxId: 'urn:custom', name: '0BSD' }), type: 'expandedlicensing_CustomLicense' },
      { type: 'software_Package', spdxId: 'urn:q', creationInfo: '_:ci', name: 'WTFPL' },
    ];
    const texts = embedded((await convert([], source(...named))).out) as { texts: Record<string, string> };
    assert.deepEqual(Object.keys(texts.texts), ['Apache-2.0', 'BSD-2-Clause', 'EPL-2.0', 'GPL-2.0', 'ISC', 'Unlicense']);
  });

  it('changes nothing for a document without a listed license', async () => {
    const input = source(expression('LicenseRef-x'));
    assert.equal((await convert([], input)).out, (await convert(['--license-texts', 'off'], input)).out);
  });
});

describe('the details of a license', () => {
  const doc = source({ type: 'Person', spdxId: 'urn:p', creationInfo: '_:ci', name: 'p' }, expression('MIT'), expression('MIT OR ISC'));

  function open(withTexts: boolean, edit = false, text = doc) {
    const document = globalThis.document;
    const owner = document.defaultView as Window & typeof globalThis;
    document.body.replaceChildren();
    const root = document.createElement('div');
    owner.HTMLElement.prototype.focus = () => {};
    document.body.append(root);
    const used = { version: LIST.version, texts: { MIT } };
    mount({
      root,
      document: parseDocument(text),
      parts: { title: 't', css: '', js: '', notices: noticesJson(), ...(withTexts ? { licenseTexts: JSON.stringify(used) } : {}) },
      ...(withTexts ? { licenseTexts: used } : {}),
      ...(edit ? { mode: 'edit' as const } : {}),
      lang: 'en',
      searchDelay: 0,
      attachGraph: () => ({ update() {}, show() {}, setBoxSelect() {}, setConnect() {}, destroy() {} }),
    });
    const click = (target: Element | null | undefined): void => {
      assert.ok(target);
      target.dispatchEvent(new owner.Event('click', { bubbles: true, cancelable: true }));
    };
    click(root.querySelector('button[data-role="tab"][data-tab="licenses"]'));
    const choose = (name: string): void => click([...root.querySelectorAll('tbody tr')].find((row) => row.querySelector('td[data-column="name"]')?.textContent === name)?.querySelector('td[data-column="kind"]'));
    const dialog = root.querySelector<HTMLDialogElement>('dialog[data-role="saved-dialog"]');
    if (dialog) {
      dialog.showModal = () => dialog.setAttribute('open', '');
      dialog.close = () => dialog.removeAttribute('open');
    }
    const save = async (button: string): Promise<string> => {
      const blobs: Blob[] = [];
      const create = URL.createObjectURL;
      const proto: { click(this: HTMLAnchorElement): void } = Object.getPrototypeOf(document.createElement('a'));
      const original = proto.click;
      URL.createObjectURL = (blob: Blob): string => `blob:${blobs.push(blob)}`;
      proto.click = () => undefined;
      try {
        click(root.querySelector(`header button[data-role="${button}"]`));
        await compressionsSettled();
      } finally {
        URL.createObjectURL = create;
        proto.click = original;
      }
      assert.equal(blobs.length, 1);
      return await blobs[0]?.text() ?? '';
    };
    const press = (target: Element | null, key: string): void => {
      assert.ok(target);
      target.dispatchEvent(Object.assign(new owner.Event('keydown', { bubbles: true, cancelable: true }), { key }));
    };
    return { root, choose, save, press };
  }

  for (const edit of [false, true]) {
    it(`hold the text and its source, outside the properties of the element${edit ? ', in Edit mode too' : ''}`, () => {
      const { root, choose } = open(true, edit);
      choose('MIT');
      const part = root.querySelector('[data-role="listed-text"]');
      assert.equal(part?.querySelector('pre')?.textContent, MIT);
      assert.match(part?.querySelector('[data-role="listed-text-source"]')?.textContent ?? '', new RegExp(`SPDX License List ${LIST.version.replaceAll('.', '\\.')}`));
      assert.equal(root.querySelector('[data-key="simplelicensing_licenseText"]'), null);
      choose('MIT OR ISC');
      assert.equal(root.querySelector('[data-role="listed-text"]'), null);
    });
  }

  it('keep the license when Delete is pressed in its text', () => {
    const { root, choose, press } = open(true, true);
    choose('MIT');
    const licenses = (): number => root.querySelectorAll('tbody tr').length;
    for (const key of ['Delete', 'Backspace']) press(root.querySelector('[data-role="listed-text"] pre'), key);
    assert.equal(licenses(), 2);
    press(root.querySelector('tbody tr[aria-selected="true"]'), 'Delete');
    assert.equal(licenses(), 1);
  });

  it('hold no text of the list for a listed license that carries its own', () => {
    const { root, choose } = open(true, false, source(listed({ name: 'MIT', simplelicensing_licenseText: 'Our own copy' })));
    choose('MIT');
    assert.equal(root.querySelector('[data-role="listed-text"]'), null);
  });

  it('hold no text when the page has none', () => {
    const { root, choose } = open(false);
    choose('MIT');
    assert.equal(root.querySelector('[data-role="listed-text"]'), null);
  });
  it('are not written by Save JSON-LD, and stay in the page of Save HTML', async () => {
    const { choose, save } = open(true);
    choose('MIT');
    assert.equal(await save('save-json'), `${JSON.stringify(JSON.parse(doc), null, 2)}\n`);
    const html = await save('save-html');
    assert.match(html, /<script type="application\/json" id="license-texts">/);
    const data = embeddedJson(html);
    assert.equal(data.includes('Permission is hereby granted'), false);
  });
});
