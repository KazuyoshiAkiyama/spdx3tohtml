import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ColumnId } from '../src/model/tables.ts';
import type { GridTab } from '../src/model/tabs.ts';
import { browserNavHost, decodeNav, encodeNav, navHostOf, navSync, START_NAV, stepOver, type Nav } from '../src/app/nav-history.ts';
import { fakeHistory } from './support/fake-history.ts';

const isColumn = (_tab: GridTab, id: string): id is ColumnId => id === 'name' || id === 'property:x';

const SCREEN: Nav = {
  page: 'graph',
  tab: 'files',
  element: 'urn:fw?a=b&c#d é',
  row: '3:CVE-1',
  scope: 'urn:lib',
  breadcrumb: ['urn:fw', 'urn:fw-file'],
  type: 'software_Package',
  filters: { files: { name: { contains: 'lib', values: ['a b', 'c'] }, 'property:x': { contains: 'x', values: null } }, packages: { name: { contains: 'z', values: null } } },
  graphReturnsToTable: true,
};

describe('the hash of a screen', () => {
  it('is empty for the start screen', () => {
    assert.equal(encodeNav(START_NAV), '');
    assert.deepEqual(decodeNav('', isColumn), START_NAV);
    assert.deepEqual(decodeNav('#', isColumn), START_NAV);
  });

  it('decodes to the screen that it encodes, also for characters of a URL', () => {
    assert.deepEqual(decodeNav(encodeNav(SCREEN), isColumn), SCREEN);
    assert.deepEqual(decodeNav(encodeNav(SCREEN).slice(1), isColumn), SCREEN);
  });

  it('gives equal hashes to equal screens whatever the order of the filters', () => {
    const swapped: Nav = { ...SCREEN, filters: { packages: SCREEN.filters.packages ?? {}, files: { 'property:x': { contains: 'x', values: null }, name: { contains: 'lib', values: ['a b', 'c'] } } } };
    assert.equal(encodeNav(swapped), encodeNav(SCREEN));
  });

  it('leaves out a tab whose filters are empty', () => {
    assert.equal(encodeNav({ ...START_NAV, filters: { files: {}, packages: { name: { contains: ' ', values: null } } } }), '');
  });

  it('keeps the order of the breadcrumb', () => {
    assert.equal(encodeNav({ ...START_NAV, breadcrumb: ['urn:b', 'urn:a'] }), '#trail=urn%3Ab&trail=urn%3Aa');
    assert.deepEqual(decodeNav('#trail=urn%3Ab&trail=urn%3Aa', isColumn).breadcrumb, ['urn:b', 'urn:a']);
  });
});

describe('an invalid hash', () => {
  const filter = (value: unknown): string => `#f=${encodeURIComponent(JSON.stringify(value))}`;
  const bad = [
    '#tab=__proto__', '#tab=nope&page=nope', '#from=TABLE', '#from=1', '#page=GRAPH', '#=&&==&el', '#%E0%A4%A', '#row=&scope=&trail=&trail=', '#f=', '#f={', '#f=null', '#f=[]', '#f=5',
    filter({ files: { name: { contains: 1, values: null } } }),
    filter({ files: { name: { contains: '', values: 'x' } } }),
    filter({ files: { name: { contains: '', values: [1] } } }),
    filter({ files: { name: 'x' } }),
    filter({ files: { notAColumn: { contains: 'a', values: null } } }),
    filter({ document: { name: { contains: 'a', values: null } } }),
    filter({ __proto__: { name: { contains: 'a', values: null } } }),
    filter({ files: { constructor: { contains: 'a', values: null } } }),
    filter({ nope: {} }),
  ];
  for (const hash of bad) {
    it(`gives no wrong screen for ${hash.slice(0, 40)}`, () => {
      assert.deepEqual(decodeNav(hash, isColumn), START_NAV);
    });
  }

  it('drops a wrong column or tab on its own, and keeps the filters that are right', () => {
    const nav = decodeNav(filter({
      files: { name: { contains: 'ok', values: null }, notAColumn: { contains: 'a', values: null }, 'property:x': { contains: 7, values: null } },
      packages: { toString: { contains: 'a', values: null } },
      document: { name: { contains: 'a', values: null } },
      licenses: 'x',
    }), isColumn);
    assert.deepEqual(nav.filters, { files: { name: { contains: 'ok', values: null } } });
  });

  it('keeps the parts that are right when only another part is wrong', () => {
    const nav = decodeNav('#tab=licenses&page=graph&el=urn%3Aa&type=Person&f=%7B', isColumn);
    assert.deepEqual(nav, { ...START_NAV, page: 'graph', tab: 'licenses', element: 'urn:a', type: 'Person' });
  });
});

describe('the browser host', () => {
  function fakeView(options: { pushState?: boolean } = {}) {
    const calls: string[] = [];
    const listeners = new Map<string, (event?: { persisted: boolean }) => void>();
    const view = {
      location: {
        hash: '',
        replace(url: string) {
          calls.push(`location.replace ${url}`);
        },
      },
      history: {
        state: null as unknown,
        ...(options.pushState === false ? {} : {
          pushState(state: unknown, _title: string, url: string) {
            calls.push(`push ${url} ${JSON.stringify(state)}`);
          },
        }),
        replaceState(state: unknown, _title: string, url: string) {
          calls.push(`replace ${url} ${JSON.stringify(state)}`);
        },
        go(delta: number) {
          calls.push(`go ${delta}`);
        },
      },
      addEventListener: (type: string, listener: (event?: { persisted: boolean }) => void) => void listeners.set(type, listener),
      removeEventListener: (type: string) => void listeners.delete(type),
    };
    return { view: view as unknown as Window, raw: view, calls, listeners };
  }

  it('writes the hash and the position of the entry with pushState and replaceState, and steps with go', () => {
    const { view, raw, calls } = fakeView();
    const host = browserNavHost(view);
    raw.location.hash = '#tab=files';
    host.push('#tab=licenses', 1);
    host.replace('', 1);
    host.go?.(-1);
    assert.deepEqual(calls, ['push #tab=licenses {"nav":1}', 'replace # {"nav":1}', 'go -1']);
  });

  it('writes only the position for the hash that the address shows, and keeps the address as it is', () => {
    const { view, raw, calls } = fakeView();
    const host = browserNavHost(view);
    host.replace('', 0);
    raw.history.replaceState = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    host.replace('', 0);
    assert.deepEqual(calls, ['replace undefined {"nav":0}']);
  });

  it('reads the position from the state of the entry, and no position from a state that the page did not write', () => {
    const { view, raw } = fakeView();
    const host = browserNavHost(view);
    raw.history.state = { nav: 3 };
    assert.equal(host.position(), 3);
    for (const state of [null, 5, 'nav', [], { nav: '3' }, { other: 1 }]) {
      raw.history.state = state;
      assert.equal(host.position(), null, JSON.stringify(state));
    }
  });

  it('falls back to the hash of the location when pushState is missing', () => {
    const { view, raw, calls } = fakeView({ pushState: false });
    const host = browserNavHost(view);
    host.push('#tab=files', 1);
    assert.equal(raw.location.hash, '#tab=files');
    host.replace('#tab=licenses', 1);
    assert.deepEqual(calls, ['replace #tab=licenses {"nav":1}']);
  });

  it('falls back when pushState and replaceState throw a SecurityError', () => {
    const { view, raw, calls } = fakeView();
    raw.history.pushState = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    raw.history.replaceState = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    const host = browserNavHost(view);
    host.push('#tab=files', 1);
    host.replace('#tab=licenses', 1);
    assert.equal(raw.location.hash, '#tab=files');
    assert.deepEqual(calls, ['location.replace #tab=licenses']);
  });

  it('reports the hash at the time of a popstate or hashchange, a return from the back-forward cache, and stops on release', () => {
    const { view, raw, listeners } = fakeView();
    const seen: string[] = [];
    const stop = browserNavHost(view).listen((hash) => void seen.push(hash), () => void seen.push('restored'));
    raw.location.hash = '#tab=files';
    listeners.get('popstate')?.();
    raw.location.hash = '#tab=other';
    listeners.get('hashchange')?.();
    listeners.get('pageshow')?.({ persisted: false });
    listeners.get('pageshow')?.({ persisted: true });
    assert.deepEqual(seen, ['#tab=files', '#tab=other', 'restored']);
    stop();
    assert.equal(listeners.size, 0);
  });

  it('is the default only for a window that has a history', () => {
    const given = fakeHistory().host;
    assert.equal(navHostOf(given, null), given);
    assert.equal(navHostOf(null, fakeView().view), null);
    assert.equal(navHostOf(undefined, null), null);
    assert.equal(navHostOf(undefined, {} as Window), null);
    assert.notEqual(navHostOf(undefined, fakeView().view), null);
  });
});

describe('the step over an entry with the screen that is shown', () => {
  const cases: [from: number, to: number, lastPageIndex: number, step: -1 | 0 | 1, why: string][] = [
    [3, 2, 4, -1, 'Back goes on back'],
    [2, 1, 4, -1, 'Back goes on back to the first entry'],
    [1, 0, 4, 0, 'Back stops on the first entry'],
    [1, 2, 4, 1, 'Forward goes on forward'],
    [2, 3, 4, 1, 'Forward goes on forward to the last entry'],
    [3, 4, 4, 0, 'Forward stops on the last entry'],
    [2, 2, 4, 0, 'no move'],
    [0, 3, 4, 1, 'a move of several entries forward'],
    [4, 1, 4, -1, 'a move of several entries back'],
  ];
  for (const [from, to, lastPageIndex, step, why] of cases) {
    it(`is ${step} from ${from} to ${to} with ${lastPageIndex} the last entry: ${why}`, () => {
      assert.equal(stepOver(from, to, lastPageIndex), step);
    });
  }
});

describe('the entries of the history', () => {
  function open(initial = '', options: { keepsState?: boolean; later?: (work: () => void) => void } = {}) {
    const past = fakeHistory(initial, options);
    let screen = START_NAV;
    const applied: string[] = [];
    const sync = navSync(past.host, () => screen, (hash) => {
      applied.push(hash);
      screen = decodeNav(hash, isColumn);
      sync.drawn();
    }, options.later);
    const show = (next: Partial<Nav>): void => {
      screen = { ...screen, ...next };
      sync.drawn();
    };
    return { past, sync, applied, show, screen: () => screen };
  }

  it('makes one entry of an action that changes the screen in several steps, nested actions included', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => {
      page.show({ tab: 'files' });
      page.sync.navigate(() => page.show({ element: 'urn:a' }));
      page.show({ type: 'software_File' });
    });
    assert.deepEqual(page.past.entries, ['', '#tab=files&el=urn%3Aa&type=software_File']);
    assert.equal(page.past.at(), 1);
  });

  it('makes no entry of an action that leaves the screen as it was', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.sync.navigate(() => undefined);
    assert.deepEqual(page.past.entries, ['', '#tab=files']);
  });

  it('replaces the entry for a change of the screen that is no action, and leaves the others', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.show({ element: 'urn:a' });
    page.show({ element: 'urn:b' });
    assert.deepEqual(page.past.entries, ['', '#tab=files&el=urn%3Ab']);
  });

  it('writes after the drawing if it can, one entry for each action and none after a step back', () => {
    const work: (() => void)[] = [], page = open('', { later: (run) => void work.push(run) }), draw = (): void => work.splice(0).forEach((run) => run());
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    assert.deepEqual(page.past.entries, ['']);
    page.show({ element: 'urn:a' });
    draw();
    assert.deepEqual(page.past.entries, ['', '#tab=files&el=urn%3Aa']);
    page.show({ element: 'urn:b' });
    page.sync.navigate(() => page.show({ tab: 'packages' }));
    page.sync.navigate(() => page.show({ tab: 'files' }));
    draw();
    assert.deepEqual(page.past.entries, ['', '#tab=files&el=urn%3Ab', '#el=urn%3Ab', '#tab=files&el=urn%3Ab']);
    page.sync.navigate(() => page.show({ element: null }));
    page.past.back();
    draw();
    assert.deepEqual([page.past.entries.length, page.past.at(), page.screen().tab], [4, 2, 'packages']);
    page.sync.navigate(() => page.show({ tab: 'licenses' }));
    page.past.go(2);
    draw();
    assert.deepEqual(page.past.entries.slice(2), ['#el=urn%3Ab', '#tab=licenses&el=urn%3Ab']);
  });

  it('ignores the hash that it wrote itself, as the hashchange of the fallback sends it back', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.past.go(1);
    assert.deepEqual(page.applied, []);
  });

  it('restores the screen of an entry that Back or Forward reaches, and writes no entry for it', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.sync.navigate(() => page.show({ tab: 'licenses', element: 'urn:a' }));
    page.past.go(0);
    assert.deepEqual(page.applied, ['']);
    assert.deepEqual(page.screen(), START_NAV);
    page.past.go(2);
    assert.equal(page.screen().element, 'urn:a');
    assert.deepEqual(page.past.entries, ['', '#tab=files', '#tab=licenses&el=urn%3Aa']);
  });

  it('numbers each entry that it pushes one more than the entry before it, and keeps the number on a replace', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.sync.navigate(() => page.show({ element: 'urn:a' }));
    page.show({ element: 'urn:b' });
    assert.deepEqual(page.past.positions, [0, 1, 2]);
    page.past.back();
    page.sync.navigate(() => page.show({ tab: 'licenses' }));
    assert.deepEqual(page.past.positions, [0, 1, 2]);
    assert.deepEqual(page.past.entries, ['', '#tab=files', '#tab=licenses']);
  });

  it('steps over an entry with the screen that is shown, so that one Back changes the screen', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.sync.navigate(() => page.show({ element: 'urn:a' }));
    page.show({ element: null });
    assert.deepEqual(page.past.entries, ['', '#tab=files', '#tab=files']);
    page.past.back();
    assert.equal(page.past.at(), 0);
    assert.deepEqual(page.screen(), START_NAV);
    page.past.forward();
    assert.equal(page.screen().tab, 'files');
    page.past.forward();
    assert.equal(page.past.at(), 2, 'Forward goes on to the last entry');
    assert.equal(page.past.left(), 0, 'and not past it');
    assert.equal(page.past.entries.length, 3);
  });

  it('does not step past the first entry on Back, and steps over the entry on Forward', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ element: 'urn:a' }));
    page.show({ element: null });
    page.sync.navigate(() => page.show({ tab: 'files' }));
    assert.deepEqual(page.past.entries, ['', '', '#tab=files']);
    page.past.back();
    assert.deepEqual(page.screen(), START_NAV);
    page.past.back();
    assert.equal(page.past.at(), 0);
    assert.equal(page.past.left(), 0, 'Back does not leave the page');
    page.past.forward();
    assert.equal(page.past.at(), 2);
    assert.equal(page.screen().tab, 'files');
  });

  it('steps over a run of entries with the screen that is shown, an entry that is another form of the screen included', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.sync.navigate(() => page.show({ tab: 'licenses' }));
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.past.rewrite(2, '#tab=files&tab=licenses');
    page.past.back();
    assert.equal(page.past.at(), 0);
    assert.deepEqual(page.screen(), START_NAV);
    assert.deepEqual(page.past.entries, ['', '#tab=files', '#tab=files', '#tab=files']);
  });

  it('steps over nothing for a host that keeps no state, as the fallback to the hash of the location', () => {
    const page = open('', { keepsState: false });
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.sync.navigate(() => page.show({ element: 'urn:a' }));
    page.show({ element: null });
    page.past.back();
    assert.equal(page.past.at(), 1);
    assert.deepEqual(page.applied, []);
    page.past.back();
    assert.deepEqual(page.screen(), START_NAV);
    assert.equal(page.past.left(), 0);
    assert.equal(page.past.host.go, undefined);
    assert.deepEqual(page.past.goes, []);
  });

  it('numbers an entry that it did not write after the entry shown, so that a step over an entry before it goes back', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.sync.navigate(() => page.show({ element: 'urn:a' }));
    page.past.back();
    page.past.typed('#tab=licenses');
    assert.deepEqual(page.past.positions, [0, 1, 2]);
    page.show({ tab: 'files' });
    page.past.back();
    assert.equal(page.past.at(), 0, 'one Back steps over the entry with the screen that is shown');
    assert.deepEqual(page.screen(), START_NAV);
    page.sync.navigate(() => page.show({ type: 'Person' }));
    assert.deepEqual(page.past.positions, [0, 1]);
  });

  it('forgets the entries that a link to another document cut, when the page comes back from the back-forward cache', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ element: 'urn:p' }));
    page.sync.navigate(() => page.show({ element: 'urn:q' }));
    page.past.back();
    page.past.leave();
    page.past.back();
    page.show({ element: null });
    page.past.back();
    page.past.forward();
    assert.equal(page.past.at(), 1);
    assert.equal(page.past.left(), 0, 'Forward does not step onto the other document');
    assert.deepEqual(page.past.goes, []);
  });

  it('turns the entry of a hash that is not the canonical form into the canonical form', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.past.rewrite(0, '#el=urn%3Aa&tab=nope');
    page.past.go(0);
    assert.equal(page.screen().element, 'urn:a');
    assert.deepEqual(page.past.entries, ['#el=urn%3Aa', '#tab=files']);
  });

  it('opens on the hash of the page, and draws only when there is none', () => {
    const empty = open();
    assert.equal(empty.sync.start(), false);
    assert.deepEqual(empty.applied, []);
    assert.deepEqual(empty.past.entries, ['']);

    const typed = open('#tab=files&el=urn%3Aa');
    assert.equal(typed.sync.start(), true);
    assert.deepEqual(typed.applied, ['#tab=files&el=urn%3Aa']);
    assert.deepEqual(typed.past.entries, ['#tab=files&el=urn%3Aa']);

    const odd = open('#el=urn%3Aa&tab=files&page=nope');
    assert.equal(odd.sync.start(), true);
    assert.deepEqual(odd.past.entries, ['#tab=files&el=urn%3Aa']);
  });

  it('stops listening when it is stopped', () => {
    const page = open();
    page.sync.start();
    assert.equal(page.past.listening(), true);
    page.sync.stop();
    assert.equal(page.past.listening(), false);
  });

  it('runs the actions and writes nothing for a page without a host', () => {
    let ran = 0;
    const sync = navSync(null, () => START_NAV, () => void (ran += 100));
    assert.equal(sync.start(), false);
    sync.navigate(() => void (ran += 1));
    sync.drawn();
    sync.stop();
    assert.equal(ran, 1);
  });
});
