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
      shape: 'data(shape)' as cytoscape.Css.NodeShape,
      width: 'data(size)',
      height: 'data(size)',
      'text-valign': 'bottom',
      'text-margin-y': 6,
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
      'line-color': 'data(color)',
      'target-arrow-color': 'data(color)',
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
      width: 1.25,
    },
  },
  {
    selector: 'edge[kind = "property"]',
    style: {
      'line-style': 'dotted',
      width: 1.25,
    },
  },
  {
    selector: ':parent',
    style: {
      ...LABEL_HALO,
      'text-valign': 'top',
      'text-margin-y': 4,
    },
  },
  {
    selector: 'node.cy-expand-collapse-collapsed-node',
    style: {
      ...LABEL_HALO,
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
