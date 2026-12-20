import { EXPANSION_CAP, type CollapsedLink, type ExpansionLink } from '../model/depth.ts';
import { graphOf, type SpdxDocument } from '../model/document.ts';
import type { JsonObject } from '../model/json.ts';
import { nodeLabel, relativesOf, type Kin, type Relative } from '../model/presentation.ts';
import type { Lang } from '../html/page.ts';
import { button, el } from './dom.ts';
import { text } from './i18n.ts';
import { iconButton, type IconName } from './icons.ts';

const RELATIVE_LIST_CAP = 50;

export interface RelativeList {
  listed: readonly (Relative & { name: string })[];
  total: number;
}

export type Relatives = Readonly<Record<Kin, RelativeList>>;

export interface NodeActions {
  count: number;
  links: readonly CollapsedLink[];
  expanded: boolean;
}

export const NO_NODE_ACTIONS: NodeActions = { count: 0, links: [], expanded: false };

export function nodeActionsKey(actions: NodeActions): { badge: number; links: string; expanded: boolean } {
  return { badge: actions.count, expanded: actions.expanded, links: actions.links.map((link) => `${link.direction} ${link.type} ${link.count}`).join('\n') };
}

const relativesByRoot = new WeakMap<JsonObject, Map<string, RelativeList>>();

export function relativesFor(doc: SpdxDocument, index: number | null): Relatives {
  const cache = relativesByRoot.get(doc.root) ?? new Map<string, RelativeList>();
  relativesByRoot.set(doc.root, cache);
  const graph = graphOf(doc);
  const list = (kin: Kin): RelativeList => {
    const key = `${kin} ${index}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const found = index === null ? [] : relativesOf(doc, index, kin);
    const made = {
      listed: found.slice(0, RELATIVE_LIST_CAP).map((relative) => {
        const obj = graph[relative.index];
        return { ...relative, name: obj ? nodeLabel(obj) : '' };
      }),
      total: found.length,
    };
    cache.set(key, made);
    return made;
  };
  return { parent: list('parent'), child: list('child') };
}

export interface NodeHandlers {
  expand(index: number, link: ExpansionLink | null): void;
  collapse(index: number): void;
  relative(index: number): void;
}

const ROLES = {
  popup: { expand: 'popup-expand', collapse: 'popup-collapse', parent: 'popup-parent', child: 'popup-child' },
  inspector: { expand: 'inspector-expand', collapse: 'inspector-collapse', parent: 'inspector-parent', child: 'inspector-child' },
} as const;

const KIN_COPY = {
  parent: { icon: 'parent', label: 'goParent', hint: 'goParentHint', choice: 'parentChoice', option: 'parentOption' },
  child: { icon: 'child', label: 'goChild', hint: 'goChildHint', choice: 'childChoice', option: 'childOption' },
} as const;

export function nodeControls(owner: Document, lang: Lang, where: keyof typeof ROLES, index: number, actions: NodeActions, relatives: Relatives, on: NodeHandlers): HTMLElement[] {
  const role = ROLES[where];
  return [
    ...expandControls(owner, lang, role.expand, actions, (link) => on.expand(index, link)),
    ...(actions.expanded ? iconAction(owner, 'minus', text(lang, 'collapse'), text(lang, 'collapseHint'), role.collapse, () => on.collapse(index)) : []),
    ...relativeControls(owner, lang, 'parent', role.parent, relatives.parent, on.relative),
    ...relativeControls(owner, lang, 'child', role.child, relatives.child, on.relative),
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

function relativeControls(owner: Document, lang: Lang, kin: Kin, role: string, relatives: RelativeList, onRelative: (index: number) => void): HTMLElement[] {
  const first = relatives.listed[0];
  if (!first) return [];
  const copy = KIN_COPY[kin];
  const more = relatives.total - relatives.listed.length;
  const choice = relatives.total < 2 ? undefined : {
    label: text(lang, copy.choice),
    options: relatives.listed.map((relative) => text(lang, copy.option, { type: relative.type, name: relative.name })),
    ...(more > 0 ? { note: text(lang, 'relativesMore', { count: more }) } : {}),
  };
  return iconAction(owner, copy.icon, text(lang, copy.label), text(lang, copy.hint), role, (place) => onRelative((relatives.listed[place] ?? first).index), choice);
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
