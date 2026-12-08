import type cytoscape from 'cytoscape';

const LABEL_HALO = {
  color: '#172033',
  'text-background-color': '#fbfcfe',
  'text-background-opacity': 0.94,
  'text-background-padding': '2px',
  'text-background-shape': 'roundrectangle',
} as const;

export const GRAPH_STYLE: cytoscape.StylesheetStyle[] = [
  {
    selector: 'node',
    style: {
      ...LABEL_HALO,
      label: 'data(label)',
      'background-color': 'data(color)',
      'font-size': 11,
      'min-zoomed-font-size': 8,
      'text-wrap': 'wrap',
      'text-max-width': '120px',
      width: 'mapData(degree, 0, 10, 22, 60)',
      height: 'mapData(degree, 0, 10, 22, 60)',
      'text-valign': 'bottom',
      'text-margin-y': 6,
    },
  },
  {
    selector: ':parent',
    style: {
      ...LABEL_HALO,
      'text-valign': 'top',
      'text-halign': 'center',
      'text-margin-y': -4,
      'background-color': 'data(color)',
      'background-opacity': 0.12,
      'border-width': 1.5,
      'border-color': 'data(color)',
      'border-opacity': 0.85,
      shape: 'round-rectangle',
      padding: '16px',
    },
  },
  {
    selector: 'node.cy-expand-collapse-collapsed-node',
    style: {
      ...LABEL_HALO,
      shape: 'round-rectangle',
      'border-width': 2,
      'border-color': 'data(color)',
      'text-valign': 'center',
    },
  },
  {
    selector: 'edge',
    style: {
      label: '',
      'font-size': 9,
      'min-zoomed-font-size': 8,
      'curve-style': 'bezier',
      'control-point-step-size': 72,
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
    selector: 'edge[kind = "provenance"]',
    style: {
      'line-style': 'dashed',
      'line-color': '#9aa8b8',
      'target-arrow-color': '#9aa8b8',
      width: 1.25,
    },
  },
  {
    selector: 'node.labeled',
    style: {
      label: 'data(label)',
      'min-zoomed-font-size': 0,
    },
  },
  {
    selector: 'edge.labeled',
    style: {
      label: 'data(label)',
      'min-zoomed-font-size': 0,
    },
  },
  {
    selector: '.faded',
    style: {
      ...LABEL_HALO,
      opacity: 0.16,
      label: '',
      'text-opacity': 0,
    },
  },
  {
    selector: ':selected',
    style: {
      ...LABEL_HALO,
      'border-width': 3,
      'border-color': '#e2b33c',
      'line-color': '#e2b33c',
      'target-arrow-color': '#e2b33c',
    },
  },
];
