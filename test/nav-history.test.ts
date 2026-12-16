import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ColumnId, GridTab } from '../src/model/tables.ts';
import { browserNavHost, decodeNav, encodeNav, navHostOf, navSync, START_NAV, type Nav, type NavHost } from '../src/app/nav-history.ts';

const isColumn = (_tab: GridTab, id: string): id is ColumnId => id === 'name' || id === 'property:x';

const SCREEN: Nav = {
  page: 'graph',
  tab: 'files',
  element: 'urn:fw?a=b&c#d é',
  row: '3:CVE-1',
  scope: 'urn:lib',
  trail: ['urn:fw', 'urn:fw-file'],
  type: 'software_Package',
  filters: { files: { name: { contains: 'lib', values: ['a b', 'c'] }, 'property:x': { contains: 'x', values: null } }, packages: { name: { contains: 'z', values: null } } },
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

  it('keeps the order of the trail', () => {
    assert.equal(encodeNav({ ...START_NAV, trail: ['urn:b', 'urn:a'] }), '#trail=urn%3Ab&trail=urn%3Aa');
    assert.deepEqual(decodeNav('#trail=urn%3Ab&trail=urn%3Aa', isColumn).trail, ['urn:b', 'urn:a']);
  });
});

describe('a hostile hash', () => {
  const filter = (value: unknown): string => `#f=${encodeURIComponent(JSON.stringify(value))}`;
  const bad = [
    '#tab=__proto__', '#tab=nope&page=nope', '#page=GRAPH', '#=&&==&el', '#%E0%A4%A', '#row=&scope=&trail=&trail=', '#f=', '#f={', '#f=null', '#f=[]', '#f=5',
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
    const listeners = new Map<string, () => void>();
    const view = {
      location: {
        hash: '',
        replace(url: string) {
          calls.push(`location.replace ${url}`);
        },
      },
      history: {
        ...(options.pushState === false ? {} : {
          pushState(_state: unknown, _title: string, url: string) {
            calls.push(`push ${url}`);
          },
        }),
        replaceState(_state: unknown, _title: string, url: string) {
          calls.push(`replace ${url}`);
        },
      },
      addEventListener: (type: string, listener: () => void) => void listeners.set(type, listener),
      removeEventListener: (type: string) => void listeners.delete(type),
    };
    return { view: view as unknown as Window, raw: view, calls, listeners };
  }

  it('writes only the hash with pushState and replaceState', () => {
    const { view, calls } = fakeView();
    const host = browserNavHost(view);
    host.push('#tab=files');
    host.replace('#tab=licenses');
    host.replace('');
    assert.deepEqual(calls, ['push #tab=files', 'replace #tab=licenses', 'replace #']);
  });

  it('falls back to the hash of the location when pushState is missing', () => {
    const { view, raw, calls } = fakeView({ pushState: false });
    const host = browserNavHost(view);
    host.push('#tab=files');
    assert.equal(raw.location.hash, '#tab=files');
    host.replace('#tab=licenses');
    assert.deepEqual(calls, ['replace #tab=licenses']);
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
    host.push('#tab=files');
    host.replace('#tab=licenses');
    assert.equal(raw.location.hash, '#tab=files');
    assert.deepEqual(calls, ['location.replace #tab=licenses']);
  });

  it('reports the hash at the time of a popstate or hashchange, and stops on release', () => {
    const { view, raw, listeners } = fakeView();
    const seen: string[] = [];
    const stop = browserNavHost(view).listen((hash) => void seen.push(hash));
    raw.location.hash = '#tab=files';
    listeners.get('popstate')?.();
    raw.location.hash = '#tab=other';
    listeners.get('hashchange')?.();
    assert.deepEqual(seen, ['#tab=files', '#tab=other']);
    stop();
    assert.equal(listeners.size, 0);
  });

  it('is the default only for a window that has a history', () => {
    const given = fakeBrowserHistory().host;
    assert.equal(navHostOf(given, null), given);
    assert.equal(navHostOf(null, fakeView().view), null);
    assert.equal(navHostOf(undefined, null), null);
    assert.equal(navHostOf(undefined, {} as Window), null);
    assert.notEqual(navHostOf(undefined, fakeView().view), null);
  });
});

function fakeBrowserHistory(initial = '') {
  const entries = [initial];
  let at = 0;
  let listener: ((hash: string) => void) | null = null;
  const host: NavHost = {
    hash: () => entries[at] ?? '',
    push(hash) {
      entries.splice(at + 1);
      entries.push(hash);
      at += 1;
    },
    replace(hash) {
      entries[at] = hash;
    },
    listen(onChange) {
      listener = onChange;
      return () => {
        listener = null;
      };
    },
  };
  return {
    host,
    entries,
    at: () => at,
    go(to: number): void {
      at = to;
      listener?.(entries[at] ?? '');
    },
    listening: () => listener !== null,
  };
}

describe('the entries of the history', () => {
  function open(initial = '') {
    const past = fakeBrowserHistory(initial);
    let screen = START_NAV;
    const applied: string[] = [];
    const sync = navSync(past.host, () => screen, (hash) => {
      applied.push(hash);
      screen = decodeNav(hash, isColumn);
      sync.drawn();
    });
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

  it('turns the entry of a hash that is not the canonical form into the canonical form', () => {
    const page = open();
    page.sync.start();
    page.sync.navigate(() => page.show({ tab: 'files' }));
    page.past.entries[0] = '#el=urn%3Aa&tab=nope';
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
