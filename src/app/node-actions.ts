import { EXPANSION_LIMIT, type CollapsedLink, type ExpansionLink } from '../model/depth.ts';
import type { SpdxDocument } from '../model/document.ts';
import { documentIndex } from '../model/index.ts';
import type { JsonObject } from '../model/json.ts';
import { relatedOf, type RelatedKind, type RelatedList } from '../model/popup.ts';
import type { Lang } from '../html/page.ts';
import { button, el } from './dom.ts';
import { text } from './i18n.ts';
import { iconButton } from './icons.ts';
import type { Screen } from './screen.ts';

export type RelatedElements = Readonly<Record<RelatedKind, RelatedList>>;

export interface NodeActions {
  count: number;
  links: readonly CollapsedLink[];
  expanded: boolean;
}

export const NO_NODE_ACTIONS: NodeActions = { count: 0, links: [], expanded: false };

export function nodeActionsKey(actions: NodeActions): { badge: number; links: string; expanded: boolean } {
  return { badge: actions.count, expanded: actions.expanded, links: actions.links.map((link) => `${link.direction} ${link.type} ${link.count}`).join('\n') };
}

export interface RedrawKey {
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

export function sameRedrawKey(left: RedrawKey | null, right: RedrawKey): boolean {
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

const relatedByRoot = new WeakMap<JsonObject, Map<string, RelatedList>>();

export const NO_RELATED: RelatedElements = { referencedBy: { listed: [], total: 0 }, references: { listed: [], total: 0 } };

export function relatedFor(doc: SpdxDocument, index: number | null): RelatedElements {
  if (index === null) return NO_RELATED;
  const cache = relatedByRoot.get(doc.root) ?? new Map<string, RelatedList>();
  relatedByRoot.set(doc.root, cache);
  const list = (kind: RelatedKind): RelatedList => {
    const key = `${kind} ${index}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const made = relatedOf(documentIndex(doc), index, kind);
    cache.set(key, made);
    return made;
  };
  return { referencedBy: list('referencedBy'), references: list('references') };
}

export interface NodeHandlers {
  expand(index: number, link: ExpansionLink | null): void;
  collapse(index: number): void;
  related(index: number): void;
}

const ROLES = {
  popup: { expand: 'popup-expand', collapse: 'popup-collapse', goTo: 'popup-go-to' },
  inspector: { expand: 'inspector-expand', collapse: 'inspector-collapse', goTo: 'details-go-to' },
} as const;

export function nodeControls(owner: Document, lang: Lang, where: keyof typeof ROLES, index: number, actions: NodeActions, on: Pick<NodeHandlers, 'expand' | 'collapse'>): HTMLElement[] {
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
  const step = (count: number): string => text(lang, 'expandMore', { count: Math.min(EXPANSION_LIMIT, count) });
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

const RELATED_GROUP = { referencedBy: { label: 'referencedByGroup', option: 'referencedByOption' }, references: { label: 'referencesGroup', option: 'referencesOption' } } as const;

export function goToControl(owner: Document, lang: Lang, where: keyof typeof ROLES, related: RelatedElements, onRelated: (index: number) => void): HTMLElement[] {
  const role = ROLES[where].goTo;
  const first = related.referencedBy.listed[0] ?? related.references.listed[0];
  if (!first) return [];
  const select = el(owner, 'select', { className: 'node-choice' });
  select.dataset['role'] = `${role}-choice`;
  select.setAttribute('aria-label', text(lang, 'goToRelatedChoice'));
  for (const kind of ['referencedBy', 'references'] as const) {
    const { listed: listed, total } = related[kind];
    if (listed.length === 0) continue;
    const group = el(owner, 'optgroup');
    group.label = text(lang, RELATED_GROUP[kind].label);
    for (const related of listed) {
      const option = el(owner, 'option', { text: text(lang, RELATED_GROUP[kind].option, { type: related.type, name: related.name }) });
      option.value = String(related.index);
      group.append(option);
    }
    if (total > listed.length) {
      const note = el(owner, 'option', { text: text(lang, 'relatedMore', { count: total - listed.length }) });
      note.disabled = true;
      group.append(note);
    }
    select.append(group);
  }
  const goTo = iconButton(owner, 'goTo', text(lang, 'goToRelated'), text(lang, 'goToRelatedHint'));
  goTo.classList.add('action');
  goTo.dataset['role'] = role;
  goTo.addEventListener('click', () => onRelated(Number(select.value || first.index)));
  const line = el(owner, 'div', { className: 'node-go-to' });
  line.append(goTo, select);
  return [line];
}
