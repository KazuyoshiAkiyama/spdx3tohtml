import type { Lang } from '../html/page.ts';
import { parseNumber, type CellEditor, type CellValue } from '../model/cell-edit.ts';
import { attachCombobox, type Combobox } from './combobox.ts';

export type InPlaceEditor = Exclude<CellEditor, { kind: 'inspector' }>;

export interface CellEditorHandlers {
  lang: Lang;
  label: string;
  listHost: HTMLElement;
  commit(value: CellValue): void;
}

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
    const back = cell.closest<HTMLElement>('.tabulator-tableholder') ?? cell.closest<HTMLElement>('[tabindex]');
    cell.classList.remove('cell-editing');
    cell.replaceChildren(...shown);
    if (refocus) back?.focus({ preventScroll: true });
    if (value !== null) handlers.commit(value);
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
  input.addEventListener('mousedown', (event) => event.stopPropagation());
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      event.preventDefault();
      finish(true, true);
    }
    // The page saves on this key, and the grid keeps the focus for after the save.
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') finish(true, true);
    if (!(event.ctrlKey || event.metaKey) || event.key.startsWith('Arrow')) event.stopPropagation();
  });
  for (const type of ['click', 'dblclick'] as const) input.addEventListener(type, (event) => event.stopPropagation());

  cell.classList.add('cell-editing');
  cell.replaceChildren(input);
  input.focus();
  if (editor.kind !== 'boolean' && typeof input.select === 'function') input.select();
}
