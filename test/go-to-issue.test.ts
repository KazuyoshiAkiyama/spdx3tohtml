import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mount, type MountOptions } from '../src/app/mount.ts';
import { START_NODE_LIMIT } from '../src/model/depth.ts';
import { graphOf, parseDocument } from '../src/model/document.ts';
import type { GraphElements } from '../src/model/presentation.ts';
import { documentElements } from '../src/model/drawn-graph.ts';
import { fixture } from './fixture.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { checkModelConformance, loadValidator, validateDocument } from './support/validation.ts';
import { freshRoot, openableDialogs, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { ROW } from './support/table-page.ts';

const INCOMPLETE = fixture('incomplete-sample.spdx.json');
const INFO = { type: 'CreationInfo', '@id': '_:info', specVersion: '3.0.1', created: '2026-01-01T00:00:00Z', createdBy: ['urn:ann'] };
const ANN = { type: 'Person', spdxId: 'urn:ann', name: 'Ann', creationInfo: '_:info' };

function source(objects: readonly object[], root: object = { '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld' }): string {
  return JSON.stringify({ ...root, '@graph': [INFO, ANN, ...objects] });
}

function open(json: string, options: { view?: 'table' | 'graph'; page?: MountOptions['page']; mode?: MountOptions['mode']; searchDelay?: number } = {}) {
  const document = globalThis.document;
  const view = document.defaultView;
  assert.ok(view);
  const root = freshRoot();
  let drawn: GraphElements | null = null;
  let focused: HTMLElement | null = null;
  view.HTMLElement.prototype.focus = function focus(this: HTMLElement): void { focused = this; };
  const centered: number[] = [];
  const doc = parseDocument(json);
  mount({
    root,
    document: doc,
    parts: pageParts(options.view ? { view: options.view } : {}),
    ...(options.page ? { page: options.page } : {}),
    ...(options.mode ? { mode: options.mode } : {}),
    searchDelay: options.searchDelay ?? 0,
    grid: mountPlainGrid,
    loadValidator,
    attachGraph: (_container, elements) => {
      drawn = elements;
      return fakeGraph({ update(next) { drawn = next; }, center(index) { centered.push(index); } });
    },
  });
  const all = (selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
  const find = (selector: string): HTMLElement => {
    const [found] = all(selector);
    assert.ok(found, selector);
    return found;
  };
  const fire = (target: Element, type: string): void => void target.dispatchEvent(new view.Event(type, { bubbles: true, cancelable: true }));
  const type = (selector: string, value: string): void => {
    const input = find(selector) as HTMLInputElement;
    input.value = value;
    fire(input, 'input');
  };
  return {
    doc, all, find, fire, type, centered,
    drawn: (index: number): boolean => drawn !== null && (drawn.nodes.some((node) => node.data.index === index) || drawn.edges.some((edge) => edge.data.index === index)),
    nodes: (): number => drawn?.nodes.length ?? 0,
    issue: (text: string): void => {
      const found = all('#validation button').find((item) => item.textContent?.includes(text));
      assert.ok(found, text);
      fire(found, 'click');
    },
    tab: (): string | null => find('[data-role="tab"][aria-selected="true"]').getAttribute('data-tab'),
    selectedRow: (): string | undefined => all(`${ROW}[aria-selected="true"]`)[0]?.dataset['key'],
    page: (): string | null => find('.shell').getAttribute('data-shown-view'),
    status: (): string => find('[data-role="bulk-status"]').textContent ?? '',
    focused: (): DOMStringMap => focused?.dataset ?? {},
    focusedText: (): string => focused?.textContent ?? '',
    at: (id: string): number => graphOf(doc).findIndex((obj) => obj['spdxId'] === id),
  };
}

describe('going from a validation issue to its row', () => {
  it('clears a search and a filter that each leave another row of one relationship', () => {
    const packages = ['q1', 'q2', 'q3'].map((name) => ({ type: 'software_Package', spdxId: `urn:${name}`, name, creationInfo: '_:info' }));
    const page = open(source([...packages, { type: 'Relationship', spdxId: 'urn:rel', creationInfo: '_:info', from: 'urn:q1', to: ['urn:q2', 'urn:q3'], relationshipType: 'nonsense' }]));
    page.fire(page.find('[data-role="tab"][data-tab="relationships"]'), 'click');
    page.fire(page.find('[data-role="column-filter"][data-filter-column="to"]'), 'click');
    page.type('[data-role="filter-contains"]', 'q3');
    page.fire(page.find('[data-role="filter-popup"]'), 'submit');
    page.type('[data-role="table-search"]', 'q2');
    assert.equal(page.all(ROW).length, 0);
    page.issue('/@graph/5');
    assert.ok(page.selectedRow());
  });

  for (const view of [undefined, 'table'] as const) {
    for (const list of ['schema-issues', 'model-issues'] as const) {
      it(`shows the tab and the row of the element for every row of ${list}${view ? ' on a page with only the table' : ''}`, () => {
        const page = open(INCOMPLETE, view ? { view } : {});
        const issues = list === 'schema-issues' ? validateDocument(page.doc) : checkModelConformance(page.doc);
        const buttons = page.all(`[data-role="${list}"] button`);
        assert.ok(issues.length > 3);
        assert.equal(buttons.length, issues.length);
        issues.forEach((issue, place) => {
          const button = buttons[place];
          assert.ok(button && issue.graphIndex !== null);
          page.fire(button, 'click');
          assert.ok(page.selectedRow(), button.textContent ?? '');
          const id = graphOf(page.doc)[issue.graphIndex]?.['spdxId'] ?? graphOf(page.doc)[issue.graphIndex]?.['@id'];
          assert.ok(page.find(`${ROW}[aria-selected="true"]`).innerHTML.includes(String(id)), button.textContent ?? '');
        });
      });
    }
  }

  it('applies a table search typed just before the move, and then takes it away', async () => {
    const page = open(INCOMPLETE, { searchDelay: 20 });
    page.fire(page.find('[data-tab="files"]'), 'click');
    page.type('input[data-role="table-search"]', 'orphan');
    page.issue('software_File https://example.org/spdx/incomplete-sample/file/unnamed: name is missing');
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(page.tab(), 'files');
    assert.ok(page.selectedRow());
    assert.equal((page.find('input[data-role="table-search"]') as HTMLInputElement).value, '');
  });

  it('takes away each search and filter that hides the row', () => {
    const page = open(INCOMPLETE);
    page.type('input[data-role="search"]', 'orphan');
    page.fire(page.find('[data-tab="files"]'), 'click');
    page.type('input[data-role="table-search"]', 'orphan');
    page.issue('software_File https://example.org/spdx/incomplete-sample/file/unnamed: name is missing');
    assert.equal(page.tab(), 'files');
    assert.ok(page.selectedRow());
    assert.equal((page.find('input[data-role="search"]') as HTMLInputElement).value, '');
  });

  it('focuses the property that the issue names, and the field to add it in Edit', () => {
    const page = open(INCOMPLETE, { mode: 'edit' });
    page.issue('must be equal to one of the allowed values');
    assert.equal(page.focused()['key'], 'relationshipType');
    page.issue('/@graph/6/verifiedUsing/0 must have required property');
    assert.equal(page.focused()['key'], 'verifiedUsing');
    page.issue("required property 'simplelicensing_licenseText'");
    assert.equal(page.focused()['key'], 'simplelicensing_licenseText');
  });

  it('goes to the element of the issue after a removal before it and after the undo', () => {
    const page = open(source([{ type: 'software_Package', spdxId: 'urn:p', name: 'first', creationInfo: '_:info' }, { type: 'software_Package', spdxId: 'urn:q', name: 5, creationInfo: '_:info' }]), { mode: 'edit' });
    openableDialogs(globalThis.document.body);
    const follow = (at: number): boolean => {
      page.issue(`/@graph/${at}/name must be string`);
      return page.find(`${ROW}[aria-selected="true"]`).innerHTML.includes('urn:q');
    };
    assert.ok(follow(3));
    page.fire(page.find(ROW), 'click');
    page.fire(page.find('[data-role="delete-object"]'), 'click');
    page.fire(page.find('[data-role="confirm-yes"]'), 'click');
    assert.ok(follow(2));
    page.fire(page.find('button[data-role="undo"]'), 'click');
    assert.ok(follow(3));
  });

  it('goes from an inline element to the object that holds it, and to the property that holds it', () => {
    const page = open(source([
      { type: 'software_Package', spdxId: 'urn:p', name: 'holder', creationInfo: '_:info', suppliedBy: { type: 'software_Package', spdxId: 'urn:inline', creationInfo: '_:info' } },
    ]));
    page.issue('software_Package urn:inline: name is missing');
    assert.equal(page.tab(), 'packages');
    assert.ok(page.find(`${ROW}[aria-selected="true"]`).textContent?.includes('holder'));
    assert.equal(page.focused()['key'], 'suppliedBy');
  });
});

describe('going from an issue at the root', () => {
  it('opens the Document tab from the graph and focuses the property', () => {
    const page = open(source([], {}), { page: 'graph' });
    page.issue("must have required property '@context'");
    assert.equal(page.page(), 'table');
    assert.equal(page.tab(), 'document');
    assert.equal(page.focused()['rootProperty'], '@context');
  });

  it('focuses a property of the root that the schema does not allow, and not one of the SpdxDocument', () => {
    const json = source([{ type: 'SpdxDocument', spdxId: 'urn:doc', name: 'inner', creationInfo: '_:info', rootElement: ['urn:ann'] }], { '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', name: 'outer' });
    const page = open(json);
    page.issue('unevaluated properties: name');
    assert.equal(page.focused()['rootProperty'], 'name');
    assert.match(page.focusedText(), /outer/);
  });

  it('lists an issue of the root once beside the issues of a member, and not their repetition at the root', () => {
    const member = [
      '/@graph/2/name must be string',
      '/@graph/2 must NOT have unevaluated properties: type',
      '/@graph/2 must NOT have unevaluated properties: spdxId',
      '/@graph/2 must NOT have unevaluated properties: name',
      '/@graph/2 must NOT have unevaluated properties: creationInfo',
    ];
    const roots: [object, string][] = [
      [{}, " must have required property '@context'"],
      [{ '@context': 'https://example.com/x' }, '/@context must be equal to constant: https://spdx.org/rdf/3.0.1/spdx-context.jsonld'],
      [{ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', foo: 1 }, ' must NOT have unevaluated properties: foo'],
    ];
    for (const [root, issue] of roots) {
      const page = open(source([{ type: 'software_Package', spdxId: 'urn:x:p', name: 5, creationInfo: '_:info' }], root));
      assert.deepEqual(page.all('[data-role="schema-issues"] button').map((button) => button.textContent), [...member, issue]);
    }
  });

  it('centers the SpdxDocument on a page with only the graph, and says so when there is none', () => {
    const withDocument = open(source([{ type: 'SpdxDocument', spdxId: 'urn:doc', name: 'inner', creationInfo: '_:info', rootElement: ['urn:ann'] }], {}), { view: 'graph' });
    withDocument.issue("must have required property '@context'");
    assert.deepEqual(withDocument.centered, [withDocument.at('urn:doc')]);
    const without = open(source([], {}), { view: 'graph' });
    without.issue("must have required property '@context'");
    assert.match(without.status(), /whole document/);
    assert.deepEqual(without.centered, []);
  });
});

describe('going from a validation issue to its node', () => {
  for (const view of [undefined, 'graph'] as const) {
    it(`centers what the graph draws and names what it does not draw${view ? ', on a page with only the graph' : ''}`, () => {
      const page = open(INCOMPLETE, view ? { view } : { page: 'graph' });
      page.issue('software_File https://example.org/spdx/incomplete-sample/file/unnamed: name is missing');
      assert.deepEqual(page.centered, [10]);
      assert.ok(page.drawn(10));
      assert.equal(page.status(), '');
      page.issue("/@graph/20 must have required property 'to'");
      assert.deepEqual(page.centered, [10]);
      assert.match(page.status(), /does not draw this Relationship/);
      assert.equal(page.page(), 'graph');
    });
  }

  it('keeps the graph of the shown view when it asks whether the other view draws an element', () => {
    const page = open(INCOMPLETE, { page: 'graph' });
    const shown = documentElements(page.doc, 'simplified');
    page.issue("/@graph/20 must have required property 'to'");
    assert.match(page.status(), /does not draw this Relationship/);
    assert.equal(documentElements(page.doc, 'simplified'), shown);
  });

  it('brings back an element that a search or a neighbor graph hides', () => {
    const page = open(INCOMPLETE, { page: 'graph' });
    page.type('input[data-role="search"]', 'orphan');
    assert.equal(page.drawn(10), false);
    page.issue('file/unnamed: name is missing');
    assert.ok(page.drawn(10));
    page.fire(page.find('#details-panel [data-role="show-neighbors"]'), 'click');
    assert.equal(page.drawn(7), false);
    page.issue('intent-model: releaseTime is missing');
    assert.ok(page.drawn(7));
    assert.equal(page.centered.at(-1), 7);
  });

  it('adds a node and a relationship that the node limit left out, and not the whole level', () => {
    const files = Array.from({ length: START_NODE_LIMIT + 200 }, (_item, at) => ({ type: 'software_File', spdxId: `urn:f${at}`, creationInfo: '_:info', ...(at === START_NODE_LIMIT + 100 ? {} : { name: `f${at}` }) }));
    const page = open(source([
      { type: 'SpdxDocument', spdxId: 'urn:doc', name: 'd', creationInfo: '_:info', rootElement: ['urn:p'] },
      { type: 'software_Package', spdxId: 'urn:p', name: 'p', creationInfo: '_:info', software_packageVersion: '1' },
      { type: 'Relationship', spdxId: 'urn:contains', creationInfo: '_:info', from: 'urn:p', to: files.map((file) => file.spdxId), relationshipType: 'contains', completeness: 'wrong' },
      ...files,
    ]), { page: 'graph' });
    const nameless = page.at(`urn:f${START_NODE_LIMIT + 100}`);
    const before = page.nodes();
    assert.ok(before < START_NODE_LIMIT);
    assert.equal(page.drawn(nameless), false);
    assert.equal(page.drawn(page.at('urn:contains')), false);
    page.issue('/completeness');
    assert.ok(page.drawn(page.at('urn:contains')));
    assert.equal(page.nodes(), before + 1);
    page.issue(`urn:f${START_NODE_LIMIT + 100}: name is missing`);
    assert.ok(page.drawn(nameless));
    assert.equal(page.nodes(), before + 2);
    assert.deepEqual(page.centered, [page.at('urn:contains'), nameless]);
  });
});

describe('the validation section', () => {
  it('is marked done once its result is in the page', () => {
    const section = open(source([])).find('#validation');
    assert.equal(section.dataset['state'], 'done');
    assert.ok(section.querySelector('[data-role="schema-issues"]'));
  });
});
