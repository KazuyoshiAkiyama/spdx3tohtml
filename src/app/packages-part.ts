// The package tree of the page: the cards that are open, the chosen one, and its details. The kernel gives one level at a time.
import { cardImpacts, IMPACT_LABEL, type CardFlaw, type Reaching } from './card-impacts.ts';
import { action, el } from './dom.ts';
import type { EditsPart } from './edits-part.ts';
import { arrowKeyStops } from './focus.ts';
import { text, type CopyKey } from './i18n.ts';
import { packageFacts } from './package-facts.ts';
import type { PageContext } from './page-context.ts';
import { primaryType } from '../model/classify.ts';
import { str, type JsonObject } from '../model/json.ts';
import { displayName, nodeLabel } from '../model/tabs.ts';
import { cardFacts, cardOf, cellsOf, childrenOf, elementAt, filesOf, neededBy, needsOf, outsideCards, pathTo, searchCards, sectionsOf, topCards, wayDown, type Card, type CardFacts, type CardList, type Child, type Member, type OutsideCard, type OutsideScope, type Section, type Tie } from '../kernel/index.ts';

const STEP = 100;
const SECTION_LABEL: Record<Section, CopyKey> = { installed: 'sectionInstalled', build: 'sectionBuild', sources: 'sectionSources', distribution: 'sectionDistribution' };
const OUTSIDE_NOTE: Record<OutsideScope, CopyKey> = { build: 'cardForBuild', development: 'cardForDevelopment', test: 'cardForTest', design: 'cardForDesign' };
const SECTIONS = Object.keys(SECTION_LABEL) as Section[];
// The lists of the details. The first ones start with a few lines, so that the members of the card stay near the top.
const FEW = 5;
const FIRST_SHOWN = { needs: FEW, neededBy: FEW, vulnerabilities: FEW, reaching: FEW, installed: STEP, build: STEP, sources: STEP, patches: STEP, otherSources: STEP, distribution: STEP };
type Part = keyof typeof FIRST_SHOWN;
type OpenFiles = Map<`${Section} ${number}`, { query: string; shown: number }>;
// `name` is that of the member of the card that has the vulnerability.
interface Vulnerability extends CardFlaw { name: string }

type Item = Card & Partial<Pick<Child, 'via' | 'outsideFor'> & Pick<OutsideCard, 'inside'>>;
type List = CardList<Item>;

// The pattern of an spdxId in the schema.
const IS_ID = /^(?!_:).+:.+/;

// A path names a place on the screen, because a card can stand in several. These name the lists that have no card above them, and each step down adds the number of a card, as in '/3/17'.
const ROOTS = '', OUTSIDE = 'outside';
const searchPath = (query: string): string => `?${query}`;
const isSearch = (path: string): boolean => path.startsWith('?');

interface RowParts {
  path: string;
  level: number;
  // The number of rows of its list, and its place there.
  size: number;
  at: number;
  mark: string;
  act(): void;
  // What opens and closes the row, if it can open.
  toggle?: (() => void) | undefined;
}

export function packagesPart(host: HTMLElement, page: PageContext, editor: Pick<EditsPart, 'judge' | 'judgeChosenVulnerability' | 'lastJudged' | 'createWithId'>) {
  const { side, edits, state, user, drawing } = page, owner = host.ownerDocument;
  const treeHost = el(owner, 'div', { className: 'cards', dataRole: 'cards' }), detailsHost = el(owner, 'div', { className: 'card-details', dataRole: 'card-details' });
  const impactHost = el(owner, 'div', { className: 'impacts', dataRole: 'impacts' }), treeSide = el(owner, 'div', { className: 'cards-side' });
  treeSide.append(impactHost, treeHost);
  host.append(treeSide, detailsHost);
  const say = (key: CopyKey, vars?: Record<string, string | number>): string => text(page.lang(), key, vars);

  // The numbers of the cards are those of one version, so another version starts anew.
  let version = -1, facts: CardFacts, treeKey = '', detailsKey = '', wasShown = false;
  // The cards of each open place.
  const open = new Map<string, List>();
  let chosen: { path: string; item: Item; members: Record<Section, Member[]>; ties: Record<'needs' | 'neededBy', Tie[]>; reaching: Reaching[]; shown: Record<Part, number>; files: OpenFiles } | null = null;
  // How far the details of each element were open and scrolled, for the way back to them and after an edit.
  const left = new Map<number, { shown: Record<Part, number>; files: OpenFiles; top: number }>();
  let rows = new Map<string, HTMLElement>(), marked: HTMLElement | undefined;

  const listAbove = (path: string): string => path.slice(0, path.lastIndexOf('/')), cardAt = (path: string): number => Number(path.slice(path.lastIndexOf('/') + 1));
  // Is the card of the place above it too?
  const isBackAt = (path: string): boolean => `${listAbove(path)}/`.includes(`/${cardAt(path)}/`);
  // An element of each card that the present version gave.
  let nodeOfCard = new Map<number, number>();

  function ask(path: string, from: number): List {
    const list = path === ROOTS ? topCards(side, from, STEP)
      : path === OUTSIDE ? outsideCards(side, from, STEP)
      : isSearch(path) ? searchCards(side, path.slice(1), from, STEP)
      : childrenOf(side, cardAt(path), from, STEP);
    for (const { card, node } of list.items) if (node !== null) nodeOfCard.set(card, node);
    return list;
  }
  const longer = (path: string, { items }: List): List => {
    const { items: more, total } = ask(path, items.length);
    return { items: [...items, ...more], total };
  };

  // The list of a place as far as a card of it. Undefined if the card is not there.
  function load(path: string, card: number): { list: List; item: Item } | undefined {
    for (let list = open.get(path) ?? ask(path, 0); ; list = longer(path, list)) {
      const item = list.items.find((one) => one.card === card);
      if (item && open.has(path)) open.set(path, list);
      if (item) return { list, item };
      if (list.items.length >= list.total) return undefined;
    }
  }

  // Opens a place as far as a card of it. Undefined if the card is not there.
  function reach(path: string, card: number): Item | undefined {
    const found = load(path, card);
    if (found) open.set(path, found.list);
    return found?.item;
  }

  function leave(): void {
    if (chosen && chosen.item.node !== null) left.set(chosen.item.node, { shown: chosen.shown, files: chosen.files, top: detailsHost.scrollTop });
    chosen = null;
  }

  function choose(path: string, item: Item): void {
    leave();
    const { shown, files, top } = (item.node === null ? undefined : left.get(item.node)) ?? { shown: { ...FIRST_SHOWN }, files: new Map(), top: 0 };
    page.afterDrawing(() => { detailsHost.scrollTop = top; });
    shown.vulnerabilities = Math.max(shown.vulnerabilities, impacts.of(item.card).findIndex(({ group, node }) => group === editor.lastJudged().group && node === editor.lastJudged().node) + 1);
    chosen = { path, item, members: sectionsOf(side, item.card), ties: { needs: needsOf(side, item.card), neededBy: neededBy(side, item.card) }, reaching: impacts.onlyFromBelow(item.card), shown, files };
  }

  // Opens the cards above a card. The way ends with the card.
  function openAbove(list: string, way: readonly number[]): { path: string; item: Item } {
    let path = list, item: Item | undefined;
    for (const step of way) {
      item = reach(path, step);
      path = `${path}/${step}`;
    }
    if (!item) throw new Error('The tree does not have the way to its card');
    return { path, item };
  }
  const listOf = (way: readonly number[]): string => (reach(ROOTS, way[0]!) ? ROOTS : OUTSIDE);

  // Opens the cards above a card, and shows it.
  function openWay(list: string, way: readonly number[]): void {
    const { path, item } = openAbove(list, way);
    if (chosen?.path !== path) choose(path, item);
    treeKey = '';
    page.afterDrawing(() => {
      const row = rows.get(path);
      row?.scrollIntoView({ block: 'nearest' });
      // Back and Forward remove the row that had the focus.
      if (owner.activeElement === owner.body) row?.focus({ preventScroll: true });
    });
  }

  // Opens the same places in the present version, and gives what finds one of them again. The elements keep their numbers, and the cards do not.
  function reopen(): (path: string) => string | undefined {
    const were = [...open].filter(([path]) => !isSearch(path)).sort(([a], [b]) => a.split('/').length - b.split('/').length), before = open.get(ROOTS), nodes = nodeOfCard;
    const places = new Map<string, string | undefined>([[ROOTS, ROOTS], [OUTSIDE, OUTSIDE]]), cardNow = (card: number): number | null => { const node = nodes.get(card); return node === undefined ? null : cardOf(side, node); };
    const placeOf = (path: string): string | undefined => {
      const unknown: string[] = [];
      let known = path;
      for (; !places.has(known); known = listAbove(known)) unknown.push(known);
      let place = places.get(known);
      for (const old of unknown.reverse()) {
        const card = cardNow(cardAt(old));
        place = place !== undefined && card !== null && !isBackAt(place) && load(place, card) ? `${place}/${card}` : undefined;
        places.set(old, place);
      }
      return place;
    };
    open.clear();
    nodeOfCard = new Map();
    const roots = ask(ROOTS, 0), [only] = roots.items, [first] = before?.items ?? [];
    open.set(ROOTS, roots);
    if (roots.total === 1 && only && !(before?.total === 1 && first && cardNow(first.card) === only.card)) open.set(`${ROOTS}/${only.card}`, ask(`${ROOTS}/${only.card}`, 0));
    for (const [path, { items }] of were) {
      const place = placeOf(path);
      if (place === undefined || isBackAt(place)) continue;
      let list = open.get(place) ?? ask(place, 0);
      while (list.items.length < Math.min(items.length, list.total)) list = longer(place, list);
      open.set(place, list);
    }
    return placeOf;
  }

  // The selected element of the page says which card is chosen.
  function settle(isOpening: boolean): void {
    const now = side.facts().version, { selected } = state.view();
    let kept: string | undefined;
    if (now !== version) {
      version = now;
      facts = cardFacts(side);
      const place = chosen?.path, find = reopen();
      leave();
      kept = place === undefined ? undefined : find(place);
      impacts.settle();
      openSources();
    }
    const card = selected === null ? null : cardOf(side, selected);
    // No selected element stands for a card outside the document.
    if (card === null) {
      if (selected !== null || chosen?.item.node !== null) leave();
    }
    else if (chosen?.item.card !== card) {
      const [list, ...way] = kept?.split('/') ?? [];
      if (list !== undefined && Number(way.at(-1)) === card) openWay(list, way.map(Number));
      else openWay(listOf(pathTo(side, card)), pathTo(side, card));
    } else if (isOpening) {
      // The user can have closed a card above it.
      const [list, ...way] = chosen.path.split('/');
      openWay(list!, way.map(Number));
    }
  }

  // Opens the first cards of the chosen vulnerability, and gives their places.
  const openSources = (): string[] => impacts.sources().slice(0, FEW).map(({ card }) => {
    const way = pathTo(side, card);
    return openAbove(listOf(way), way).path;
  });

  function keepReachingShown({ shown, reaching }: { shown: Record<Part, number>; reaching: Reaching[] }, key: string | undefined): void {
    shown.reaching = Math.max(shown.reaching, reaching.findIndex(({ flaw }) => flaw.key === key) + 1);
  }

  // Shows how far a vulnerability reaches. `key` is that of the button to which the focus returns.
  const chooseVulnerability = (group: string, key?: string): void => redrawing(() => {
    impacts.choose(group);
    if (chosen) keepReachingShown(chosen, key);
    // The first of the sources can stand below another one in the tree.
    if (openSources().length > 0) page.afterDrawing(() => treeHost.querySelector('.card[data-impact]:not([data-impact="reached"], [data-impact="outside"])')?.closest('[data-role="card-row"]')?.scrollIntoView({ block: 'start' }));
    detailsKey = '';
    if (key !== undefined) page.afterDrawing(() => detailsHost.querySelector<HTMLElement>(`[data-role="card-vulnerability-range"][data-key="${key}"]`)?.focus());
  })();
  const impacts = cardImpacts(page, impactHost, (group) => chooseVulnerability(group));

  const focusRow = (path: string): void => page.afterDrawing(() => rows.get(path)?.focus());
  const redrawing = (change: () => void): (() => void) => drawing(() => {
    change();
    treeKey = '';
  });

  function row({ path, level, size, at, mark, act, toggle }: RowParts, content: readonly HTMLElement[]): HTMLElement {
    const made = el(owner, 'div', { className: 'card-row', dataRole: 'card-row' }), twist = el(owner, 'span', { className: 'card-mark', text: mark }), body = el(owner, 'span', { className: 'card-body' });
    const isOpen = toggle !== undefined && open.has(path);
    made.dataset['path'] = path;
    made.style.setProperty('--level', String(level));
    made.tabIndex = -1;
    for (const [name, value] of Object.entries({ role: 'treeitem', 'aria-level': level, 'aria-setsize': size, 'aria-posinset': at, ...(toggle && { 'aria-expanded': isOpen }) })) made.setAttribute(name, String(value));
    twist.setAttribute('aria-hidden', 'true');
    body.append(...content);
    made.append(twist, body);
    made.addEventListener('click', ({ target }) => (toggle && target === twist ? toggle : act)());
    made.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const { key } = event;
      if (key === 'Enter' || key === ' ') act();
      else if (key === 'ArrowRight') {
        if (isOpen) (made.nextElementSibling as HTMLElement | null)?.focus();
        else toggle?.();
      } else if (key === 'ArrowLeft') {
        if (isOpen) toggle();
        else rows.get(path.slice(0, path.lastIndexOf('/')))?.focus();
      } else return;
      event.preventDefault();
    });
    rows.set(path, made);
    return made;
  }

  const toggled = (path: string) => redrawing(() => { if (!open.delete(path)) open.set(path, ask(path, 0)); });

  function cardRow(list: string, item: Item, place: Pick<RowParts, 'level' | 'size' | 'at'>): HTMLElement {
    const path = `${list}/${item.card}`, isFound = isSearch(list), isBack = !isFound && isBackAt(path);
    const canOpen = !isFound && !isBack && item.children > 0;
    const box = el(owner, 'span', { className: 'card' }), counts = SECTIONS.filter((section) => item.sections[section] > 0).map((section) => `${say(SECTION_LABEL[section])} ${item.sections[section]}`);
    if (item.isInferred) box.dataset['inferred'] = 'true';
    if (item.node === null) box.dataset['external'] = 'true';
    box.append(el(owner, 'strong', { text: item.name }));
    for (const [className, content] of [['card-version', item.version], ['card-purpose', item.purpose], ['card-counts', counts.join(' ')]] as const) if (content !== '') box.append(el(owner, 'span', { className, text: content }));
    impacts.mark(item.card, box);
    const notes = [item.node === null && say('cardExternal'), isBack && say('cardBack', { name: item.name }), item.outsideFor && say(OUTSIDE_NOTE[item.outsideFor]), item.via && say('cardVia', { name: item.via }), item.inside && say('cardInside', { name: item.inside })].filter((note) => typeof note === 'string');
    const act = user(() => {
      if (isFound && item.node === null) return showExternal(item.card);
      if (isFound) {
        // The way to the card shows only without the search.
        state.change({ query: '' });
        leave();
        page.afterDrawing(() => { if (chosen) rows.get(chosen.path)?.focus(); });
      } else choose(path, item);
      state.select(item.node);
    });
    const made = row({ ...place, path, act, mark: isBack ? '↻' : canOpen ? (open.has(path) ? '▾' : '▸') : isFound ? '' : '·', toggle: canOpen ? toggled(path) : undefined }, [box, ...notes.map((note) => el(owner, 'span', { className: 'card-note', text: note }))]);
    made.setAttribute('aria-selected', 'false');
    return made;
  }

  // The rows of one list.
  function rowsOf(path: string, list: List, level: number): HTMLElement[] {
    const { items, total } = list, hasOutside = path === ROOTS && facts.outside > 0, size = total + Number(hasOutside);
    const made = items.map((item, at) => cardRow(path, item, { level, size, at: at + 1 }));
    if (items.length < total) {
      const more = redrawing(() => {
        const next = longer(path, list), first = next.items[items.length];
        open.set(path, next);
        if (first) focusRow(`${path}/${first.card}`);
      });
      made.push(row({ path: `${path}/more`, level, size, at: items.length + 1, mark: '', act: more }, [el(owner, 'span', { className: 'cards-more', text: say('cardsMore', { count: total - items.length }) })]));
    }
    if (hasOutside) {
      const toggle = toggled(OUTSIDE);
      made.push(row({ path: OUTSIDE, level, size, at: size, mark: open.has(OUTSIDE) ? '▾' : '▸', act: toggle, toggle }, [el(owner, 'span', { className: 'cards-outside', text: `${say('cardsOutside')} ${facts.outside}` })]));
    }
    return made;
  }

  // Adds the rows of a list, each with those of the open lists below it.
  function fill(tree: HTMLElement, path: string, list: List): void {
    // The rest of the list of each level. The tree can be too deep for a recursion.
    const rest = [rowsOf(path, list, 1).reverse()];
    for (let level = rest.at(-1); level; level = rest.at(-1)) {
      const next = level.pop(), below = next && open.get(next.dataset['path']!);
      if (next) tree.append(next);
      else rest.pop();
      if (below) rest.push(rowsOf(next.dataset['path']!, below, rest.length + 1).reverse());
    }
  }

  function markChosen(query: string): void {
    marked?.setAttribute('aria-selected', 'false');
    marked = chosen ? rows.get(query === '' ? chosen.path : `${searchPath(query)}/${chosen.item.card}`) : undefined;
    marked?.setAttribute('aria-selected', 'true');
  }

  function drawTree(query: string): void {
    const path = query === '' ? ROOTS : searchPath(query), { cards, idleRecipes, unusedSources } = facts, list = open.get(path) ?? ask(path, 0);
    open.set(path, list);
    rows = new Map();
    const parts: HTMLElement[] = [], tree = el(owner, 'div', { dataRole: 'card-tree' });
    impacts.look((isSearch(path) ? [list] : [...open.values()]).flatMap(({ items }) => items.map(({ card }) => card)));
    fill(tree, path, list);
    markChosen(query);
    if (rows.size > 0) {
      tree.setAttribute('role', 'tree');
      tree.setAttribute('aria-label', say('packagesView'));
      arrowKeyStops(tree, '[role="treeitem"]', 'column');
      parts.push(tree);
    } else if (cards > 0 || idleRecipes + unusedSources === 0) parts.push(el(owner, 'p', { dataRole: 'cards-empty', text: say(cards > 0 ? 'cardsNoMatch' : 'cardsNone') }));
    if (query === '' && idleRecipes + unusedSources > 0) {
      const line = el(owner, 'p', { className: 'cards-unused', dataRole: 'cards-unused', text: `${say('cardsUnused', { recipes: idleRecipes, sources: unusedSources })} ` });
      line.append(action(owner, 'cards-to-table', say('cardsToTable'), user(() => {
        page.send({ type: 'tab', tab: 'packages' });
        page.showView('table');
      }), 'link'));
      parts.push(line);
    }
    impacts.draw();
    treeHost.replaceChildren(...parts);
  }

  const showRow = user((node: number) => {
    state.asOneStep(() => {
      state.select(node);
      page.reveal(node, true);
    });
    page.showView('table');
  });

  function memberNote(section: Section, element: JsonObject): string {
    const parameters = element['build_parameter'], count = Array.isArray(parameters) ? parameters.length : 0, location = section === 'sources' ? str(element, 'software_downloadLocation') : '';
    const times = [str(element, 'build_buildStartTime'), str(element, 'build_buildEndTime')].filter((time) => time !== '').join(' – ');
    return [str(element, 'build_buildType'), times, count > 0 ? say('memberParameters', { count }) : '', location === 'NOASSERTION' ? '' : location].filter((part) => part !== '').join('\n');
  }

  const memberRow = (section: Section) => ({ node, isInferred, files }: Member): HTMLElement => {
    const element = elementAt(side, node), version = element['software_packageVersion'], purpose = element['software_primaryPurpose'], name = nodeLabel(element);
    const made = el(owner, 'li', { dataRole: 'card-member' }), go = action(owner, 'card-member-row', say('memberRow'), () => showRow(node), 'link');
    if (isInferred) made.dataset['inferred'] = 'true';
    go.dataset['node'] = String(node);
    go.setAttribute('aria-label', `${say('memberRow')}: ${name}`);
    const what = el(owner, 'span', { className: 'card-member-name', text: typeof version === 'string' ? `${name} ${version}` : name });
    const note = memberNote(section, element);
    if (note !== '') what.append(el(owner, 'span', { className: 'card-member-note', text: note }));
    made.append(
      what,
      el(owner, 'span', { className: 'card-member-kind', text: typeof purpose === 'string' ? purpose : primaryType(element).replace(/^.*_/, '') }),
      go,
      ...(files > 0 ? [fileList(section, node, name, files)] : []),
    );
    return made;
  };

  // A search draws only the list again, so the field keeps the focus.
  function fileList(section: Section, node: number, name: string, count: number): HTMLElement {
    const { files } = chosen!, key = `${section} ${node}` as const, label = say('memberFiles', { count });
    const made = el(owner, 'div', { className: 'card-files', dataRole: 'card-files' }), body = el(owner, 'div'), search = el(owner, 'input', { dataRole: 'card-files-search' }), list = el(owner, 'ul'), message = el(owner, 'p');
    const toggle = action(owner, 'card-files-toggle', label, () => {
      if (!files.delete(key)) files.set(key, { query: '', shown: STEP });
      draw();
    }, 'link');
    const more = action(owner, 'card-files-more', '', () => {
      const from = list.children.length;
      files.get(key)!.shown += STEP;
      addFiles(STEP);
      list.children[from]?.querySelector('button')?.focus();
    }, 'link');
    toggle.setAttribute('aria-label', `${label}, ${name}`);
    message.setAttribute('role', 'status');
    search.type = 'search';
    search.placeholder = say('filesSearch');
    search.setAttribute('aria-label', `${say('filesSearch')}: ${name}`);
    search.addEventListener('input', () => {
      files.set(key, { query: search.value, shown: STEP });
      list.replaceChildren();
      addFiles(STEP);
    });
    function addFiles(most: number): void {
      const { items, total } = filesOf(side, node, files.get(key)!.query, list.children.length, most);
      list.append(...items.map((file) => {
        const line = el(owner, 'li', { dataRole: 'card-file' }), go = action(owner, 'card-file-row', say('memberRow'), () => showRow(file.node), 'link');
        go.setAttribute('aria-label', `${say('memberRow')}: ${file.name}`);
        line.append(el(owner, 'span', { className: 'card-member-name', text: file.name }), go);
        return line;
      }));
      const left = total - list.children.length;
      message.textContent = total === 0 ? say('filesNoMatch') : '';
      more.textContent = say('cardsMore', { count: left });
      if (left > 0) body.append(more);
      else more.remove();
    }
    function draw(): void {
      const open = files.get(key);
      toggle.setAttribute('aria-expanded', String(open !== undefined));
      list.replaceChildren();
      body.replaceChildren(...(open ? [...(count > FEW || open.query !== '' ? [search] : []), list, message] : []));
      if (!open) return;
      search.value = open.query;
      addFiles(open.shown);
    }
    made.append(toggle, body);
    draw();
    return made;
  }

  // A package without the purpose patch is source code, whatever else its purpose says.
  function sourceLists(sources: readonly Member[]): Record<'sources' | 'patches' | 'otherSources', Member[]> {
    const made: ReturnType<typeof sourceLists> = { sources: [], patches: [], otherSources: [] }, files: Member[] = [];
    for (const member of sources) {
      const element = elementAt(side, member.node), purpose = element['software_primaryPurpose'];
      if (purpose === 'patch') made.patches.push(member);
      else if (primaryType(element) === 'software_Package') made.sources.push(member);
      else (purpose === 'source' ? files : made.otherSources).push(member);
    }
    made.sources.push(...files);
    return made;
  }

  const showCard = user((node: number) => {
    page.showInPackages(node);
    page.afterDrawing(() => { if (chosen) rows.get(chosen.path)?.focus(); });
  });

  function showExternal(card: number): void {
    const way = pathTo(side, card);
    state.asOneStep(() => {
      state.change({ query: '' });
      state.select(null);
    });
    openWay(listOf(way), way);
    page.afterDrawing(() => { if (chosen) rows.get(chosen.path)?.focus(); });
  }

  function tieRow({ card, node, name, version, via, kinds }: Tie): HTMLElement {
    const made = el(owner, 'li', { dataRole: 'card-tie' }), go = action(owner, 'card-tie-card', say('tieCard'), () => (node === null ? user(() => showExternal(card))() : showCard(node)), 'link');
    const notes = [...kinds.map(({ type, scope }) => `${type} ${scope}`.trimEnd()), ...(via === null ? [] : [say('cardVia', { name: via })]), ...(node === null ? [say('cardExternal')] : [])];
    go.setAttribute('aria-label', `${say('tieCard')}: ${name}`);
    made.append(el(owner, 'span', { className: 'card-member-name', text: `${name} ${version}`.trimEnd() }), el(owner, 'span', { className: 'card-member-kind', text: notes.join(', ') }), go);
    return made;
  }

  // Yocto gives them to the recipe. A member that is not installed says its section, because a recipe often has the name of its package.
  function vulnerabilities(card: number, members: Record<Section, Member[]>): Vulnerability[] {
    const sections = new Map([...SECTIONS].reverse().flatMap((section) => members[section].map(({ node }) => [node, section] as const)));
    return impacts.of(card).map((flaw) => {
      const label = nodeLabel(elementAt(side, flaw.node)), section = sections.get(flaw.node) ?? 'installed';
      return { ...flaw, name: section === 'installed' ? label : `${label} · ${say(SECTION_LABEL[section])}` };
    });
  }

  const showFinding = user((key: string) => {
    state.asOneStep(() => page.showFinding(key));
    page.showView('table');
  });

  function rangeButton(group: string, label: string, key: string): HTMLElement {
    const isChosen = impacts.chosen() === group, made = action(owner, 'card-vulnerability-range', say('impactShow'), () => chooseVulnerability(isChosen ? '' : group, key), 'link');
    made.setAttribute('aria-pressed', String(isChosen));
    made.setAttribute('aria-label', `${say('impactShow')}: ${label}`);
    made.dataset['key'] = key;
    return made;
  }

  const canEdit = (): boolean => page.screen().mode.kind !== 'viewOnly';
  function judgeButton(group: string, label: string, node: number, name: string): HTMLElement[] {
    if (!canEdit() || !edits.canJudge(group, node)) return [];
    const words = say(edits.given().flaws.get(node)?.some((flaw) => flaw.group === group) ? 'judge' : 'addJudgment'), made = action(owner, 'card-judge', words, drawing(() => editor.judge(group, node)), 'link');
    made.dataset['key'] = `${node} ${group}`;
    made.setAttribute('aria-label', `${words}: ${say('judgmentTitle', { vulnerability: label, name })}`);
    return [made];
  }

  function addJudgment({ card, name }: Item, node: number): HTMLElement[] {
    const held = new Set(impacts.of(card).map(({ group }) => group)), groups = [...edits.given().groups.keys()], canAdd = (group: string): boolean => !held.has(group) && edits.canJudge(group, node);
    if (!canEdit() || !groups.some(canAdd)) return [];
    const made = action(owner, 'card-add-judgment', say('addJudgment'), drawing(() => editor.judgeChosenVulnerability(node, groups.filter(canAdd))));
    made.setAttribute('aria-label', `${say('addJudgment')}: ${name}`);
    return [made];
  }

  const reachingRow = ({ card, name }: Item, node: number) => ({ isOutside, flaw: { group, label, impact, key }, nearestWorst, others }: Reaching): HTMLElement => {
    const made = el(owner, 'li', { dataRole: 'card-reaching' }), what = el(owner, 'span', { className: 'card-member-name', text: `${label} ` }), way = wayDown(side, card, nearestWorst);
    const badge = el(owner, 'span', { className: 'impact', text: say(IMPACT_LABEL[impact]) }), go = action(owner, 'card-reaching-card', say('tieCard'), () => showCard(impacts.nodeOfSpreading(nearestWorst)), 'link');
    badge.dataset['impact'] = impact;
    go.setAttribute('aria-label', `${say('tieCard')}: ${way.at(-1)}`);
    what.append(badge, el(owner, 'span', { className: 'card-member-note', text: [...(isOutside ? [say('reachingOutside')] : []), way.join(' → '), ...(others.length > 0 ? [say('impactOthers', { count: others.length })] : [])].join('\n') }));
    made.append(what, ...judgeButton(group, label, node, name), rangeButton(group, label, key), go);
    return made;
  };

  function vulnerabilityRow({ key, group, label, said, impact, name, node }: Vulnerability): HTMLElement {
    const made = el(owner, 'li', { dataRole: 'card-vulnerability' }), what = el(owner, 'span', { className: 'card-member-name', text: label });
    if (said) {
      const badge = el(owner, 'span', { className: 'impact', text: said.status });
      badge.dataset['impact'] = impact;
      what.append(' ', badge);
    }
    if (said?.justification) what.append(el(owner, 'span', { className: 'card-member-note', text: said.justification }));
    const go = action(owner, 'card-vulnerability-row', say('memberRow'), () => showFinding(key), 'link');
    go.setAttribute('aria-label', `${say('memberRow')}: ${label}`);
    made.append(what, el(owner, 'span', { className: 'card-member-kind', text: name }), ...judgeButton(group, label, node, name), rangeButton(group, label, key), go);
    return made;
  }

  // One list of the details, or nothing for an empty one.
  function part<T>(id: Part, label: CopyKey, all: readonly T[], draw: (item: T) => HTMLElement): HTMLElement[] {
    if (!chosen || all.length === 0) return [];
    const { shown } = chosen, count = shown[id], made = el(owner, 'section'), list = el(owner, 'ul');
    made.dataset['section'] = id;
    list.append(...all.slice(0, count).map(draw));
    made.append(el(owner, 'h3', { text: `${say(label)} ${all.length}` }), list);
    if (count < all.length) {
      made.append(action(owner, 'card-members-more', say('cardsMore', { count: all.length - count }), drawing(() => {
        shown[id] += STEP;
        page.afterDrawing(() => detailsHost.querySelectorAll(`[data-section="${id}"] > ul > li`)[count]?.querySelector<HTMLElement>('button')?.focus());
      }), 'link'));
    }
    return [made];
  }

  function drawExternal({ name }: Item, ties: Record<'needs' | 'neededBy', Tie[]>): void {
    const create = action(owner, 'card-create', say('cardCreate'), drawing(() => editor.createWithId(name)));
    detailsHost.replaceChildren(
      el(owner, 'h2', { text: name }),
      el(owner, 'p', { dataRole: 'card-external', text: say('cardExternalHint') }),
      ...part('neededBy', 'sectionNeededBy', ties.neededBy, tieRow),
      ...(canEdit() && IS_ID.test(name) ? [create] : []),
    );
  }

  function drawDetails(selected: number | null): void {
    if (!chosen) {
      const isEmpty = facts.cards === 0 && selected === null;
      return detailsHost.replaceChildren(...(isEmpty ? [] : [el(owner, 'p', { dataRole: 'card-none', text: selected === null ? say('cardChoose') : say('cardAbsent', { name: displayName(elementAt(side, selected)) }) })]));
    }
    if (chosen.item.node === null) return drawExternal(chosen.item, chosen.ties);
    const { item, item: { node }, members, ties, reaching } = chosen, lists = sourceLists(members.sources), isChosen = ({ flaw }: Reaching): boolean => flaw.group === impacts.chosen(), heading = el(owner, 'h2', { text: item.name });
    if (item.version !== '') heading.append(' ', el(owner, 'span', { className: 'card-version', text: item.version }));
    detailsHost.replaceChildren(
      heading,
      packageFacts(owner, page.lang(), elementAt(side, node), cellsOf(side, node, edits.given()), showRow),
      ...part('needs', 'sectionNeeds', ties.needs, tieRow),
      ...part('neededBy', 'sectionNeededBy', ties.neededBy, tieRow),
      ...part('vulnerabilities', 'tabVulnerabilities', vulnerabilities(item.card, members), vulnerabilityRow),
      ...part('reaching', 'sectionReaching', [...reaching].sort((a, b) => Number(isChosen(b)) - Number(isChosen(a))), reachingRow(item, node)),
      ...addJudgment(item, node),
      ...part('installed', 'sectionInstalled', members.installed, memberRow('installed')),
      ...part('build', 'sectionBuild', members.build, memberRow('build')),
      ...part('sources', 'sectionSourceCode', lists.sources, memberRow('sources')),
      ...part('patches', 'sectionPatches', lists.patches, memberRow('sources')),
      ...part('otherSources', 'sectionOtherSources', lists.otherSources, memberRow('sources')),
      ...part('distribution', 'sectionDistribution', members.distribution, memberRow('distribution')),
    );
  }

  return {
    draw(): void {
      const isShown = page.screen().page.kind === 'packages', isOpening = isShown && !wasShown;
      wasShown = isShown;
      if (!isShown) return;
      settle(isOpening);
      const { selected, query } = state.view(), wanted = query.trim(), lang = page.lang();
      const nextTree = JSON.stringify([version, lang, wanted]), nextDetails = JSON.stringify([version, lang, selected, chosen?.path, chosen?.shown]);
      if (nextTree === treeKey) markChosen(wanted);
      else drawTree(wanted);
      if (nextDetails !== detailsKey) drawDetails(selected);
      treeKey = nextTree;
      detailsKey = nextDetails;
    },
  };
}
