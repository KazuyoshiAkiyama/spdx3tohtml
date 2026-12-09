export {};

declare module 'cytoscape' {
  interface ExpandCollapseOptions {
    layoutBy: null;
    fisheye: boolean;
    animate: boolean;
    undoable: boolean;
    cueEnabled: boolean;
    groupEdgesOfSameTypeOnCollapse: boolean;
  }

  interface ExpandCollapseApi {
    collapse(nodes: NodeCollection | NodeSingular): void;
    expand(nodes: NodeCollection | NodeSingular): void;
    expandAll(): void;
    isCollapsible(node: NodeSingular): boolean;
    isExpandable(node: NodeSingular): boolean;
    getAllCollapsedChildrenRecursively(): CollectionReturnValue;
  }

  interface Core {
    expandCollapse(options?: ExpandCollapseOptions): ExpandCollapseApi;
  }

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
