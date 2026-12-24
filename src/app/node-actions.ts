import { EXPANSION_CAP, type CollapsedLink, type ExpansionLink } from '../model/depth.ts';
import { graphOf, type SpdxDocument } from '../model/document.ts';
import type { JsonObject } from '../model/json.ts';
import { relativesOf, type Kin, type Relative } from '../model/popup.ts';
import { nodeLabel } from '../model/tabs.ts';
import type { Lang } from '../html/page.ts';
import { button, el } from './dom.ts';
import { text } from './i18n.ts';
import { iconButton } from './icons.ts';
import type { Screen } from './screen.ts';

const RELATIVE_LIST_CAP = 50;

interface RelativeList {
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

export interface PaneKey {
  root: SpdxDocument['root'];
  selected: number | null;
  lang: Lang;
  popup: boolean;
  externalId: string | null;
  badge: number;
  links: string;
  expanded: boolean;
  mode: Screen['mode']['kind'];
}

export function samePane(left: PaneKey | null, right: PaneKey): boolean {
  return left !== null
    && left.root === right.root
    && left.selected === right.selected
    && left.lang === right.lang
    && left.popup === right.popup
    && left.externalId === right.externalId
    && left.links === right.links
    && left.badge === right.badge
    && left.expanded === right.expanded
    && left.mode === right.mode;
}

const relativesByRoot = new WeakMap<JsonObject, Map<string, RelativeList>>();

const NO_RELATIVES: Relatives = { parent: { listed: [], total: 0 }, child: { listed: [], total: 0 } };

export function relativesFor(doc: SpdxDocument, index: number | null): Relatives {
  if (index === null) return NO_RELATIVES;
  const cache = relativesByRoot.get(doc.root) ?? new Map<string, RelativeList>();
  relativesByRoot.set(doc.root, cache);
  const graph = graphOf(doc);
  const list = (kin: Kin): RelativeList => {
    const key = `${kin} ${index}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const found = relativesOf(doc, index, kin);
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
  popup: { expand: 'popup-expand', collapse: 'popup-collapse', jump: 'popup-jump' },
  inspector: { expand: 'inspector-expand', collapse: 'inspector-collapse', jump: 'inspector-jump' },
} as const;

export function nodeControls(owner: Document, lang: Lang, where: keyof typeof ROLES, index: number, actions: NodeActions, on: NodeHandlers): HTMLElement[] {
  const role = ROLES[where];
  return [
    ...expandControls(owner, lang, role.expand, actions, (link) => on.expand(index, link)),
    ...(actions.expanded ? [collapseControl(owner, lang, role.collapse, () => on.collapse(index))] : []),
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

function collapseControl(owner: Document, lang: Lang, role: string, onCollapse: () => void): HTMLElement {
  const made = iconButton(owner, 'minus', text(lang, 'collapse'), text(lang, 'collapseHint'));
  made.classList.add('action');
  made.dataset['role'] = role;
  made.addEventListener('click', onCollapse);
  return made;
}

const KIN_GROUP = { parent: { label: 'parentGroup', option: 'parentOption' }, child: { label: 'childGroup', option: 'childOption' } } as const;

export function jumpControl(owner: Document, lang: Lang, where: keyof typeof ROLES, relatives: Relatives, onRelative: (index: number) => void): HTMLElement[] {
  const role = ROLES[where].jump;
  const first = relatives.parent.listed[0] ?? relatives.child.listed[0];
  if (!first) return [];
  const select = el(owner, 'select', { className: 'node-choice' });
  select.dataset['role'] = `${role}-choice`;
  select.setAttribute('aria-label', text(lang, 'jumpChoice'));
  for (const kin of ['parent', 'child'] as const) {
    const { listed: kinListed, total } = relatives[kin];
    if (kinListed.length === 0) continue;
    const group = el(owner, 'optgroup');
    group.label = text(lang, KIN_GROUP[kin].label);
    for (const relative of kinListed) {
      const option = el(owner, 'option', { text: text(lang, KIN_GROUP[kin].option, { type: relative.type, name: relative.name }) });
      option.value = String(relative.index);
      group.append(option);
    }
    if (total > kinListed.length) {
      const note = el(owner, 'option', { text: text(lang, 'relativesMore', { count: total - kinListed.length }) });
      note.disabled = true;
      group.append(note);
    }
    select.append(group);
  }
  const jump = iconButton(owner, 'jump', text(lang, 'jump'), text(lang, 'jumpHint'));
  jump.classList.add('action');
  jump.dataset['role'] = role;
  jump.addEventListener('click', () => onRelative(Number(select.value || first.index)));
  const line = el(owner, 'div', { className: 'node-jump' });
  line.append(jump, select);
  return [line];
}
