import type { Lang } from '../html/page.ts';
import { parseNumber, type CellEditor, type CellValue } from '../model/cell-edit.ts';
import { attachCombobox, type Combobox } from './combobox.ts';

export type InPlaceEditor = Exclude<CellEditor, { kind: 'inspector' }>;

export interface CellEditorHandlers {
  lang: Lang;
  // The accessible name of the control.
  label: string;
  // Where the list of candidates is drawn, outside the grid that would clip it.
  listHost: HTMLElement;
  // Receives a value that differs from the one the editor opened with.
  commit(value: CellValue): void;
}

// Puts an editor in a grid cell in place of what the cell shows. Enter and a
// lost focus commit, and Escape cancels. A text with candidates is a
// combobox, where Escape first closes the list. The cell gets its content back
// before a commit is reported, so a commit that changes nothing leaves the
// cell as it was. A number that the text does not name is not committed.
export function openCellEditor(cell: HTMLElement, editor: InPlaceEditor, handlers: CellEditorHandlers): void {
  const owner = cell.ownerDocument;
  const shown = [...cell.childNodes];
  const input = owner.createElement('input');
  input.className = 'cell-editor';
  input.dataset['role'] = 'cell-editor';
  input.setAttribute('aria-label', handlers.label);
  if (editor.kind === 'boolean') {
    input.type = 'checkbox';
    input.checked = editor.value;
  } else {
    input.type = 'text';
    input.value = editor.value === null ? '' : String(editor.value);
    if (editor.kind === 'number') input.inputMode = editor.integer ? 'numeric' : 'decimal';
  }

  // The value to commit, or null when the control holds nothing to commit.
  const changed = (): CellValue | null => {
    switch (editor.kind) {
      case 'text':
        return input.value === editor.value ? null : input.value;
      case 'number': {
        const value = parseNumber(input.value, editor.integer);
        return value === editor.value ? null : value;
      }
      case 'boolean':
        return input.checked === editor.value ? null : input.checked;
      default: {
        const exhaustive: never = editor;
        return exhaustive;
      }
    }
  };

  let open = true;
  let combobox: Combobox | null = null;
  const finish = (commit: boolean, refocus: boolean): void => {
    if (!open) return;
    open = false;
    combobox?.close();
    const value = commit ? changed() : null;
    cell.classList.remove('cell-editing');
    cell.replaceChildren(...shown);
    if (value !== null) {
      handlers.commit(value);
      return;
    }
    const row = refocus ? cell.closest('[tabindex]') : null;
    if (row instanceof HTMLElement) row.focus();
  };

  if (editor.kind === 'text' && editor.candidates.length > 0) {
    combobox = attachCombobox(input, { lang: handlers.lang, candidates: editor.candidates, listHost: handlers.listHost }, {
      enter: () => finish(true, true),
      cancel: () => finish(false, true),
    });
  } else {
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finish(event.key === 'Enter', true);
    });
  }
  input.addEventListener('blur', () => finish(true, false));
  // A press in the editor is not a press on the row.
  for (const type of ['click', 'dblclick'] as const) input.addEventListener(type, (event) => event.stopPropagation());

  cell.classList.add('cell-editing');
  cell.replaceChildren(input);
  input.focus();
  if (editor.kind !== 'boolean' && typeof input.select === 'function') input.select();
}
