// What the document says of the package of a card, one line for each fact that it has.
import { drawFullCell, webLink } from './cells.ts';
import { action, el } from './dom.ts';
import { text } from './i18n.ts';
import { columnLabel } from './table-labels.ts';
import type { Lang } from '../html/page.ts';
import type { Cell } from '../model/cell.ts';
import { str, type JsonObject } from '../model/json.ts';
import { wholeText, type Cells } from '../model/tables.ts';
import { webAddress } from '../model/web-address.ts';

const COLUMNS = ['supplier', 'originator', 'declared', 'concluded', 'homePage', 'download', 'purl', 'cpe', 'hashes', 'copyright'] as const;
const ADDRESSES: readonly string[] = ['homePage', 'download'];
// At most this many visible characters of a text show at first.
const SHOWN = 200;
// One visible character can have many code points, as a family emoji has. Only these of a long text are read for the cut.
const NEAR = /^.{0,4000}/su;

// Where each visible character starts, or each code point in Firefox before 125, which has no Segmenter.
const startsOf = (text: string): number[] => ('Segmenter' in Intl ? Array.from(new Intl.Segmenter().segment(text), ({ index }) => index) : Array.from(text.matchAll(/./gsu), ({ index }) => index));

function startOf(whole: string): string {
  const near = NEAR.exec(whole)![0], places = startsOf(near);
  // The last character of `near` can go on after it, and can be the only one.
  return near.slice(0, places[SHOWN] ?? (near === whole ? near.length : places.at(-1) || near.length));
}
// These have a line for each identifier, which holds no space, and show at most this many lines at first.
const IDENTIFIERS: readonly string[] = ['purl', 'cpe'];
const LINES = 3;

// Whether `text` starts with `words`, and not with a longer word: "library" does not start with the word "lib".
const startsWithWords = (text: string, words: string): boolean => text.startsWith(words) && !(/[\p{L}\p{M}\p{N}_]$/u.test(words) && /^[\p{L}\p{M}\p{N}_]/u.test(text.slice(words.length)));

// `cells` are those of the package in the table.
export function packageFacts(owner: Document, lang: Lang, element: JsonObject, cells: Cells, goTo: (node: number) => void): HTMLElement {
  const list = el(owner, 'dl', { className: 'card-facts cell-wrap', dataRole: 'card-facts' });

  function add(id: string, label: string, content: HTMLElement | string): void {
    const line = el(owner, 'div'), value = el(owner, 'dd');
    line.dataset['fact'] = id;
    value.append(content);
    line.append(el(owner, 'dt', { text: label }), value);
    list.append(line);
  }
  function addText(id: string, label: string, whole: string): void {
    if (whole.trim() === '' || whole === 'NOASSERTION') return;
    if (IDENTIFIERS.includes(id)) {
      const lines = whole.split(', ');
      return addStart(id, label, lines.join('\n'), lines.slice(0, LINES).join('\n'), '');
    }
    const href = ADDRESSES.includes(id) ? webAddress(whole) : null;
    if (href !== null) return add(id, label, webLink(owner, href, whole));
    addStart(id, label, whole, startOf(whole), '…');
  }
  function addStart(id: string, label: string, whole: string, start: string, mark: string): void {
    if (start === whole) return add(id, label, whole);
    const content = el(owner, 'span', { text: `${start}${mark}` });
    content.tabIndex = -1;
    content.append(action(owner, 'card-fact-whole', text(lang, 'factWhole'), () => {
      content.textContent = whole;
      content.focus();
    }, 'link'));
    add(id, label, content);
  }
  function addCell(id: typeof COLUMNS[number], cell: Cell | undefined): void {
    const label = columnLabel(lang, id);
    if (cell?.kind === 'chips' && cell.chips.length > 0 || cell?.kind === 'overflow' && cell.values.length > 0) add(id, label, drawFullCell(owner, cell, { lang, chip: goTo }));
    else if (cell?.kind === 'text') addText(id, label, wholeText(cell));
  }

  const summary = str(element, 'summary').trim(), description = str(element, 'description').trim();
  if (!startsWithWords(description, summary)) addText('summary', columnLabel(lang, 'summary'), summary);
  addText('description', text(lang, 'factDescription'), description);
  for (const id of COLUMNS) addCell(id, cells[id]);
  addText('releaseTime', text(lang, 'factReleased'), str(element, 'releaseTime'));
  addText('builtTime', text(lang, 'factBuilt'), str(element, 'builtTime'));
  return list;
}
