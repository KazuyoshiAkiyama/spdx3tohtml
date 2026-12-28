import type { copyCommands } from './clipboard.ts';
import type { PageState } from './page-state.ts';
import type { Report } from './report.ts';
import type { PopupContent, Screen, ScreenEvent, ViewName } from './screen.ts';
import type { Lang } from '../html/page.ts';
import type { CellSource } from '../model/cell.ts';
import type { TableLayout } from '../model/tables.ts';
import type { editing, Given, Kernel } from '../kernel/index.ts';

type Action = <A extends unknown[]>(action: (...args: A) => void) => (...args: A) => void;

export interface OlderDocument {
  name: string;
  given: Given;
}

// What the parts of the page get from it.
export interface PageContext {
  side: Kernel;
  // The older document, with which the page compares the shown one.
  older: OlderDocument | undefined;
  edits: ReturnType<typeof editing>;
  state: PageState;
  layout: TableLayout;
  searchDelay: number;
  copies: ReturnType<typeof copyCommands>;
  lang(): Lang;
  screen(): Screen;
  send(event: ScreenEvent): void;
  render(): void;
  // Draws the page after an action. That of `user` is also a step that the browser can go back over.
  drawing: Action;
  user: Action;
  // Draws a part after a long question, and then what depends on it.
  drawLater(place: () => void): void;
  // Runs once after the next drawing, after what waits for it already.
  afterDrawing(work: () => void): void;
  notify(message: string): void;
  // Shows the property in the details panel.
  inspect(source: CellSource): void;
  // Shows an element where the page shows elements, in one step of undo. It draws the page itself, because it can wait for a question.
  goTo(node: number): void;
  // Shows the row of an element in its tab, and with `focus` gives it the focus.
  reveal(node: number, focus?: boolean): void;
  // Shows the row of a finding about a vulnerability, by its key.
  showFinding(key: string): void;
  showView(view: ViewName, popup?: PopupContent): void;
  popupOfSelection(): PopupContent;
  // Does the package tree offer the element?
  isPackage(node: number | null): boolean;
  // Shows the card of an element in the tree.
  showInPackages(node: number | null): void;
  editSelected(): void;
  // What the toolbar of the graph says of the last action.
  report(report: Report | null): void;
  elementCount(): number;
  // False outside of Edit mode. In View mode the user then sees how to start editing.
  allowEdit(): boolean;
}
