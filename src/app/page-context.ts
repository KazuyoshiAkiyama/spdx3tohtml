import type { copyCommands } from './clipboard.ts';
import type { PageState } from './page-state.ts';
import type { Screen, ScreenEvent } from './screen.ts';
import type { Lang } from '../html/page.ts';
import type { CellSource } from '../model/cell.ts';
import type { TableLayout } from '../model/tables.ts';
import type { editing, Kernel } from '../kernel/index.ts';

type Action = <A extends unknown[]>(action: (...args: A) => void) => (...args: A) => void;

// What the parts of the page get from it.
export interface PageContext {
  side: Kernel;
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
  // Runs once after the next drawing.
  afterDrawing(work: () => void): void;
  notify(message: string): void;
  notHere(): void;
  // Shows the property in the details panel.
  inspect(source: CellSource): void;
  // Shows an element where the page shows elements, in one step of undo.
  goTo(node: number): void;
  // Removes the selected element.
  remove(): void;
  // False outside of Edit mode. In View mode the user then sees how to start editing.
  allowEdit(): boolean;
}
