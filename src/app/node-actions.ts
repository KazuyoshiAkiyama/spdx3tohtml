import { EXPANSION_CAP, type CollapsedLink, type ExpansionLink } from '../model/depth.ts';
import { graphOf, type SpdxDocument } from '../model/document.ts';
import { nodeLabel, sourcesOf, type RelationSource } from '../model/presentation.ts';
import type { Lang } from '../html/page.ts';
import { button, el } from './dom.ts';
import { text } from './i18n.ts';
import { iconButton, type IconName } from './icons.ts';

const PARENT_LIST_CAP = 50;

export interface ParentList {
  listed: readonly (RelationSource & { name: string })[];
  total: number;
}

export interface NodeActions {
  count: number;
  links: readonly CollapsedLink[];
  expanded: boolean;
}

export const NO_NODE_ACTIONS: NodeActions = { count: 0, links: [], expanded: false };

export function nodeActionsKey(actions: NodeActions): { badge: number; links: string; expanded: boolean } {
  return { badge: actions.count, expanded: actions.expanded, links: actions.links.map((link) => `${link.direction} ${link.type} ${link.count}`).join('\n') };
}

export function parentList(doc: SpdxDocument, index: number | null): ParentList {
  const sources = index === null ? [] : sourcesOf(doc, index);
  const graph = graphOf(doc);
  return {
    listed: sources.slice(0, PARENT_LIST_CAP).map((source) => {
      const obj = graph[source.index];
      return { ...source, name: obj ? nodeLabel(obj) : '' };
    }),
    total: sources.length,
  };
}

export interface NodeHandlers {
  expand(index: number, link: ExpansionLink | null): void;
  collapse(index: number): void;
  parent(index: number): void;
}

const ROLES = {
  popup: { expand: 'popup-expand', collapse: 'popup-collapse', parent: 'popup-parent' },
  inspector: { expand: 'inspector-expand', collapse: 'inspector-collapse', parent: 'inspector-parent' },
} as const;

export function nodeControls(owner: Document, lang: Lang, where: keyof typeof ROLES, index: number, actions: NodeActions, parents: ParentList, on: NodeHandlers): HTMLElement[] {
  const role = ROLES[where];
  return [
    ...expandControls(owner, lang, role.expand, actions, (link) => on.expand(index, link)),
    ...(actions.expanded ? iconAction(owner, 'minus', text(lang, 'collapse'), text(lang, 'collapseHint'), role.collapse, () => on.collapse(index)) : []),
    ...parentControls(owner, lang, role.parent, parents, (parent) => on.parent(parent)),
  ];
}

function expandControls(
  owner: Document,
  lang: Lang,
  role: string,
  actions: NodeActions,
  onExpand: (link: ExpansionLink | null) => void,
): HTMLElement[] {
  if (actions.count === 0) return [];
  const step = (count: number): string => text(lang, 'expandMore', { count: Math.min(EXPANSION_CAP, count) });
  const expand = button(owner, step(actions.count), 'primary');
  expand.dataset['role'] = role;
  let link: CollapsedLink | null = null;
  expand.addEventListener('click', () => onExpand(link === null ? null : { type: link.type, direction: link.direction }));
  if (actions.links.length <= 1) return [expand];
  const choice = el(owner, 'select', { className: 'node-choice' });
  choice.dataset['role'] = `${role}-type`;
  choice.setAttribute('aria-label', text(lang, 'expandBy'));
  const any = el(owner, 'option', { text: text(lang, 'expandAny', { count: actions.count }) });
  any.value = '';
  choice.append(any);
  actions.links.forEach((entry, place) => {
    const option = el(owner, 'option', { text: text(lang, entry.direction === 'out' ? 'expandOut' : 'expandIn', { type: entry.type, count: entry.count }) });
    option.value = String(place);
    option.dataset['type'] = entry.type;
    option.dataset['direction'] = entry.direction;
    choice.append(option);
  });
  choice.addEventListener('change', () => {
    link = choice.value === '' ? null : actions.links[Number(choice.value)] ?? null;
    expand.textContent = step(link?.count ?? actions.count);
  });
  return [expand, choice];
}

function parentControls(owner: Document, lang: Lang, role: string, parents: ParentList, onParent: (index: number) => void): HTMLElement[] {
  const first = parents.listed[0];
  if (!first) return [];
  const more = parents.total - parents.listed.length;
  const choice = parents.total < 2 ? undefined : {
    label: text(lang, 'parentChoice'),
    options: parents.listed.map((source) => text(lang, 'parentOption', { type: source.type, name: source.name })),
    ...(more > 0 ? { note: text(lang, 'parentMore', { count: more }) } : {}),
  };
  return iconAction(owner, 'parent', text(lang, 'goParent'), text(lang, 'goParentHint'), role, (place) => onParent((parents.listed[place] ?? first).index), choice);
}

interface Choice {
  label: string;
  options: readonly string[];
  note?: string;
}

function iconAction(owner: Document, name: IconName, label: string, hint: string, role: string, act: (place: number) => void, choice?: Choice): HTMLElement[] {
  const made = iconButton(owner, name, label, hint);
  made.classList.add('action');
  made.dataset['role'] = role;
  if (!choice) {
    made.addEventListener('click', () => act(0));
    return [made];
  }
  const select = el(owner, 'select', { className: 'node-choice' });
  select.dataset['role'] = `${role}-choice`;
  select.setAttribute('aria-label', choice.label);
  choice.options.forEach((entry, place) => {
    const option = el(owner, 'option', { text: entry });
    option.value = String(place);
    select.append(option);
  });
  if (choice.note !== undefined) {
    const note = el(owner, 'option', { text: choice.note });
    note.disabled = true;
    select.append(note);
  }
  made.addEventListener('click', () => act(Number(select.value)));
  return [made, select];
}
