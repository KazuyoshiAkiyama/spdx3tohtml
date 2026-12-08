import cytoscape from 'cytoscape';
import type { GraphElements } from '../model/presentation.ts';

export interface GraphBinding {
  update(elements: GraphElements, layout: string): void;
  select(index: number | null): void;
  destroy(): void;
}

export function attachCytoscape(
  container: HTMLElement,
  elements: GraphElements,
  layout: string,
  onSelect: (index: number | null) => void,
): GraphBinding {
  const cy = cytoscape({
    container,
    elements: [...elements.nodes, ...elements.edges],
    layout: { name: layout },
    wheelSensitivity: 0.2,
    style: [
      {
        selector: 'node',
        style: {
          label: 'data(label)',
          'background-color': 'data(color)',
          color: '#172033',
          'font-size': 10,
          'text-wrap': 'wrap',
          'text-max-width': '120px',
          width: 28,
          height: 28,
          'text-valign': 'bottom',
          'text-margin-y': 6,
        },
      },
      {
        selector: 'edge',
        style: {
          label: 'data(label)',
          'font-size': 9,
          'curve-style': 'bezier',
          'target-arrow-shape': 'triangle',
          width: 1.4,
          'line-color': '#607089',
          'target-arrow-color': '#607089',
          color: '#243044',
          'text-background-color': '#fbfcfe',
          'text-background-opacity': 0.85,
          'text-background-padding': '2px',
        },
      },
      {
        selector: ':selected',
        style: {
          'border-width': 3,
          'border-color': '#e2b33c',
          'line-color': '#e2b33c',
          'target-arrow-color': '#e2b33c',
        },
      },
    ],
  });

  cy.on('tap', 'node, edge', (event) => {
    const index: unknown = event.target.data('index');
    onSelect(typeof index === 'number' ? index : null);
  });
  cy.on('tap', (event) => {
    if (event.target === cy) onSelect(null);
  });

  let signature = elementSignature(elements, layout);
  return {
    update(next, nextLayout) {
      const nextSignature = elementSignature(next, nextLayout);
      if (nextSignature !== signature) {
        const pan = cy.pan();
        const zoom = cy.zoom();
        cy.elements().remove();
        cy.add([...next.nodes, ...next.edges]);
        cy.layout({ name: nextLayout }).run();
        cy.viewport({ zoom, pan });
        signature = nextSignature;
      } else {
        for (const node of next.nodes) cy.getElementById(node.data.id).data(node.data);
        for (const edge of next.edges) cy.getElementById(edge.data.id).data(edge.data);
      }
    },
    select(index) {
      cy.elements().unselect();
      if (index === null) return;
      cy.elements().filter((element) => element.data('index') === index).select();
    },
    destroy() {
      cy.destroy();
    },
  };
}

function elementSignature(elements: GraphElements, layout: string): string {
  const nodes = elements.nodes.map((node) => node.data.id).join(',');
  const edges = elements.edges.map((edge) => edge.data.id).join(',');
  return `${layout}|${nodes}|${edges}`;
}
