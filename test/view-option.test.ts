import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nextScreen, startScreen } from '../src/app/screen.ts';

describe('screen with a single view', () => {
  it('starts on the only view whatever page is asked for', () => {
    assert.equal(startScreen('view', 'graph', 'table').page.kind, 'table');
    assert.equal(startScreen('view', 'table', 'graph').page.kind, 'graph');
    assert.equal(startScreen('edit', 'graph').page.kind, 'graph');
    assert.equal(startScreen('edit', 'table').page.kind, 'table');
  });

  it('ignores page events on a table-only screen', () => {
    const screen = startScreen('view', 'table', 'table');
    assert.equal(nextScreen(screen, { type: 'page', page: 'graph', card: 'none' }), screen);
  });

  it('ignores page events on a graph-only screen', () => {
    const screen = startScreen('view', 'graph', 'graph');
    assert.equal(nextScreen(screen, { type: 'page', page: 'table' }), screen);
  });

  it('ignores tab events on a graph-only screen and keeps them on a table-only one', () => {
    const graph = startScreen('view', 'graph', 'graph');
    assert.equal(nextScreen(graph, { type: 'tab', tab: 'files' }), graph);
    const table = startScreen('view', 'table', 'table');
    assert.equal(nextScreen(table, { type: 'tab', tab: 'files' }).tab, 'files');
  });

  it('keeps the card of a graph-only screen working', () => {
    const next = nextScreen(startScreen('view', 'graph', 'graph'), { type: 'card', card: 'element' });
    assert.deepEqual(next.page, { kind: 'graph', card: 'element' });
    assert.equal(next.views, 'graph');
  });

  it('lets a screen with both views switch pages', () => {
    const graph = nextScreen(startScreen('view', 'table'), { type: 'page', page: 'graph', card: 'none' });
    assert.equal(graph.page.kind, 'graph');
    assert.equal(nextScreen(graph, { type: 'page', page: 'table' }).page.kind, 'table');
  });
});
