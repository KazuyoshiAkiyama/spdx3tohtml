import { assignRelationships, changesReadOnly, createElement, createRelationship, deleteImpact, deleteReferrers, relationshipEnds, removeElementCascade, removeProperty, renameElement, rootCandidates, setProperty } from '../model/edit.ts';
import { graphOf, relatableId, type SpdxDocument } from '../model/document.ts';
import { primaryType, readOnlyAt } from '../model/classify.ts';
import { documentIndex } from '../model/index.ts';
import { PROTECTED } from '../model/cell-edit.ts';
import type { Json } from '../model/json.ts';
import { legalRelationshipClasses, legalRelationshipTypes } from '../model/relationship-rules.ts';
import { nodeLabel, type GridTab } from '../model/tabs.ts';
import { ADD_ROW } from '../model/tables.ts';
import type { Renames } from '../model/edited-export.ts';
import type { CellSource } from '../model/cell.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';
import type { ConnectHooks } from './graph-binding.ts';
import { renderChooser } from './graph-chrome.ts';
import type { Report } from './report.ts';
import type { PopupContent } from './screen.ts';
import type { ShellHandle } from './shell.ts';
import { buildBulkDialog, buildElementDialog, buildRelationshipDialog } from './add-dialogs.ts';
import { buildCascadeDialog, buildRootDialog, confirmText, consequenceText, deleteQuestion } from './delete-dialog.ts';
import { buildQuestionDialog } from './question-dialog.ts';
import { restoreFocus } from './focus.ts';

interface EditContext {
  root: HTMLElement;
  state: { readonly doc: SpdxDocument; readonly lang: Lang; readonly selected: number | null; readonly picked: readonly number[]; readonly renames: Renames };
  shellOf(): ShellHandle | null;
  select(index: number): void;
  allowEdit(): boolean;
  edited(next: SpdxDocument, report?: Report | null, renames?: Renames): void;
  adopt(picked: number[], popup: PopupContent): void;
  showNewElement(): void;
  redrawDetails(report?: Report | null): void;
  render(): void;
}

interface EditCommands {
  dialogs: readonly { dialog: HTMLDialogElement; apply(): void }[];
  connectHooks: ConnectHooks;
  closeChooser(): void;
  addForTab(tab: GridTab): void;
  openElement(): void;
  openRelationship(): void;
  openBulk(): void;
  palette(type: string): void;
  removeAt(index: number | null): void;
  removeRows(index: number, rows: number): void;
  setValue(index: number, key: string, value: Json): void;
  removeKey(index: number, key: string): void;
  editCell(source: CellSource, value: Json): boolean;
}

export function editCommands({ root, state, shellOf, select, allowEdit, edited, adopt, showNewElement, redrawDetails, render }: EditContext): EditCommands {
  const owner = root.ownerDocument;
  const lang = (): Lang => state.lang;
  const elementDialog = buildElementDialog(owner, () => graphOf(state.doc).flatMap(({ type }) => (typeof type === 'string' ? [type] : [])), lang, allowEdit, createTyped);
  const relationshipDialog = buildRelationshipDialog(owner, lang, allowEdit, (from, to, relationshipType) => {
    addAndSelect(createRelationship(state.doc, { from, to, relationshipType }), 'none');
    showNewElement();
  });
  const bulkDialog = buildBulkDialog(owner, lang, allowEdit, (request) => {
    const result = assignRelationships(state.doc, { ...request, selected: state.picked });
    edited(result.document, { kind: 'bulk', created: result.created, skipped: result.skipped });
    render();
  });
  const cascadeDialog = buildCascadeDialog(owner, lang);
  const rootDialog = buildRootDialog(owner, lang);
  const confirmDialog = buildQuestionDialog(owner, lang, { dialog: 'confirm-dialog', text: 'confirm-text', no: 'confirm-cancel', yes: 'confirm-yes' }, deleteQuestion(() => '', () => '', () => {}));
  let chooserOpen = false;

  function closeChooser(): void {
    const shell = shellOf();
    if (!chooserOpen || !shell?.graph) return;
    chooserOpen = false;
    const held = shell.graph.chooserHost.contains(owner.activeElement);
    shell.graph.chooserHost.replaceChildren();
    if (held) restoreFocus(root.querySelector<HTMLElement>('#graph'));
  }

  function connect(source: number, target: number, relationshipType: string, type = 'Relationship'): void {
    const from = relatableId(state.doc, source);
    const to = relatableId(state.doc, target);
    const objects = graphOf(state.doc);
    const fromObj = objects[source];
    const toObj = objects[target];
    if (from === undefined || to === undefined || !fromObj || !toObj) return;
    edited(createRelationship(state.doc, { from, to: [to], relationshipType, type }), { kind: 'connected', type: relationshipType, from: nodeLabel(fromObj), to: nodeLabel(toObj) });
    render();
  }

  const connectHooks: ConnectHooks = {
    probe: (source, target) => legalRelationshipTypes(state.doc, source, target).length > 0,
    complete(source, target, at) {
      const shell = shellOf();
      if (!allowEdit() || !shell?.graph) return;
      const classes = legalRelationshipClasses(state.doc, source, target);
      const types = classes.find((choice) => choice.cls === 'Relationship')?.types ?? [];
      const only = types[0];
      if (classes.length === 0) return;
      if (types.length === 1 && only !== undefined) {
        connect(source, target, only);
        return;
      }
      const objects = graphOf(state.doc);
      const fromObj = objects[source];
      const toObj = objects[target];
      closeChooser();
      chooserOpen = true;
      renderChooser(shell.graph.chooserHost, {
        title: `${fromObj ? nodeLabel(fromObj) : ''} → ${toObj ? nodeLabel(toObj) : ''}`,
        classes,
        at,
        lang: state.lang,
        choose: (type, cls) => connect(source, target, type, cls),
        cancel: closeChooser,
      });
    },
    label: (key) => text(state.lang, key),
  };

  function addAndSelect(next: SpdxDocument, popup: PopupContent): void {
    edited(next);
    adopt([graphOf(next).length - 1], popup);
    render();
  }

  function createTyped(type: string, name: string): void {
    addAndSelect(createElement(state.doc, { type, name }), 'element');
    showNewElement();
  }

  function openElementDialog(type?: string): void {
    if (!allowEdit()) return;
    elementDialog.open(type);
  }

  function openRelationshipDialog(): void {
    if (!allowEdit()) return;
    relationshipDialog.open(relationshipEnds(state.doc));
  }

  function addForTab(tab: GridTab): void {
    const add = ADD_ROW[tab];
    switch (add.kind) {
      case 'create':
        if (!allowEdit()) return;
        createTyped(add.type, text(state.lang, 'newElementName', { type: add.type }));
        return;
      case 'element':
        openElementDialog(add.type);
        return;
      case 'relationship':
        openRelationshipDialog();
    }
  }

  function mayRemove(index: number): boolean {
    if (readOnlyAt(state.doc, index)) {
      refuseReadOnly();
      return false;
    }
    return allowEdit();
  }

  function removeAt(index: number | null): void {
    if (index === null || !mayRemove(index)) return;
    const asked = state.doc;
    const graph = graphOf(asked);
    const target = graph[index];
    if (!target) return;
    const name = nodeLabel(target);
    const impact = deleteImpact(asked, index);
    const referrers = deleteReferrers(asked, index);
    if (referrers.length === 0) {
      if (impact.removed + impact.changed === 0) removeIfStillAsked(asked, index, name, false);
      else confirmDialog.ask(deleteQuestion((current) => text(current, 'cascadeTitle', { name }), (current) => confirmText(impact, current), () => removeIfStillAsked(asked, index, name, false)));
      return;
    }
    cascadeDialog.ask({
      name,
      referrers: referrers.flatMap((referrer) => {
        const obj = graph[referrer.index];
        return obj ? [{ type: primaryType(obj), name: nodeLabel(obj), keys: referrer.keys }] : [];
      }),
      consequence: (current) => consequenceText(impact, current),
      total: graph.length - graphOf(removeElementCascade(asked, index, true).document).length,
      answer: (withReferrers) => removeIfStillAsked(asked, index, name, withReferrers),
    });
  }

  function removeRows(index: number, rows: number): void {
    const remove = (): void => {
      select(index);
      removeAt(index);
    };
    if (rows <= 1) remove();
    else if (mayRemove(index)) confirmDialog.ask(deleteQuestion((current) => text(current, 'deleteRows', { count: rows }), (current) => text(current, 'deleteRowsAsk', { count: rows }), remove));
  }

  function removeIfStillAsked(asked: SpdxDocument, index: number, name: string, withReferrers: boolean): void {
    if (state.doc !== asked || state.selected !== index) return;
    const result = removeElementCascade(state.doc, index, withReferrers);
    edited(result.document, { kind: 'deleted', name, impact: result.impact, referrers: result.referrers, withoutRootElement: result.withoutRootElement.length });
    adopt([], 'none');
    render();
    askRootElements(result.withoutRootElement);
  }

  function askRootElements(withoutRootElement: readonly number[]): void {
    const [index, ...rest] = withoutRootElement;
    if (index === undefined) return;
    const asked = state.doc;
    const collection = graphOf(asked)[index];
    const candidates = collection ? rootCandidates(asked, collection) : [];
    if (!collection || candidates.length === 0) {
      askRootElements(rest);
      return;
    }
    const name = nodeLabel(collection);
    let current = asked;
    rootDialog.ask({
      name,
      candidates,
      answer(ids) {
        if (state.doc !== asked) return;
        edited(setProperty(asked, index, 'rootElement', [...ids]), { kind: 'rooted', name, count: ids.length });
        current = state.doc;
        render();
      },
      done() {
        if (state.doc === current) askRootElements(rest);
      },
    });
  }

  function setValue(index: number, key: string, value: Json): void {
    if (!allowEdit()) {
      redrawDetails();
      return;
    }
    if ((key === 'spdxId' || key === '@id') && typeof value === 'string') {
      const renamed = renameElement(state.doc, index, key, value, state.renames);
      applyProperty(index, renamed.document, renamed.renames);
    } else applyProperty(index, setProperty(state.doc, index, key, value));
  }

  function applyProperty(index: number, next: SpdxDocument, renames = state.renames): void {
    if (changesReadOnly(state.doc, next, index)) {
      refuseReadOnly();
      return;
    }
    edited(next, null, renames);
    render();
  }

  function refuseReadOnly(): void {
    redrawDetails({ kind: 'readOnly' });
  }

  function identifierTaken(index: number, id: string): boolean {
    return (documentIndex(state.doc).byId.get(id) ?? []).some((position) => position !== index);
  }

  return {
    dialogs: [elementDialog, relationshipDialog, bulkDialog, cascadeDialog, rootDialog, confirmDialog],
    connectHooks,
    closeChooser,
    addForTab,
    openElement: () => openElementDialog(),
    openRelationship: openRelationshipDialog,
    openBulk() {
      if (!allowEdit()) return;
      const picked = new Set(state.picked);
      bulkDialog.open(relationshipEnds(state.doc).filter(({ index }) => !picked.has(index)));
    },
    palette(type) {
      if (!allowEdit()) return;
      addAndSelect(createElement(state.doc, {
        type,
        name: text(state.lang, 'newElementName', { type }),
        ...(state.selected === null ? {} : { about: state.selected }),
      }), 'none');
      const name = shellOf()?.detailsPanel.querySelector<HTMLTextAreaElement>('textarea[data-key="name"]');
      if (name) {
        name.focus();
        name.select();
      }
    },
    removeAt,
    removeRows,
    setValue,
    removeKey(index, key) {
      if (!allowEdit()) return;
      applyProperty(index, removeProperty(state.doc, index, key));
    },
    editCell(source, value) {
      if (PROTECTED.has(source.key) && (typeof value !== 'string' || value.trim() === '' || identifierTaken(source.index, value))) return false;
      const before = state.doc;
      setValue(source.index, source.key, value);
      return state.doc !== before;
    },
  };
}
