import { registerHooks } from 'node:module';

interface Reduced { label?: string; labelPosition?: string; labelVisibility?: string }
interface Options {
  primitives: { nodes: { label: { font: { size: number } } } };
  styles: { nodes: { labelSize: number } };
  nodeReducer(key: string, data: object, attributes: object, state: object): Reduced;
}
interface Nodes { nodes(): string[]; getNodeAttributes(id: string): object }

// Sigma needs WebGL, which Node does not have. This one keeps what src/app/graph.ts gives it, on a screen with one pixel for each unit of the layout.
export class FakeSigma {
  static last: FakeSigma;
  readonly options: Options;
  readonly #graph: Nodes;
  readonly #size: { width: number; height: number };
  readonly stateManager = { clearDirtyTracking() {} };

  constructor(graph: Nodes, container: HTMLElement, options: Options) {
    FakeSigma.last = this;
    this.#graph = graph;
    this.#size = { width: container.parentElement!.clientWidth, height: container.parentElement!.clientHeight };
    this.options = options;
  }

  on() {}
  getCamera() { return { on() {}, setState() {}, getState: () => ({ x: 0.5, y: 0.5, ratio: 1 }) }; }
  getDimensions() { return this.#size; }
  graphToViewport({ x, y }: { x: number; y: number }) { return { x: x + 200, y: 20 - y }; }
  viewportToGraph({ x, y }: { x: number; y: number }) { return { x: x - 200, y: 20 - y }; }
  getWebGLContext() { return { fenceSync: () => null, flush() {} }; }
  scheduleRender() { return this; }
  scheduleRefresh() {}
  refresh() {}
  resize() {}
  setCustomBBox() {}
  kill() {}
  // What Sigma would draw of each node.
  drawn(): Map<string, Reduced> { return new Map(this.#graph.nodes().map((id) => [id, this.options.nodeReducer(id, {}, this.#graph.getNodeAttributes(id), {})])); }
}

Object.assign(globalThis, { FakeSigma, WebGL2RenderingContext: class {} });
registerHooks({
  resolve: (specifier, context, next) => (specifier === 'sigma' ? { url: 'data:text/javascript,export default globalThis.FakeSigma', shortCircuit: true } : next(specifier, context)),
});
