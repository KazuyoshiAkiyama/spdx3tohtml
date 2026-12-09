import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import cytoscape from 'cytoscape';
import { elementId, graphOf, parseDocument } from '../src/model/document.ts';
import { cytoscapeElements, FAMILY_COLOR } from '../src/model/presentation.ts';
import { collapsesOnOpen, HIERARCHY_RANK_DIR, layoutElements } from '../src/app/graph.ts';
import { GRAPH_STYLE } from '../src/app/graph-style.ts';
import { fixture, repoPath } from './fixture.ts';

const LABEL_SELECTORS = ['node', '.faded', ':selected', ':parent', 'node.cy-expand-collapse-collapsed-node'];

describe('graph labels', () => {
  it('keeps a light halo behind labels in every painted state', () => {
    for (const selector of LABEL_SELECTORS) {
      const style = styleOf(selector);
      assert.equal(style['text-background-color'], '#fbfcfe', selector);
      assert.equal(style['color'], '#172033', selector);
      const opacity = style['text-background-opacity'];
      assert.equal(typeof opacity, 'number', selector);
      if (typeof opacity !== 'number') continue;
      assert.ok(opacity >= 0.9, selector);
      for (const fill of Object.values(FAMILY_COLOR)) {
        const behind = blend('#fbfcfe', opacity, fill);
        assert.ok(contrast('#172033', behind) >= 4.5, `${selector} on ${fill}`);
      }
    }
    assert.equal(styleOf('.faded')['label'], '');
    assert.equal(styleOf('node')['shape'], 'data(shape)');
    assert.equal(styleOf('node')['width'], 'data(size)');
    assert.equal(styleOf('edge')['line-color'], 'data(color)');
    assert.equal(styleOf('edge[kind = "provenance"]')['line-style'], 'dashed');
    assert.equal(styleOf('edge[kind = "provenance"]')['line-color'], undefined);
  });

  it('clips a popup value and reveals the full text on focus', () => {
    const css = readFileSync(repoPath('src/app/style.css'), 'utf8');
    assert.match(css, /\.graph-popup dd \{[^}]*text-overflow: ellipsis;/s);
    assert.match(css, /\.graph-popup dd:focus \{[^}]*white-space: normal;/s);
    const graph = zIndexOf(css, '#graph');
    const legend = zIndexOf(css, '.legend-host');
    const popup = zIndexOf(css, '.popup-host');
    assert.ok(graph < legend);
    assert.ok(legend < popup);
    assert.match(css, /\.graph-stage\s*\{[^}]*position:\s*relative/s);
    assert.match(css, /\.popup-host\s*\{[^}]*top:\s*8px/s);
    assert.match(css, /\.popup-host\s*\{[^}]*bottom:\s*8px/s);
    assert.match(css, /\.graph-popup\s*\{[^}]*max-height:\s*100%/s);
    assert.match(css, /\.popup-title\s*\{[^}]*color:\s*var\(--ink\)/s);
    assert.doesNotMatch(css, /#graph-pane p\s*\{/);
  });
});

describe('graph layout', () => {
  it('keeps hierarchy edges flowing left to right without reversing them', () => {
    assert.equal(HIERARCHY_RANK_DIR, 'LR');
    const cy = cytoscape({
      headless: true,
      style: GRAPH_STYLE,
      elements: [
        { data: { id: 'a', label: 'a', index: 0, degree: 1, color: '#4d5560' } },
        { data: { id: 'b', label: 'b', index: 1, degree: 1, color: '#4d5560' } },
        { data: { id: 'e', source: 'b', target: 'a', label: 'dependsOn', index: 2, kind: 'structure' } },
      ],
    });
    layoutElements(cy, 'dagre');
    layoutElements(cy, 'dagre');
    assert.ok(cy.getElementById('b').position().x < cy.getElementById('a').position().x);
    cy.destroy();
  });

  it('places detail neighbors in incoming, center, and outgoing columns', () => {
    const cy = cytoscape({
      headless: true,
      style: GRAPH_STYLE,
      elements: [
        { data: { id: 'l', label: 'left', index: 0, degree: 1, color: '#4d5560', side: 'in' } },
        { data: { id: 'c', label: 'mid', index: 1, degree: 2, color: '#4d5560', side: 'center' } },
        { data: { id: 'r', label: 'right', index: 2, degree: 1, color: '#4d5560', side: 'out' } },
        { data: { id: 'e1', source: 'l', target: 'c', label: 'contains', index: 3, kind: 'structure' } },
        { data: { id: 'e2', source: 'c', target: 'r', label: 'hasDeclaredLicense', index: 4, kind: 'structure' } },
      ],
    });
    layoutElements(cy, 'detail');
    const left = cy.getElementById('l').position().x;
    const center = cy.getElementById('c').position().x;
    const right = cy.getElementById('r').position().x;
    assert.ok(left < center);
    assert.ok(center < right);
    cy.destroy();
  });

  it('places the SpdxDocument above the other roots and to the left of its CreationInfo', () => {
    const doc = parseDocument(fixture('agl-base-files.spdx.json'));
    const graph = graphOf(doc);
    const elements = cytoscapeElements(doc, { query: '', type: '' });
    const cy = cytoscape({
      headless: true,
      style: GRAPH_STYLE,
      elements: [...elements.nodes, ...elements.edges],
    });
    layoutElements(cy, 'dagre');
    const documentIndex = graph.findIndex((obj) => obj['type'] === 'SpdxDocument');
    const infoValue = graph[documentIndex]?.['creationInfo'];
    const infoIndex = graph.findIndex((obj) => elementId(obj) === infoValue);
    const documentNode = cy.getElementById(`n${documentIndex}`);
    const infoNode = cy.getElementById(`n${infoIndex}`);
    assert.ok(documentNode.position().x < infoNode.position().x);
    const x = documentNode.position().x;
    cy.nodes().forEach((node) => {
      if (Math.abs(node.position().x - x) > 1) return;
      if (node.id() === documentNode.id()) return;
      assert.ok(documentNode.position().y < node.position().y, node.id());
    });
    cy.destroy();
  });

  it('keeps compound parents when the radial layout runs', () => {
    const cy = cytoscape({
      headless: true,
      style: GRAPH_STYLE,
      elements: [
        { data: { id: 'p', label: 'p', index: 0, degree: 2, color: '#4d5560', size: 44, shape: 'round-rectangle' } },
        { data: { id: 'c1', label: 'c1', parent: 'p', index: 1, degree: 1, color: '#4d5560', size: 24, shape: 'rectangle' } },
        { data: { id: 'c2', label: 'c2', parent: 'p', index: 2, degree: 1, color: '#4d5560', size: 24, shape: 'rectangle' } },
        { data: { id: 'e', source: 'c1', target: 'c2', label: 'dependsOn', index: 3, kind: 'structure', color: '#1f4b99' } },
      ],
    });
    layoutElements(cy, 'concentric');
    for (const id of ['p', 'c1', 'c2']) {
      const position = cy.getElementById(id).position();
      assert.ok(Number.isFinite(position.x), id);
      assert.ok(Number.isFinite(position.y), id);
    }
    assert.deepEqual(cy.getElementById('c1').parent().map((node) => node.id()), ['p']);
    assert.deepEqual(cy.getElementById('c2').parent().map((node) => node.id()), ['p']);
    cy.destroy();
  });

  it('collapses a large compound and leaves a small graph open', () => {
    assert.equal(collapsesOnOpen(151, 9), true);
    assert.equal(collapsesOnOpen(151, 8), false);
    assert.equal(collapsesOnOpen(150, 40), false);
  });
});

function zIndexOf(css: string, selector: string): number {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const block = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  assert.ok(block?.[1], selector);
  const zIndex = /z-index:\s*(\d+)/.exec(block[1]);
  assert.ok(zIndex?.[1], selector);
  return Number(zIndex[1]);
}

function styleOf(selector: string): Record<string, unknown> {
  const found = GRAPH_STYLE.find((entry) => entry.selector === selector);
  assert.ok(found, selector);
  const style: unknown = found.style;
  assert.ok(isRecord(style));
  return style;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function blend(halo: string, opacity: number, fill: string): string {
  const mixed = [0, 1, 2].map((index) => Math.round(opacity * channel(halo, index) + (1 - opacity) * channel(fill, index)));
  return `#${mixed.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

function contrast(foreground: string, background: string): number {
  const left = luminance(foreground);
  const right = luminance(background);
  const lighter = Math.max(left, right);
  const darker = Math.min(left, right);
  return (lighter + 0.05) / (darker + 0.05);
}

function luminance(hex: string): number {
  const linear = [0, 1, 2].map((index) => {
    const value = channel(hex, index) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
}
