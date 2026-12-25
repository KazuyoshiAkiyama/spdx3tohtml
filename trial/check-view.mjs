// Compares the rows of the tabs Packages and Files with today's code: cells, order, search, filters and their values.
import { columnFacets, filterRows, viewRows } from '../src/model/table-view.ts';
import { offersValues, tabRows, TAB_CELL_KINDS } from '../src/model/tables.ts';
import { TAB_IDS } from '../src/model/tabs.ts';
import { NEEDLES } from './documents.mjs';
import { COLUMNS, givenCells, rowsOf } from './rows.ts';

const PAGE = 1000;
const sorted = (cells) => JSON.stringify(Object.entries(cells).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, cell]) => [id, Object.entries(cell).sort(([a], [b]) => (a < b ? -1 : 1))]));

// Each question has a second.
export async function compareViews(name, document, side, same, isLarge) {
  const timed = (what, ask) => { const start = performance.now(), answer = ask(), took = performance.now() - start; if (took > 1000) same(`${what}: ms, at most 1000`, 1000, took); return answer; };
  const { cells, given } = await givenCells(side);
  side.give(cells);
  for (const tab of ['packages', 'files']) {
    const all = tabRows(document, tab, null), number = TAB_IDS.indexOf(tab), columns = Object.keys(TAB_CELL_KINDS[tab]);
    let shown = 0;
    side.view({ tab: number });
    for (let from = 0; from < all.length; from += PAGE) {
      const count = Math.min(PAGE, all.length - from), rows = rowsOf(tab, side.rows(from, count), count, given);
      rows.forEach((row, i) => { const old = all[from + i]; if (row.key === old.key && row.index === old.index && sorted(old.cells()) === sorted(row.cells())) shown++; else same(`${name}: ${tab}, row ${from + i}`, sorted(old.cells()), sorted(row.cells())); });
    }
    same(`${name}: ${tab}, rows with equal cells`, all.length, shown);

    const compare = (what, { sort = null, query = '', within = '', filters = {} }) => {
      const old = viewRows(document, all, { query, type: '', sort: sort && { column: sort[0], direction: sort[1] }, within, filters });
      const label = `${name}: ${tab}, ${what}`;
      const counts = timed(label, () => side.view({
        tab: number, sort: sort && { column: COLUMNS.indexOf(sort[0]), descending: sort[1] === 'desc' }, query: query.trim().toLowerCase(), within: within.trim().toLowerCase(),
        filters: Object.entries(filters).map(([id, { contains, values }]) => ({ column: COLUMNS.indexOf(id), contains: contains.trim().toLowerCase(), values })),
      }));
      same(`${label}: number of rows`, [old.searched.length, old.rows.length], [counts.searched, counts.shown]);
      same(label, Uint32Array.from(old.rows, ({ index }) => index), side.shown());
      return old;
    };
    const facets = (what, old, filters, id) => {
      const values = columnFacets(filterRows(old.searched, filters, id), id);
      const label = `${name}: ${tab}, values of ${id} ${what}`;
      same(label, values, timed(label, () => side.facets(COLUMNS.indexOf(id))));
      return values;
    };

    for (const id of columns) for (const direction of ['asc', 'desc']) compare(`${id} ${direction}`, { sort: [id, direction] });
    const needles = NEEDLES.filter((_, i) => !isLarge || i % 6 === 1);
    for (const needle of needles) {
      compare(`search ${needle}`, { query: needle });
      compare(`search of the table ${needle}`, { within: needle, sort: ['name', 'desc'] });
    }
    for (const id of columns) {
      const kind = TAB_CELL_KINDS[tab][id];
      const plain = compare('all', {});
      const values = offersValues({ id, kind }) ? facets('of all rows', plain, {}, id).map(({ value }) => value) : [];
      const tried = [{ contains: 'a', values: null }, { contains: ' 1 ', values: null }];
      if (values.length > 0) tried.push({ contains: '', values: values.slice(0, 1) }, { contains: '', values: values.slice(-1) }, { contains: 'e', values: values.filter((_, i) => i % 2 === 0) }, { contains: '', values: [] }, { contains: '', values: [''] });
      for (const filter of tried) {
        const filters = { [id]: filter };
        compare(`filter of ${id} ${JSON.stringify(filter).slice(0, 80)}`, { filters });
        const both = { ...filters, name: { contains: 'b', values: null } };
        const old = compare(`filters of ${id} and name with a search`, { filters: both, query: 'e', sort: ['id', 'desc'] });
        if (values.length > 0) facets('behind a search and filters', old, both, id);
        facets('beside a filter', old, both, tab === 'files' ? 'kind' : 'purpose');
      }
    }
  }
}
