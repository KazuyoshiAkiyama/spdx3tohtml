// The dialog in which the user judges a vulnerability in a package.
import type { Lang } from '../html/page.ts';
import { judgmentOf, JUSTIFICATIONS, knownJustification, type Judgment, type JudgmentFailure } from '../model/judgment.ts';
import { VEX_STATUSES, type Statement, type VexStatus } from '../model/vex.ts';
import { fillIdSelect, nameBy, selectedValues, type IdCandidate } from './add-dialogs.ts';
import { el } from './dom.ts';
import { text, type CopyKey } from './i18n.ts';
import { push } from './question-dialog.ts';

// `choice` is what the user chooses beside the judgment, because the page knows only the other one of the pair.
export interface JudgmentQuestion {
  vulnerability: string;
  product: string;
  choice?: { of: 'vulnerability' | 'product'; from: readonly IdCandidate[] };
  // What the pair says now. A new judgment has none.
  said?: Statement | undefined;
  // `chosen` is the id of the candidate, or '' without a choice.
  save(judgment: Judgment, chosen: string): void;
}

const NEW: Statement = { status: 'under_investigation', justification: '', notes: '', impact: '', action: '' };
const NEEDED_BY: Record<Exclude<keyof Statement, 'status'>, VexStatus | null> = { justification: 'not_affected', impact: 'not_affected', action: 'affected', notes: null };
const TEXT_LABEL: Record<keyof typeof NEEDED_BY, CopyKey> = { justification: 'judgmentJustification', impact: 'judgmentImpact', action: 'judgmentAction', notes: 'judgmentNotes' };

export function buildJudgmentDialog(owner: Document, lang: () => Lang): { dialog: HTMLDialogElement; apply(): void; ask(question: JudgmentQuestion): void } {
  const dialog = el(owner, 'dialog', { dataRole: 'judgment-dialog' }), heading = el(owner, 'h2'), menu = el(owner, 'menu');
  const error = el(owner, 'p', { className: 'warn', dataRole: 'judgment-error' }), cancel = push(owner, 'judgment-cancel'), save = push(owner, 'judgment-save', 'primary');
  heading.id = 'judgment-title';
  dialog.setAttribute('aria-labelledby', heading.id);
  error.setAttribute('role', 'alert');

  const choiceLabel = el(owner, 'label'), search = el(owner, 'input', { dataRole: 'judgment-search' }), choice = el(owner, 'select', { dataRole: 'judgment-choice' });
  search.type = 'search';
  choice.size = 6;
  nameBy(choiceLabel, choice);

  const selectOf = (role: string, names: readonly string[]): HTMLSelectElement => {
    const made = el(owner, 'select', { dataRole: role });
    made.append(...names.map((name) => {
      const option = el(owner, 'option', { text: name });
      option.value = name;
      return option;
    }));
    return made;
  };
  const area = (role: string): HTMLTextAreaElement => Object.assign(el(owner, 'textarea', { dataRole: role }), { rows: 2 });
  const status = selectOf('judgment-status', VEX_STATUSES), statusLabel = el(owner, 'label');
  nameBy(statusLabel, status);
  const texts = { justification: selectOf('judgment-justification', ['', ...JUSTIFICATIONS]), impact: area('judgment-impact'), action: area('judgment-action'), notes: area('judgment-notes') };
  const names = Object.keys(texts) as (keyof typeof texts)[];
  const labels = names.map((name) => {
    const made = el(owner, 'label');
    nameBy(made, texts[name]);
    return made;
  });

  let asked: JudgmentQuestion | null = null, failure: JudgmentFailure | 'judgmentNeedsChoice' | null = null;
  const statusNow = (): VexStatus => selectedValues(status)[0] as VexStatus;
  const said = (): Statement => ({ status: statusNow(), justification: selectedValues(texts.justification)[0] ?? '', impact: texts.impact.value, action: texts.action.value, notes: texts.notes.value });
  const fail = (next: typeof failure): void => {
    failure = next;
    error.textContent = next === null ? '' : text(lang(), next);
  };
  const showFields = (): void => {
    for (const [at, name] of names.entries()) labels[at]!.hidden = texts[name].hidden = NEEDED_BY[name] !== null && NEEDED_BY[name] !== statusNow();
  };
  const showChoices = (): void => fillIdSelect(choice, asked?.choice?.from ?? [], search.value, lang());

  status.addEventListener('change', () => {
    fail(null);
    showFields();
  });
  search.addEventListener('input', showChoices);
  cancel.addEventListener('click', () => dialog.close());
  save.addEventListener('click', () => {
    if (!asked) return;
    const { said: before, save: answer } = asked, judgment = judgmentOf(said()), [chosen = ''] = selectedValues(choice);
    if (asked.choice && chosen === '') {
      fail('judgmentNeedsChoice');
      return choice.focus();
    }
    if (typeof judgment === 'string') {
      fail(judgment);
      return texts[judgment === 'judgmentNeedsAction' ? 'action' : 'justification'].focus();
    }
    const isSame = before !== undefined && JSON.stringify(judgment) === JSON.stringify(judgmentOf(before));
    // The focus is on the button of the page again before the page draws it anew.
    dialog.close();
    if (!isSame) answer(judgment, chosen);
  });
  menu.append(cancel, save);
  dialog.append(heading, choiceLabel, search, choice, statusLabel, status, ...names.flatMap((name, at) => [labels[at]!, texts[name]]), error, menu);

  function apply(): void {
    const say = (key: CopyKey, vars?: Record<string, string>): string => text(lang(), key, vars), of = asked?.choice?.of;
    heading.textContent = of ? say(of === 'product' ? 'judgmentAddTo' : 'judgmentAddIn', { name: of === 'product' ? asked!.vulnerability : asked!.product }) : say('judgmentTitle', { vulnerability: asked?.vulnerability ?? '', name: asked?.product ?? '' });
    choiceLabel.textContent = say(of === 'product' ? 'judgmentPackage' : 'judgmentVulnerability');
    search.placeholder = say('bulkTargetSearch');
    search.setAttribute('aria-label', say('bulkTargetSearch'));
    statusLabel.textContent = say('judgmentStatus');
    for (const [at, name] of names.entries()) labels[at]!.textContent = say(TEXT_LABEL[name]);
    cancel.textContent = say('cancel');
    save.textContent = say('judgmentSave');
    fail(failure);
  }

  return {
    dialog,
    apply,
    ask(question) {
      const { said = NEW } = question, shown = { ...said, justification: knownJustification(said.justification) };
      asked = { ...question, said: question.said && shown };
      for (const [select, name] of [[status, shown.status], [texts.justification, shown.justification]] as const) [...select.options].find((option) => option.value === name)!.selected = true;
      for (const name of ['impact', 'action', 'notes'] as const) texts[name].value = shown[name];
      choiceLabel.hidden = search.hidden = choice.hidden = !asked.choice;
      search.value = '';
      choice.replaceChildren();
      showChoices();
      showFields();
      failure = null;
      apply();
      dialog.showModal();
    },
  };
}
