// What the user edits on the page beyond one field: the dialogs, the connection of two elements, the palette, the removal, and copy and paste.
import type { CellSource } from '../model/cell.ts';
import { buildBulkDialog, buildElementDialog, buildRelationshipDialog, idCandidates, type IdCandidate } from './add-dialogs.ts';
import { clipCommands, nodesToCopy, type ClipboardApi, type ClipStatus } from './clipboard.ts';
import { buildCascadeDialog, buildRootDialog, confirmText, consequenceText, deleteQuestion } from './delete-dialog.ts';
import { restoreFocus } from './focus.ts';
import type { ConnectHooks } from './graph-binding.ts';
import { renderChooser } from './graph-chrome.ts';
import { text } from './i18n.ts';
import { buildJudgmentDialog } from './judgment-dialog.ts';
import type { PageContext } from './page-context.ts';
import { adopted } from './page-state.ts';
import { buildQuestionDialog } from './question-dialog.ts';
import { lastAnswer, questions } from './questions.ts';
import type { PopupContent } from './screen.ts';
import { isKindOf, isReadOnly } from '../model/classify.ts';
import { isRelatable } from '../model/document.ts';
import type { RelationshipEnd } from '../model/edit.ts';
import type { Judgment } from '../model/judgment.ts';
import { folded } from '../model/query.ts';
import { ADD_ROW } from '../model/tables.ts';
import { nodeLabel, type GridTab } from '../model/tabs.ts';
import { groupLabel } from '../model/vex.ts';
import { classesOf, copiedOf, elementAt, legalClassesOf, legalTypesOf, relationshipEndsOf, removalOf, rootCandidatesOf } from '../kernel/index.ts';

interface Hosts {
  root: HTMLElement;
  chooserHost: HTMLElement | null;
  clip: ClipStatus;
  board(): ClipboardApi | undefined;
  turn: (() => Promise<void>) | undefined;
}

export type EditsPart = ReturnType<typeof editsPart>;

// The page draws after each of these actions, and a dialog opens after the drawing, which can replace the button that gets the focus back.
export function editsPart({ root, chooserHost, clip, board, turn }: Hosts, page: PageContext) {
  const { side, edits, state, lang, drawing, allowEdit } = page;
  const question = questions(turn), endsOf = lastAnswer<readonly RelationshipEnd[]>();
  const version = (): number => side.facts().version;
  const labelOf = (node: number): string => nodeLabel(elementAt(side, node));

  function adopt(nodes: readonly number[], popup: PopupContent): void {
    state.show({ ...adopted(nodes[0] ?? null), picked: nodes });
    page.send({ type: 'popup', popup });
  }

  function create(edit: () => number, popup: PopupContent): number | null {
    const node = state.edit(edit, () => true);
    if (node === null) return null;
    page.report(null);
    adopt([node], popup);
    return node;
  }

  const newName = (type: string): string => text(lang(), 'newElementName', { type });
  // Shows the row of the new element if the page shows a table.
  function createInView(edit: () => number, popup: PopupContent): void {
    const node = create(edit, popup);
    if (node !== null && page.screen().page.kind === 'table') page.reveal(node, true);
  }
  const createTyped = (type: string, name: string): void => createInView(() => edits.add(type, name), 'element');
  // Makes a package of an id that only relationships name.
  function createWithId(id: string): void {
    if (allowEdit()) createInView(() => edits.add('software_Package', /[^/#]+(?=[/#]*$)/.exec(id)?.[0] ?? id, () => id), 'none');
  }

  const elementDialog = buildElementDialog(document, () => classesOf(side).classes.filter((type) => type !== ''), lang, allowEdit, drawing(createTyped));
  const relationshipDialog = buildRelationshipDialog(document, lang, allowEdit, drawing((from, to, relationshipType) => createInView(() => edits.relate({ from, to, relationshipType }), 'none')));
  const bulkDialog = buildBulkDialog(document, lang, allowEdit, drawing((request) => {
    const result = state.edit(() => edits.assign({ ...request, selected: state.view().picked }), ({ created }) => created > 0);
    if (result) page.report({ kind: 'bulk', ...result });
  }));
  const judgmentDialog = buildJudgmentDialog(document, lang);
  const cascadeDialog = buildCascadeDialog(document, lang);
  const rootDialog = buildRootDialog(document, lang);
  const confirmDialog = buildQuestionDialog(document, lang, { dialog: 'confirm-dialog', text: 'confirm-text', no: 'confirm-cancel', yes: 'confirm-yes' }, deleteQuestion(() => '', () => '', () => {}));

  let lastJudged = { group: '', node: -1 };
  const save = drawing((group: string, node: number, judgment: Judgment) => {
    lastJudged = { group, node };
    if (state.edit(() => edits.judge(group, node, judgment), () => true) !== null) page.report(null);
  });

  function judge(group: string, node: number): void {
    if (!allowEdit()) return;
    const { label, said } = edits.given().flaws.get(node)?.find((flaw) => flaw.group === group) ?? { label: groupLabel(group), said: undefined };
    page.afterDrawing(() => judgmentDialog.ask({ vulnerability: label, product: labelOf(node), said, save: (judgment) => save(group, node, judgment) }));
  }
  function judgeChosenVulnerability(node: number, groups: readonly string[]): void {
    if (!allowEdit()) return;
    const from = groups.map((group): IdCandidate => ({ id: group, label: groupLabel(group), haystack: folded(groupLabel(group)) }));
    page.afterDrawing(() => judgmentDialog.ask({ vulnerability: '', product: labelOf(node), choice: { of: 'vulnerability', from }, save: (judgment, group) => save(group, node, judgment) }));
  }
  const judgeInChosenPackage = (group: string): void => openWithEnds((ends) => {
    const { flaws } = edits.given(), nodes = new Map([...ends].reverse().map(({ id, index }) => [id, index]));
    const from = idCandidates(ends.filter(({ type, id, index }) => isKindOf(type, 'software_Package') && nodes.get(id) === index && !flaws.get(index)?.some((flaw) => flaw.group === group)));
    judgmentDialog.ask({ vulnerability: groupLabel(group), product: '', choice: { of: 'product', from }, save: (judgment, id) => save(group, nodes.get(id)!, judgment) });
  })();

  function openElement(type?: string): void {
    if (allowEdit()) page.afterDrawing(() => elementDialog.open(type));
  }
  // The next drawing drops the question: the user went on, and an edit can remove an element that it still reads.
  const openWithEnds = (open: (ends: readonly RelationshipEnd[]) => void) => (): void => {
    if (allowEdit()) page.afterDrawing(() => question.ask(endsOf([version()], () => relationshipEndsOf(side)), open));
  };
  const openRelationship = openWithEnds(relationshipDialog.open);

  function closeChooser(): void {
    if (!chooserHost?.hasChildNodes()) return;
    const isHeld = chooserHost.contains(document.activeElement);
    chooserHost.replaceChildren();
    if (isHeld) restoreFocus(root.querySelector<HTMLElement>('#graph'));
  }

  const join = drawing((source: number, target: number, relationshipType: string, type: string) => {
    const from = state.idOf(source)!, to = state.idOf(target)!, names = { from: labelOf(source), to: labelOf(target) };
    if (state.edit(() => edits.relate({ from, to: [to], relationshipType, type }), () => true) !== null) page.report({ kind: 'connected', type: relationshipType, ...names });
  });

  const connect: ConnectHooks = {
    probe: (source, target) => legalTypesOf(side, source, target).length > 0,
    complete(source, target, at) {
      if (!allowEdit() || !chooserHost) return;
      const classes = legalClassesOf(side, source, target), types = classes.find(({ cls }) => cls === 'Relationship')?.types ?? [];
      if (classes.length === 0) return;
      if (types.length === 1) return join(source, target, types[0]!, 'Relationship');
      closeChooser();
      renderChooser(chooserHost, { title: `${labelOf(source)} → ${labelOf(target)}`, classes, at, lang: lang(), choose: (type, cls) => join(source, target, type, cls), cancel: closeChooser });
    },
    label: (key) => text(lang(), key),
  };

  function mayRemove(node: number): boolean {
    if (!isReadOnly(elementAt(side, node))) return allowEdit();
    page.report({ kind: 'readOnly' });
    return false;
  }

  function removeAt(node: number | null): void {
    if (node === null || !mayRemove(node)) return;
    const asked = version(), name = labelOf(node), { impact, referrers, total } = removalOf(side, node);
    const remove = (withReferrers: boolean): void => {
      if (version() !== asked || state.view().selected !== node) return;
      const removed = state.edit(() => edits.remove(node, withReferrers), (result) => result !== false);
      if (!removed) return;
      page.report({ kind: 'deleted', name, ...removed, withoutRootElement: removed.withoutRootElement.length });
      adopt([], 'none');
      page.afterDrawing(() => askRootElements(removed.withoutRootElement));
    };
    if (referrers.length > 0) page.afterDrawing(() => cascadeDialog.ask({ name, referrers, consequence: (lang) => consequenceText(impact, lang), total, answer: drawing(remove) }));
    else if (impact.removed + impact.changed + impact.imports === 0) remove(false);
    else page.afterDrawing(() => confirmDialog.ask(deleteQuestion((lang) => text(lang, 'cascadeTitle', { name }), (lang) => confirmText(impact, lang), drawing(() => remove(false)))));
  }

  // An element can have several rows, which all go.
  function removeRows(node: number, rows: number): void {
    const remove = (): void => {
      state.select(node);
      removeAt(node);
    };
    if (rows <= 1) remove();
    else if (mayRemove(node)) page.afterDrawing(() => confirmDialog.ask(deleteQuestion((lang) => text(lang, 'deleteRows', { count: rows }), (lang) => text(lang, 'deleteRowsAsk', { count: rows }), drawing(remove))));
  }

  function clearValues(column: string, sources: readonly CellSource[]): void {
    if (!allowEdit()) return;
    const found = edits.clearable(sources), asked = version(), count = found.length;
    if (count === 0) return page.notify(text(lang(), 'columnClearNothing'));
    page.afterDrawing(() => confirmDialog.ask(deleteQuestion((lang) => text(lang, 'columnClearTitle', { column }), (lang) => text(lang, 'columnClearAsk', { count }), drawing(() => {
      if (version() !== asked) return;
      state.edit(() => edits.clear(found), () => true);
      page.report(null);
      page.notify(text(lang(), 'columnCleared', { count }));
    }), 'columnClearYes')));
  }

  function askRootElements([node, ...rest]: readonly number[]): void {
    if (node === undefined) return;
    const candidates = rootCandidatesOf(side, node), name = labelOf(node);
    if (candidates.length === 0) return askRootElements(rest);
    let asked = version();
    rootDialog.ask({
      name,
      candidates,
      answer: drawing((ids) => {
        if (version() !== asked) return;
        if (set(() => edits.set({ index: node, key: 'rootElement' }, [...ids]))) page.report({ kind: 'rooted', name, count: ids.length });
        // The report stands in the toolbar of the graph.
        else if (page.screen().page.kind === 'table') page.notify(text(lang(), 'read-only'));
        asked = version();
      }),
      done() {
        if (version() === asked) askRootElements(rest);
      },
    });
  }

  // False if the edit is not allowed or refused.
  function set(edit: () => boolean): boolean {
    if (!allowEdit()) return false;
    const isSet = state.edit(edit, (isDone) => isDone);
    if (isSet !== null) page.report(isSet ? null : { kind: 'readOnly' });
    return isSet === true;
  }

  const clips = clipCommands({
    owner: document, lang, clip, board, allowEdit, render: page.render,
    copied: () => copiedOf(side, nodesToCopy(state.view())),
    paste(source) {
      const result = state.edit(() => edits.paste(source), (pasted) => !('refused' in pasted));
      if (!result || 'refused' in result) return result;
      page.report(null);
      adopt(result.added, result.added.length === 0 ? 'none' : 'element');
      return result;
    },
  });

  return {
    dialogs: [elementDialog, relationshipDialog, bulkDialog, judgmentDialog, cascadeDialog, rootDialog, confirmDialog, clips.dialog],
    clips,
    connect,
    judge, judgeChosenVulnerability, judgeInChosenPackage, createWithId,
    // The package tree keeps its row shown where the new severity puts it.
    lastJudged: () => lastJudged,
    // The element from which the graph offers a connection.
    connectSource(): number | null {
      const { selected } = state.view();
      return page.screen().mode.kind === 'edit' && selected !== null && isRelatable(elementAt(side, selected)) ? selected : null;
    },
    // Before the page draws.
    settle(): void {
      question.drop();
      closeChooser();
    },
    openElement: () => openElement(),
    openRelationship,
    openBulk: openWithEnds((ends) => {
      const picked = new Set(state.view().picked);
      bulkDialog.open(ends.filter(({ index }) => !picked.has(index)));
    }),
    addForTab(tab: GridTab): void {
      const add = ADD_ROW[tab];
      if (add.kind === 'element') openElement(add.type);
      else if (add.kind === 'relationship') openRelationship();
      else if (allowEdit()) createTyped(add.type, newName(add.type));
    },
    palette(type: string): void {
      if (!allowEdit()) return;
      create(() => edits.add(type, newName(type), undefined, state.view().selected ?? undefined), 'none');
      page.afterDrawing(() => {
        const name = root.querySelector<HTMLTextAreaElement>('#details-panel textarea[data-key="name"]');
        name?.focus();
        name?.select();
      });
    },
    removeSelected: (): void => removeAt(state.view().selected),
    removeRows,
    clearValues,
    set,
  };
}
