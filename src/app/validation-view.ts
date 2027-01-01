import type { ValidateFunction } from 'ajv';
import { findingsInChunks, type Findings, type ValidationIssue, type ValidationSource } from '../model/validate.ts';
import type { ModelIssue } from '../model/conformance.ts';
import type { Hint } from '../model/hints.ts';
import type { Lang } from '../html/page.ts';
import { text, type CopyKey } from './i18n.ts';
import { button, el } from './dom.ts';

type Validation =
  | { kind: 'pending'; root: ValidationSource['root'] }
  | ({ kind: 'done'; root: ValidationSource['root'] } & Findings)
  | { kind: 'failed'; root: ValidationSource['root'] };

export type IssuePlace = Pick<ValidationIssue, 'graphIndex' | 'field'>;

const VALIDATION_CHUNK = 64;
const VALIDATION_SLICE_MS = 12;

export interface Schedule {
  soon(task: () => void): void;
  afterPaint(task: () => void): void;
}

interface ValidationContext {
  owner: Document;
  lang: () => Lang;
  schedule: Schedule | null;
  loadValidator(): ValidateFunction;
  onIssue(place: IssuePlace): void;
  paint(): void;
}

export function validationPanel({ owner, lang, schedule, loadValidator, onIssue, paint }: ValidationContext): { draw(host: HTMLElement, source: ValidationSource): void; done(): boolean } {
  let validation: Validation | null = null;
  let validationShown: Validation | null = null;
  let shownLang: Lang | null = null;

  function validate(host: HTMLElement, source: ValidationSource): void {
    const isFirst = validation === null;
    const run = findingsInChunks(source, VALIDATION_CHUNK, loadValidator);
    const pending: Validation = { kind: 'pending', root: source.root };
    validation = pending;
    const superseded = (): boolean => validation !== pending;
    const advance = (first: boolean): void => {
      if (superseded()) return;
      const until = performance.now() + VALIDATION_SLICE_MS;
      try {
        for (;;) {
          const step = run.next();
          if (step.done) {
            validation = { kind: 'done', root: source.root, ...step.value };
            break;
          }
          if (schedule && performance.now() >= until) {
            schedule.soon(() => advance(false));
            return;
          }
        }
      } catch {
        validation = { kind: 'failed', root: source.root };
      }
      if (!first) showValidation(host, validation);
    };
    // Tabulator creates its table in a timeout, so the rows are in the second frame.
    if (schedule && isFirst) schedule.afterPaint(() => schedule.afterPaint(() => advance(false)));
    else advance(true);
  }

  function showValidation(host: HTMLElement, shown: Validation): void {
    const hadFocus = host.contains(owner.activeElement);
    renderValidation(host, shown, lang(), onIssue);
    validationShown = shown;
    if (hadFocus && !host.contains(owner.activeElement)) host.querySelector('h2')?.focus({ preventScroll: true });
    paint();
  }

  return {
    draw(host, source) {
      const current = lang();
      if (validation?.root !== source.root) validate(host, source);
      if (validation && (shownLang !== current || validationShown !== validation)) {
        renderValidation(host, validation, current, onIssue);
        validationShown = validation;
      }
      shownLang = current;
    },
    done: () => validation?.kind === 'done',
  };
}

function renderValidation(
  section: HTMLElement,
  validation: Validation,
  lang: Lang,
  onIssue: (place: IssuePlace) => void,
): void {
  const owner = section.ownerDocument;
  // The status line stays in the page from state to state, so that a screen reader announces each change of it.
  const status = section.querySelector<HTMLElement>('[data-role="validation-status"]') ?? el(owner, 'p');
  status.dataset['role'] = 'validation-status';
  status.setAttribute('role', 'status');
  for (const child of [...section.children]) if (child !== status) child.remove();
  if (!status.isConnected) section.append(status);
  const heading = el(owner, 'h2', { text: text(lang, 'validation') });
  heading.tabIndex = -1;
  status.before(heading);
  section.dataset['state'] = validation.kind;
  section.setAttribute('aria-busy', String(validation.kind === 'pending'));
  status.className = validation.kind === 'done' ? 'sr-only' : '';
  const said = validation.kind === 'done'
    ? text(lang, 'validationDone', { schema: validation.issues.length, model: validation.modelIssues.length, hints: validation.hints.length })
    : text(lang, validation.kind === 'pending' ? 'validating' : 'validationFailed');
  if (status.textContent !== said) status.textContent = said;
  if (validation.kind !== 'done') return;
  const issueList = (role: string, title: string, ok: string, items: readonly { label: string; role: string; place: IssuePlace }[]): void => {
    const box = el(owner, 'div', { dataRole: role });
    box.append(el(owner, 'h3', { text: title }));
    if (items.length === 0) {
      box.append(el(owner, 'p', { text: ok }));
    } else {
      const list = el(owner, 'ul');
      for (const entry of items) {
        const item = el(owner, 'li');
        const control = button(owner, entry.label);
        control.dataset['role'] = entry.role;
        control.addEventListener('click', () => onIssue(entry.place));
        item.append(control);
        list.append(item);
      }
      box.append(list);
    }
    section.append(box);
  };
  issueList('schema-issues', text(lang, 'schemaIssues'), text(lang, 'schemaOk'), validation.issues.map((issue) => ({
    label: `${issue.instancePath} ${issue.message}`,
    role: 'issue',
    place: issue,
  })));
  issueList('model-issues', text(lang, 'modelIssues'), text(lang, 'modelOk'), validation.modelIssues.map((issue) => ({
    label: modelIssueText(lang, issue),
    role: 'model-issue',
    place: issue,
  })));
  issueList('hints', text(lang, 'hints'), text(lang, 'hintsNone'), validation.hints.map((hint) => ({
    label: text(lang, HINT_TEXT[hint.kind], { id: hint.id ?? `@graph/${hint.graphIndex}`, cls: hint.cls, type: hint.relationshipType }),
    role: 'hint',
    place: hint,
  })));
}

const HINT_TEXT: Record<Hint['kind'], CopyKey> = { vex: 'hintVex', license: 'hintLicense', self: 'hintSelf', none: 'hintNone' };

function modelIssueText(lang: Lang, issue: ModelIssue): string {
  const vars = { cls: issue.cls, id: issue.id ?? `@graph/${issue.graphIndex}`, key: issue.key, count: issue.count, min: issue.minCount, max: issue.maxCount ?? '' };
  if (issue.count === 0) return text(lang, 'modelMissing', vars);
  return text(lang, issue.count < issue.minCount ? 'modelTooFew' : 'modelTooMany', vars);
}
