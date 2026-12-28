import { SVG_NS } from './shapes.ts';

function ring(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
}

export const ICON = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  undo: 'M10 5L4 10l6 5zM10 10h10v8',
  redo: 'M14 5l6 5-6 5zM14 10H4v8',
  table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14',
  graph: `${ring(6, 6.5, 2.5)}${ring(18, 6.5, 2.5)}${ring(12, 17.5, 2.5)}M8.5 6.5h7M7.2 8.7l3.6 6.6M16.8 8.7l-3.6 6.6`,
  packages: 'M4 4h9v4H4zM12 10h8v4h-8zM12 17h8v4h-8zM6.5 8v11H12M6.5 12H12',
  view: `M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z${ring(12, 12, 3)}`,
  edit: 'M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5zM14.5 6l3 3',
  export: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14',
  exportAs: 'M5 4h11l3 3v13H5zM8.5 4v5h6.5V4M8 20v-6.5h8V20',
  zoomIn: `${ring(10.5, 10.5, 6)}M15 15l5 5M10.5 8v5M8 10.5h5`,
  zoomOut: `${ring(10.5, 10.5, 6)}M15 15l5 5M8 10.5h5`,
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  graphSimplified: `${ring(12, 7.5, 3.5)}M5 20c0-4 3.1-6.5 7-6.5s7 2.5 7 6.5`,
  graphFull: `${ring(4.5, 12, 2.5)}${ring(19.5, 12, 2.5)}M12 8.5l3.5 3.5-3.5 3.5-3.5-3.5zM7 12h1.5M15.5 12H17`,
  funnel: 'M4 5h16l-6.2 7.5V19l-3.6-2v-4.5z',
  columns: 'M4 5h16v14H4zM9.5 5v14M14.5 5v14',
  collapse: 'M6 9l6 6 6-6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  paste: 'M9 3h6v3H9zM8 4.5H5V21h14V4.5h-3',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  goTo: 'M12 3v18M7 8l5-5 5 5M7 16l5 5 5-5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
} as const;

export type IconName = keyof typeof ICON;

export function icon(owner: Document, name: IconName): Element {
  const svg = owner.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = owner.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICON[name]);
  svg.append(path);
  return svg;
}

export function iconButton(owner: Document, name: IconName, label: string, hint = label): HTMLButtonElement {
  const made = owner.createElement('button');
  made.type = 'button';
  made.className = 'tool';
  made.append(icon(owner, name));
  made.setAttribute('aria-label', label);
  made.title = hint;
  return made;
}
