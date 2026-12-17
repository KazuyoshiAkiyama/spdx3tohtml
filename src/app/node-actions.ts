import { EXPANSION_CAP, type CollapsedLink, type ExpansionLink } from '../model/depth.ts';
import type { Lang } from '../html/page.ts';
import { button, el } from './dom.ts';
import { text } from './i18n.ts';
import { iconButton, type IconName } from './icons.ts';

export interface Collapsed {
  count: number;
  links: readonly CollapsedLink[];
  expanded: boolean;
}

export const NOTHING_COLLAPSED: Collapsed = { count: 0, links: [], expanded: false };

export function collapsedKey(collapsed: Collapsed): { badge: number; links: string; expanded: boolean } {
  return { badge: collapsed.count, expanded: collapsed.expanded, links: collapsed.links.map((link) => `${link.direction} ${link.type} ${link.count}`).join('\n') };
}

export function expandControls(
  owner: Document,
  lang: Lang,
  role: 'popup-expand' | 'inspector-expand',
  collapsed: Collapsed,
  onExpand: (link: ExpansionLink | null) => void,
): HTMLElement[] {
  if (collapsed.count === 0) return [];
  const step = (count: number): string => text(lang, 'expandMore', { count: Math.min(EXPANSION_CAP, count) });
  const expand = button(owner, step(collapsed.count), 'primary');
  expand.dataset['role'] = role;
  let link: CollapsedLink | null = null;
  expand.addEventListener('click', () => onExpand(link === null ? null : { type: link.type, direction: link.direction }));
  if (collapsed.links.length <= 1) return [expand];
  const choice = el(owner, 'select', { className: 'popup-expand-type' });
  choice.dataset['role'] = `${role}-type`;
  choice.setAttribute('aria-label', text(lang, 'expandBy'));
  const any = el(owner, 'option', { text: text(lang, 'expandAny', { count: collapsed.count }) });
  any.value = '';
  choice.append(any);
  collapsed.links.forEach((entry, place) => {
    const option = el(owner, 'option', { text: text(lang, entry.direction === 'out' ? 'expandOut' : 'expandIn', { type: entry.type, count: entry.count }) });
    option.value = String(place);
    option.dataset['type'] = entry.type;
    option.dataset['direction'] = entry.direction;
    choice.append(option);
  });
  choice.addEventListener('change', () => {
    link = choice.value === '' ? null : collapsed.links[Number(choice.value)] ?? null;
    expand.textContent = step(link?.count ?? collapsed.count);
  });
  return [expand, choice];
}

export function collapseControl(owner: Document, lang: Lang, role: 'popup-collapse' | 'inspector-collapse', collapsed: Collapsed, onCollapse: () => void): HTMLElement[] {
  return collapsed.expanded ? iconAction(owner, 'minus', text(lang, 'collapse'), text(lang, 'collapseHint'), role, onCollapse) : [];
}

function iconAction(owner: Document, name: IconName, label: string, hint: string, role: string, act: () => void): HTMLElement[] {
  const made = iconButton(owner, name, label, hint);
  made.classList.add('action');
  made.dataset['role'] = role;
  made.addEventListener('click', act);
  return [made];
}
