import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { graphOf, parseDocument, type SpdxDocument } from '../src/model/document.ts';
import type { JsonObject } from '../src/model/json.ts';
import { JUSTIFICATIONS } from '../src/model/judgment.ts';
import { parseOpenVex } from '../src/model/openvex.ts';
import type { VexStatement } from '../src/model/vex.ts';
import { IMAGE_ID } from '../src/html/documents.ts';
import { compressionsSettled } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { fakeHistory } from './support/fake-history.ts';
import { mount, type MountOptions } from './support/mount.ts';
import { finder, freshRoot, messages, openableDialogs, pageParts } from './support/page.ts';
import { jsonInPage } from './support/page-json.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { checkModelConformance, loadValidator, validateDocument } from './support/validation.ts';

const NS = 'https://example.org/t/', NOW = '2026-12-30T00:00:00Z', INFO = { creationInfo: '_:c' };
const packaged = (name: string): JsonObject => ({ type: 'software_Package', spdxId: NS + name, ...INFO, name, software_packageUrl: `pkg:npm/${name}@1` });
const joins = (from: string, relationshipType: string, to: string[], more: JsonObject = {}): JsonObject => ({ type: 'Relationship', spdxId: `${NS}${from}-${relationshipType}`, ...INFO, from: NS + from, relationshipType, to: to.map((name) => NS + name), ...more });
const vulnerability = (id: string, name: string): JsonObject => ({ type: 'security_Vulnerability', spdxId: NS + id, ...INFO, name });
const AFFECTED: JsonObject = { type: 'security_VexAffectedVulnAssessmentRelationship', security_actionStatement: 'Update' };
const CREATED: JsonObject[] = [{ type: 'CreationInfo', '@id': '_:c', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: [`${NS}me`] }, { type: 'Person', spdxId: `${NS}me`, ...INFO, name: 'Me' }];

// app needs lib, which needs util. lib has CVE-2026-0001, util has CVE-2026-0003 by OpenVEX alone.
function documentOf(...more: JsonObject[]): string {
  const elements = [...CREATED.slice(1), packaged('app'), packaged('lib'), packaged('util'), joins('app', 'dependsOn', ['lib']), joins('lib', 'dependsOn', ['util']), vulnerability('v1', 'CVE-2026-0001'), vulnerability('v2', 'CVE-2026-0002'), ...more];
  return JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [CREATED[0], ...elements, { type: 'SpdxDocument', spdxId: `${NS}doc`, ...INFO, name: 'doc', rootElement: [`${NS}app`], element: elements.map((element) => element['spdxId']!), profileConformance: ['core', 'software', 'security'] }] });
}
const SAMPLE = documentOf(joins('v1', 'affects', ['lib'], AFFECTED));
const stated = (name: string, timestamp: string, status = 'affected', vulnerabilityName = 'CVE-2026-0003'): readonly VexStatement[] => parseOpenVex(JSON.stringify({
  '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://example.org/vex', author: 'a', timestamp, version: 1, statements: [{ vulnerability: { name: vulnerabilityName }, status, action_statement: 'Wait', products: [{ '@id': `pkg:npm/${name}@1` }] }],
}), 'a.json');
const VEX = stated('util', '2026-02-01T00:00:00Z');

function open(source = SAMPLE, vex = VEX, extra: Partial<MountOptions> = {}) {
  const document = globalThis.document, view = document.defaultView!, root = freshRoot(extra.lang), find = finder(root);
  mount({ root, document: parseDocument(source), vex, parts: pageParts({ vex: JSON.stringify(vex), ...extra.parts }), mode: 'edit', searchDelay: 0, nav: fakeHistory('#page=packages').host, now: () => new Date(NOW), grid: mountPlainGrid, loadValidator, attachGraph: () => fakeGraph({}), ...extra });
  openableDialogs(root);
  const fire = (target: Element, type: string): void => void target.dispatchEvent(new view.Event(type, { bubbles: true, cancelable: true }));
  const click = (selector: string): void => fire(find(selector), 'click');
  const texts = (selector: string): string[] => [...root.querySelectorAll(selector)].map((one) => one.textContent!);
  const files = async (role: string): Promise<string> => {
    const { createObjectURL } = URL, link: { click(): void } = Object.getPrototypeOf(document.createElement('a')), original = link.click;
    let blob: Blob | undefined;
    URL.createObjectURL = (made: Blob) => {
      blob = made;
      return 'blob:test';
    };
    link.click = () => undefined;
    try {
      click(`button[data-role="${role}"]`);
      await compressionsSettled();
    } finally {
      URL.createObjectURL = createObjectURL;
      link.click = original;
    }
    assert.ok(blob, role);
    return blob.text();
  };
  return {
    root, find, click, texts,
    card(name: string): void { fire([...root.querySelectorAll('[data-role="card-row"]')].find((row) => row.querySelector('strong')?.textContent === name)!, 'click'); },
    open(name: string): void { fire([...root.querySelectorAll('[data-role="card-row"]')].find((row) => row.querySelector('strong')?.textContent === name)!.querySelector('.card-mark')!, 'click'); },
    // Presses the button that says this to a screen reader.
    press(label: string): void {
      const found = [...root.querySelectorAll('button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent) === label);
      assert.ok(found, `${label} is not one of ${[...root.querySelectorAll('button')].map((button) => button.getAttribute('aria-label') ?? button.textContent).join()}`);
      fire(found, 'click');
    },
    labels: (role: string): (string | null)[] => [...root.querySelectorAll(`button[data-role="${role}"]`)].map((button) => button.getAttribute('aria-label')),
    choose(role: string, name: string): void {
      const select = find<HTMLSelectElement>(`[data-role="judgment-${role}"]`), options = [...select.options], option = options.find(({ textContent }) => textContent === name);
      assert.ok(option, `${name} is not one of ${options.map(({ textContent }) => textContent).join()}`);
      option.selected = true;
      fire(select, 'change');
    },
    write(role: string, value: string): void { find<HTMLTextAreaElement>(`[data-role="judgment-${role}"]`).value = value; },
    save: (): void => click('[data-role="judgment-save"]'),
    dialog: (): HTMLDialogElement => find<HTMLDialogElement>('dialog[data-role="judgment-dialog"]'),
    // The fields that the dialog shows.
    fields: (): string[] => ['status', 'justification', 'impact', 'action', 'notes', 'choice'].filter((role) => !find<HTMLElement>(`[data-role="judgment-${role}"]`).hidden),
    of: (role: 'card-vulnerability' | 'card-reaching'): string[] => texts(`[data-role="${role}"] .card-member-name`),
    colors: (): Record<string, string> => Object.fromEntries([...root.querySelectorAll('[data-role="card-row"]')].map((row) => [row.querySelector('strong')!.textContent!, row.querySelector('.card')!.getAttribute('data-impact') ?? ''])),
    noUndo: (): boolean => find<HTMLButtonElement>('button[data-role="undo"]').disabled,
    json: async (): Promise<SpdxDocument> => parseDocument(await files('export-json')),
    html: (): Promise<string> => files('export-html'),
  };
}
const assessments = (doc: SpdxDocument): string[] => graphOf(doc).filter((one) => String(one['type']).startsWith('security_Vex')).map((one) => `${String(one['type']).slice(12, -26)} ${String([one['to']].flat()[0]).slice(NS.length)}`);
const isValid = (doc: SpdxDocument): void => assert.deepEqual([validateDocument(doc), checkModelConformance(doc)], [[], []]);

describe('the judgment of a row in the package tree', () => {
  it('changes the status with its justification, the colors and what reaches other cards at once, in one step', async () => {
    const page = open();
    page.card('lib');
    assert.deepEqual(page.colors(), { app: '', lib: 'affected' });
    page.card('app');
    assert.deepEqual(page.of('card-reaching').length, 2);
    page.card('lib');
    page.press('Edit judgment: CVE-2026-0001 in lib');
    assert.deepEqual([page.dialog().open, page.find('#judgment-title').textContent, page.fields()], [true, 'CVE-2026-0001 in lib', ['status', 'action', 'notes']]);
    page.choose('status', 'not_affected');
    assert.deepEqual(page.fields(), ['status', 'justification', 'impact', 'notes']);
    page.save();
    assert.deepEqual([page.dialog().open, page.find('[data-role="judgment-error"]').textContent], [true, messages('en', ['judgmentNeedsReason'])]);
    page.choose('justification', 'vulnerableCodeNotPresent');
    page.save();
    assert.equal(page.dialog().open, false);
    assert.deepEqual(page.of('card-vulnerability'), ['CVE-2026-0001 not_affectedvulnerableCodeNotPresent']);
    assert.equal(page.colors()['lib'], 'absent');
    page.card('app');
    assert.deepEqual(page.of('card-reaching').length, 1);
    const saved = await page.json();
    isValid(saved);
    assert.deepEqual(assessments(saved), ['NotAffected lib']);
    page.click('button[data-role="undo"]');
    page.card('app');
    assert.deepEqual([page.colors()['lib'], page.of('card-reaching').length, page.noUndo()], ['affected', 2, true]);
    page.click('button[data-role="redo"]');
    assert.equal(page.colors()['lib'], 'absent');
  });

  it('offers the justifications of the schema', () => {
    const page = open();
    page.card('lib');
    page.press('Edit judgment: CVE-2026-0001 in lib');
    assert.deepEqual(page.texts('[data-role="judgment-justification"] option'), ['', ...JUSTIFICATIONS]);
  });

  it('makes no edit without a change, and none on Cancel', () => {
    const page = open();
    page.card('lib');
    page.press('Edit judgment: CVE-2026-0001 in lib');
    page.save();
    assert.deepEqual([page.dialog().open, page.noUndo()], [false, true]);
    page.press('Edit judgment: CVE-2026-0001 in lib');
    page.choose('status', 'fixed');
    page.click('[data-role="judgment-cancel"]');
    assert.deepEqual([page.dialog().open, page.noUndo()], [false, true]);
  });

  it('starts from what the OpenVEX statement says, and writes only this one into the document', async () => {
    const other = stated('lib', '2026-02-01T00:00:00Z', 'fixed', 'CVE-2026-0002'), page = open(SAMPLE, [...VEX, ...other]);
    page.open('lib');
    page.card('util');
    page.press('Edit judgment: CVE-2026-0003 in util');
    assert.equal(page.find<HTMLTextAreaElement>('[data-role="judgment-action"]').value, 'Wait');
    page.choose('status', 'fixed');
    page.save();
    assert.deepEqual(page.of('card-vulnerability'), ['CVE-2026-0003 fixed']);
    const saved = await page.json();
    isValid(saved);
    assert.deepEqual(assessments(saved), ['Affected lib', 'Fixed util']);
  });

  it('adds one for the package of the card from a row of a dependency, and both stay', () => {
    const page = open();
    page.card('app');
    page.press('Add judgment: CVE-2026-0001 in app');
    assert.equal(page.find<HTMLSelectElement>('[data-role="judgment-status"]').value, 'under_investigation');
    page.choose('status', 'fixed');
    page.save();
    assert.deepEqual([page.of('card-vulnerability'), page.of('card-reaching').map((text) => text.slice(0, 22))], [['CVE-2026-0001 fixed'], ['CVE-2026-0001 affected', 'CVE-2026-0003 affected']]);
    assert.ok(page.labels('card-judge').includes('Edit judgment: CVE-2026-0001 in app'));
  });

  it('adds one for a vulnerability that the card does not have, also of an OpenVEX file alone', async () => {
    const page = open();
    page.card('lib');
    page.press('Add judgment: lib');
    assert.deepEqual(page.texts('[data-role="judgment-choice"] option'), ['CVE-2026-0002', 'CVE-2026-0003']);
    page.save();
    assert.equal(page.find('[data-role="judgment-error"]').textContent, messages('en', ['judgmentNeedsChoice']));
    page.choose('choice', 'CVE-2026-0003');
    page.save();
    assert.deepEqual(page.of('card-vulnerability'), ['CVE-2026-0001 affected', 'CVE-2026-0003 under_investigation']);
    const saved = await page.json();
    isValid(saved);
    assert.deepEqual(assessments(saved), ['Affected lib', 'UnderInvestigation lib']);
  });

  it('starts anew each time, without the message, the notes and the search of the last one', () => {
    const page = open();
    page.card('lib');
    page.press('Edit judgment: CVE-2026-0001 in lib');
    page.write('notes', 'Of the last one');
    page.choose('status', 'not_affected');
    page.save();
    assert.notEqual(page.find('[data-role="judgment-error"]').textContent, '');
    page.click('[data-role="judgment-cancel"]');
    const left = (): string[] => [page.find('[data-role="judgment-error"]').textContent!, ...['notes', 'search'].map((role) => page.find<HTMLInputElement>(`[data-role="judgment-${role}"]`).value)];
    page.press('Edit judgment: CVE-2026-0001 in lib');
    assert.deepEqual(left(), ['', '', '']);
    page.click('[data-role="judgment-cancel"]');
    page.press('Add judgment: lib');
    page.write('search', 'CVE');
    page.click('[data-role="judgment-cancel"]');
    page.press('Add judgment: lib');
    assert.deepEqual(left(), ['', '', '']);
  });

  it('is asked in Japanese on a Japanese page', () => {
    const page = open(SAMPLE, VEX, { lang: 'ja' });
    page.card('lib');
    page.press('判断を編集: lib での CVE-2026-0001');
    assert.deepEqual(page.texts('dialog[data-role="judgment-dialog"] menu button'), [messages('ja', ['cancel']), messages('ja', ['judgmentSave'])]);
  });

  it('keeps the row shown that the new status moves to the end of the list', () => {
    const many = Array.from({ length: 6 }, (_, at) => [vulnerability(`w${at}`, `CVE-2026-100${at}`), joins(`w${at}`, 'affects', ['lib'], AFFECTED)]).flat(), page = open(documentOf(...many));
    page.card('lib');
    page.press('Edit judgment: CVE-2026-1000 in lib');
    page.choose('status', 'fixed');
    page.save();
    assert.equal(page.of('card-vulnerability').at(-1), 'CVE-2026-1000 fixed');
  });

  it('shows a new row that comes after the first ones of the list', () => {
    const many = Array.from({ length: 6 }, (_, at) => [vulnerability(`w${at}`, `CVE-2026-100${at}`), joins(`w${at}`, 'affects', ['lib'], AFFECTED)]).flat(), page = open(documentOf(...many));
    page.card('lib');
    page.press('Add judgment: lib');
    page.choose('choice', 'CVE-2026-0001');
    page.save();
    assert.equal(page.of('card-vulnerability').at(-1), 'CVE-2026-0001 under_investigation');
  });
});

describe('the place of a card after a judgment', () => {
  it('stays, with the branches that were open', () => {
    // app leads to util on two ways, of which the page opens the one through lib by itself.
    const page = open(documentOf(joins('v1', 'affects', ['lib', 'util'], AFFECTED), packaged('way'), joins('app', 'dependsOn', ['way']), joins('way', 'dependsOn', ['util']))), all = () => [...page.root.querySelectorAll<HTMLElement>('[data-role="card-row"]')];
    const places = (): string[] => all().map((row) => `${row.getAttribute('aria-level')} ${row.querySelector('strong')?.textContent}${row.getAttribute('aria-selected') === 'true' ? ' chosen' : ''}`);
    page.open('lib');
    page.open('way');
    all().at(-1)!.dispatchEvent(new globalThis.document.defaultView!.Event('click', { bubbles: true }));
    const before = places();
    assert.deepEqual(before, ['1 app', '2 lib', '3 util', '2 way', '3 util chosen']);
    page.press('Edit judgment: CVE-2026-0001 in util');
    page.choose('status', 'fixed');
    page.save();
    assert.deepEqual(places(), before);
    page.click('button[data-role="undo"]');
    assert.deepEqual(places(), before);
  });
});

describe('the details of a vulnerability', () => {
  const REST = joins('v1', 'hasAssessmentFor', ['lib'], { type: 'security_CvssV3VulnAssessmentRelationship', security_score: 9.8, security_severity: 'critical', security_vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' });
  const details = (hash: string, extra: Partial<MountOptions> = {}) => open(documentOf(joins('v1', 'affects', ['lib', 'util'], AFFECTED), REST), VEX, { nav: fakeHistory(`#el=${encodeURIComponent(NS + hash)}`).host, ...extra });
  const packages = (page: ReturnType<typeof open>): string[] => page.texts('[data-role="details-packages"] .card-member-name');

  it('list its packages, of which each changes alone, and leave the score as it is', async () => {
    const page = details('v1');
    assert.deepEqual(packages(page), ['lib affected', 'util affected']);
    page.press('Edit judgment: util');
    assert.equal(page.find('#judgment-title').textContent, 'CVE-2026-0001 in util');
    page.choose('status', 'fixed');
    page.save();
    assert.deepEqual(packages(page), ['lib affected', 'util fixed']);
    const saved = await page.json();
    isValid(saved);
    assert.deepEqual(assessments(saved), ['Affected lib', 'Fixed util']);
    assert.equal(JSON.stringify(graphOf(saved).find((one) => one['spdxId'] === REST['spdxId'])), JSON.stringify(REST));
  });

  it('tell packages of one name apart', () => {
    const page = open(documentOf({ ...packaged('lib'), spdxId: `${NS}lib-2` }, joins('v1', 'affects', ['lib', 'lib-2', 'util'], AFFECTED)), [], { nav: fakeHistory(`#el=${encodeURIComponent(`${NS}v1`)}`).host });
    assert.deepEqual(packages(page), [`lib (${NS}lib) affected`, `lib (${NS}lib-2) affected`, 'util affected']);
    assert.deepEqual(page.labels('details-judge'), [`Edit judgment: lib (${NS}lib)`, `Edit judgment: lib (${NS}lib-2)`, 'Edit judgment: util']);
  });

  it('tell a package apart that has @id in place of spdxId', () => {
    const { spdxId, ...rest } = packaged('lib-2'), page = open(documentOf(joins('v1', 'affects', ['lib', 'lib-2'], AFFECTED)).replace('"@graph":[', `"@graph":[${JSON.stringify({ ...rest, '@id': spdxId, name: 'lib' })},`), [], { nav: fakeHistory(`#el=${encodeURIComponent(`${NS}v1`)}`).host });
    assert.deepEqual(packages(page).sort(), [`lib (${NS}lib) affected`, `lib (${NS}lib-2) affected`]);
  });

  it('add a package that is not in the list, which a search finds', () => {
    const page = details('v1');
    page.press('Add judgment');
    assert.deepEqual(page.texts('[data-role="judgment-choice"] option'), [`app (${NS}app)`]);
    page.choose('choice', `app (${NS}app)`);
    page.save();
    assert.deepEqual(packages(page).sort(), ['app under_investigation', 'lib affected', 'util affected']);
    const other = details('v2');
    other.press('Add judgment');
    other.write('search', 'LI');
    other.root.querySelector('[data-role="judgment-search"]')!.dispatchEvent(new globalThis.document.defaultView!.Event('input'));
    assert.deepEqual(other.texts('[data-role="judgment-choice"] option'), [`lib (${NS}lib)`]);
  });

  it('show the list without a button on a page without Edit mode, and none for a package', () => {
    const page = details('v1', { parts: pageParts({ edit: false }) });
    assert.deepEqual([packages(page).length, page.root.querySelector('[data-role="details-judge"], [data-role="details-add-judgment"]')], [2, null]);
    assert.equal(details('lib').root.querySelector('[data-role="details-packages"]'), null);
  });
});

describe('who can judge', () => {
  it('sees in View mode how to start, and no dialog', () => {
    const page = open(SAMPLE, VEX, { mode: 'view' });
    page.card('lib');
    page.press('Edit judgment: CVE-2026-0001 in lib');
    assert.deepEqual([page.dialog().open, page.find<HTMLElement>('[data-role="view-notice"]').hidden], [false, false]);
  });

  it('finds no button on a page without Edit mode', () => {
    const page = open(SAMPLE, VEX, { parts: pageParts({ edit: false }) });
    page.card('lib');
    assert.deepEqual([page.of('card-vulnerability').length, page.root.querySelector('[data-role="card-judge"], [data-role="card-add-judgment"]')], [1, null]);
  });
});

describe('a judgment in the exported files', () => {
  async function judged(status: string): Promise<{ page: ReturnType<typeof open>; saved: string }> {
    const page = open();
    page.open('lib');
    page.card('util');
    page.press('Edit judgment: CVE-2026-0003 in util');
    page.choose('status', status);
    page.save();
    return { page, saved: JSON.stringify((await page.json()).root) };
  }
  const shownAgain = (saved: string, vex: readonly VexStatement[]): string[] => {
    const page = open(saved, vex);
    page.open('lib');
    page.card('util');
    return page.of('card-vulnerability');
  };

  it('counts when the same OpenVEX file is given again, until a newer one says something else', async () => {
    const { saved } = await judged('fixed');
    assert.deepEqual(shownAgain(saved, VEX), ['CVE-2026-0003 fixed']);
    assert.deepEqual(shownAgain(saved, stated('util', '9999-01-01T00:00:00Z')), ['CVE-2026-0003 affected']);
  });

  it('leaves the statement in force over an assessment that this tool did not edit, also a later one', () => {
    const source = documentOf(vulnerability('v3', 'CVE-2026-0003'), joins('v3', 'fixedIn', ['util'], { type: 'security_VexFixedVulnAssessmentRelationship', security_modifiedTime: NOW }));
    assert.deepEqual(shownAgain(source, VEX), ['CVE-2026-0003 affected']);
  });

  it('shows the same in the exported page', async () => {
    const { page } = await judged('fixed');
    assert.deepEqual(shownAgain(jsonInPage(await page.html(), IMAGE_ID.main)!, VEX), ['CVE-2026-0003 fixed']);
  });
});

describe('a partial document, which has VEX assessments and no Sbom', () => {
  const vex = [joins('v1', 'affects', ['lib'], AFFECTED), joins('v2', 'affects', ['far'], AFFECTED)], elements = [CREATED[1]!, packaged('lib'), packaged('util'), vulnerability('v1', 'CVE-2026-0001'), vulnerability('v2', 'CVE-2026-0002'), ...vex];
  const PARTIAL = JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [
    { ...CREATED[0], comment: 'Converted from the OpenVEX document https://example.org/vex' }, ...elements,
    { type: 'SpdxDocument', spdxId: `${NS}doc`, ...INFO, name: 'doc', rootElement: vex.map((one) => one['spdxId']!), element: elements.map((one) => one['spdxId']!), profileConformance: ['security'], import: [{ type: 'ExternalMap', externalSpdxId: `${NS}far` }] },
  ] });
  const isPartial = (doc: SpdxDocument): boolean => !graphOf(doc).some((one) => one['type'] === 'software_Sbom') && JSON.stringify(graphOf(doc).find((one) => one['type'] === 'SpdxDocument')?.['profileConformance']) === '["security"]';
  const buttons = (page: ReturnType<typeof open>): string[] => [...page.root.querySelectorAll('[data-role="card-details"] button')].map((button) => button.getAttribute('aria-label') ?? button.textContent!);

  it('shows the same as with an Sbom, takes judgments, and stays partial', async () => {
    const whole = parseDocument(PARTIAL), graph = graphOf(whole), named = graph.at(-1)!;
    named['profileConformance'] = ['core', 'software', 'security'];
    graph.push({ type: 'software_Sbom', spdxId: `${NS}sbom`, ...INFO, element: [`${NS}lib`], rootElement: [`${NS}lib`] });
    const seen = [JSON.stringify(whole.root), PARTIAL].map((source) => {
      const page = open(source, []);
      page.card('lib');
      return [buttons(page), page.of('card-vulnerability'), page.root.querySelectorAll('[role="alert"]:not(:empty), .view-notice:not([hidden])').length];
    });
    assert.deepEqual(seen[1], seen[0]);
    const page = open(PARTIAL, []);
    page.card('lib');
    page.press('Edit judgment: CVE-2026-0001 in lib');
    page.choose('status', 'fixed');
    page.save();
    page.card('util');
    page.press('Add judgment: util');
    page.choose('choice', 'CVE-2026-0002');
    page.save();
    const saved = await page.json();
    isValid(saved);
    assert.deepEqual([isPartial(parseDocument(PARTIAL)), isPartial(saved), assessments(saved)], [true, true, ['Fixed lib', 'Affected far', 'UnderInvestigation util']]);
  });

  it('shows a package that it names only by an id, without a button to judge it', () => {
    const page = open(PARTIAL, [], { nav: fakeHistory(`#el=${encodeURIComponent(`${NS}v2`)}`).host });
    assert.equal(page.root.querySelector('[data-role="details-judge"]'), null);
    assert.ok(page.root.querySelector('[data-role="details-add-judgment"]'));
  });
});
