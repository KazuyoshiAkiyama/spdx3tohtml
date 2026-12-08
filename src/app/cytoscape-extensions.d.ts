export {};

declare module 'cytoscape' {
  interface DagreHierarchyLayoutOptions {
    name: 'dagre';
    rankDir?: 'TB' | 'BT' | 'LR' | 'RL';
    align?: 'UL' | 'UR' | 'DL' | 'DR';
    nodeSep?: number;
    edgeSep?: number;
    rankSep?: number;
    fit?: boolean;
    padding?: number;
    animate?: boolean;
    nodeDimensionsIncludeLabels?: boolean;
    sort?: (left: SingularElementArgument, right: SingularElementArgument) => number;
  }

  interface CoreLayout {
    layout(options: DagreHierarchyLayoutOptions): Layouts;
  }

  interface CollectionLayout {
    layout(options: DagreHierarchyLayoutOptions): Layouts;
  }
}
