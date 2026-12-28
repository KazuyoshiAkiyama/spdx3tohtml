import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { graphOf, isRelationship, parseDocument } from '../src/model/document.ts';
import type { GraphSelect } from '../src/app/graph-binding.ts';
import { mount } from './support/mount.ts';
import { fakeGraph } from './support/fake-graph.ts';
import { freshRoot, openableDialogs, pageParts } from './support/page.ts';
import { mountPlainGrid } from './support/plain-grid.ts';
import { ROW } from './support/table-page.ts';
import { loadValidator } from './support/validation.ts';

const SOURCE = readFileSync(new URL('../fixtures/yocto-like-sample.spdx.json', import.meta.url), 'utf8');

function open(start: 'graph' | 'table' = 'graph') {
  const root = freshRoot();
  let pick: GraphSelect = () => {};
  mount({ root, document: parseDocument(SOURCE), parts: pageParts(), page: start, searchDelay: 0, grid: mountPlainGrid, loadValidator, attachGraph: (...args) => { pick = args[3]; return fakeGraph(); } });
  openableDialogs(root);
  const click = (el: Element | null): void => void el?.dispatchEvent(new globalThis.Event('click', { bubbles: true }));
  const popup = (): number => root.querySelector('[data-role="graph-popup"]')?.childElementCount ?? 0;
  const relationship = graphOf(parseDocument(SOURCE)).findIndex((obj) => isRelationship(obj));
  return { root, click, popup, relationship, pick: (index: number) => pick(index, 'edge') };
}

describe('the popup of a selected relationship', () => {
  it('stays closed when the breadcrumb goes back to a relationship that was selected before the neighbor graph', () => {
    const page = open();
    page.pick(page.relationship);
    page.click(page.root.querySelector('#details-panel [data-role="show-neighbors"]'));
    page.click(page.root.querySelector('[data-role="breadcrumb-root"]'));
    assert.equal(page.popup(), 0);
    assert.match(page.root.querySelector('#details-panel')?.textContent ?? '', /Relationship/);
  });

  it('stays closed when a relationship row is chosen in the table beside the graph', () => {
    const page = open('table');
    page.click(page.root.querySelector('[role="tab"][data-tab="relationships"]'));
    page.click(page.root.querySelector('button[data-role="graph-view"]'));
    page.click(page.root.querySelector(ROW));
    assert.match(page.root.querySelector('#details-panel')?.textContent ?? '', /Relationship/);
    assert.equal(page.popup(), 0);
  });
});
