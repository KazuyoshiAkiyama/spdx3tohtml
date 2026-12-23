import type { SpdxDocument } from '../model/document.ts';
import type { Findings, ValidationIssue } from '../model/validate.ts';
import type { ModelIssue } from '../model/conformance.ts';
import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';
import { button, el } from './dom.ts';

export type Validation =
  | { kind: 'pending'; root: SpdxDocument['root'] }
  | ({ kind: 'done'; root: SpdxDocument['root'] } & Findings)
  | { kind: 'failed'; root: SpdxDocument['root'] };

export type IssuePlace = Pick<ValidationIssue, 'graphIndex' | 'field'>;

export function renderValidation(
  section: HTMLElement,
  validation: Validation,
  lang: Lang,
  onJump: (place: IssuePlace) => void,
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
    ? text(lang, 'validationDone', { schema: validation.issues.length, model: validation.modelIssues.length })
    : text(lang, validation.kind === 'pending' ? 'validating' : 'validationFailed');
  if (status.textContent !== said) status.textContent = said;
  if (validation.kind !== 'done') return;
  const issueList = (role: string, title: string, ok: string, items: readonly { label: string; role: string; place: IssuePlace }[]): void => {
    const box = el(owner, 'div');
    box.dataset['role'] = role;
    box.append(el(owner, 'h3', { text: title }));
    if (items.length === 0) {
      box.append(el(owner, 'p', { text: ok }));
    } else {
      const list = el(owner, 'ul');
      for (const entry of items) {
        const item = el(owner, 'li');
        const control = button(owner, entry.label);
        control.dataset['role'] = entry.role;
        control.addEventListener('click', () => onJump(entry.place));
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
}

function modelIssueText(lang: Lang, issue: ModelIssue): string {
  const vars = { cls: issue.cls, id: issue.id ?? `@graph/${issue.graphIndex}`, key: issue.key, count: issue.count, min: issue.minCount, max: issue.maxCount ?? '' };
  if (issue.count === 0) return text(lang, 'modelMissing', vars);
  return text(lang, issue.count < issue.minCount ? 'modelTooFew' : 'modelTooMany', vars);
}
