import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Heap tuples, fillfactor and HOT updates ──
//
// PostgreSQL 19 docs 66.6 Database Page Layout: a page is usually 8 kB; PageHeaderData is 24 bytes; each item has a
// 4-byte item identifier (line pointer); a heap tuple has a fixed header of 23 bytes on most machines (t_xmin,
// t_xmax, t_cid/t_xvac, t_ctid, t_infomask2, t_infomask, t_hoff), then an optional null bitmap, and user data starts
// at t_hoff, a multiple of MAXALIGN. 66.7 Heap-Only Tuples: an UPDATE can be HOT when it modifies no column
// referenced by the table's (non-summarizing) indexes and the new version fits on the page holding the old one; then
// no new index entries are needed. CREATE TABLE: fillfactor is 10 to 100, default 100; INSERT packs pages only to
// that percentage and the rest is reserved for updates of rows on the page. 27.2 pg_stat_all_tables: n_tup_hot_upd
// and n_tup_newpage_upd (successor version on a new heap page, always non-HOT; added in PostgreSQL 16).
// REL_19_STABLE source: hio.c RelationGetBufferForTuple puts an inserted row on a page only if
// PageGetHeapFreeSpace >= MAXALIGN(len) + BLCKSZ * (100 - fillfactor) / 100 (rel.h RelationGetTargetPageFreeSpace);
// heapam.c heap_update keeps the new version on the old page if MAXALIGN(newtup->t_len) <= PageGetHeapFreeSpace,
// with no fillfactor reserve, and then uses HOT if !bms_overlap(modified_attrs, hot_attrs); otherwise every index
// gets a new entry (README.HOT: "the new tuple is inserted into all indexes of the table"). bufpage.c
// PageGetHeapFreeSpace = pd_upper - pd_lower - sizeof(ItemIdData).
//
// The story, all this example's: a trips table whose every row version takes 120 bytes (24-byte header with its
// padding, no NULLs, 96 bytes of fixed-width columns, status among them as a fixed-width code, so the new version is
// the same size). Rows are loaded in order into fresh pages at the chosen fillfactor. Later one UPDATE statement
// changes every row of heap page 0 once: either status, which no index references, or driver_id, which is indexed.
// The table has `indexes` B-tree indexes, at least 2: trips_pkey, one on driver_id, then rider_id and other
// columns, never status.
// Simplifications: inside one statement the old versions are still being deleted by the running transaction, so
// no pruning frees space during it (pruning between separate transactions is described, not modelled); a version
// that does not fit goes to a fresh page filled to the same fillfactor; MAXALIGN is 8; TOAST, the free space map,
// the visibility map, BRIN (summarizing) indexes and B-tree bottom-up deletion are left out.

export type PgtupleCol = 'status' | 'driver'
export interface PgtupleSetup { ff: number; col: PgtupleCol; indexes: number }

export const PGTUPLE_PAGE = 8192
export const PGTUPLE_PAGE_HEADER = 24
export const PGTUPLE_LINE_POINTER = 4
/** This example's row version: 24-byte header after MAXALIGN padding plus 96 bytes of data. */
export const PGTUPLE_ROW = 120
export const PGTUPLE_HEADER = 23
export const PGTUPLE_ROWS = 1_000_000

export function pgtupleParams(params: Params): PgtupleSetup {
  return {
    ff: Number(p(params, 'ff', 100)),
    col: p(params, 'col', 'status') as PgtupleCol,
    indexes: Math.max(2, Number(p(params, 'indexes', 3))),
  }
}

/** PageGetHeapFreeSpace on a page holding k row versions and k line pointers. */
export const pgtupleFree = (k: number) =>
  PGTUPLE_PAGE - PGTUPLE_PAGE_HEADER - k * (PGTUPLE_ROW + PGTUPLE_LINE_POINTER) - PGTUPLE_LINE_POINTER

export function pgtupleOutcome(s: PgtupleSetup) {
  const slot = PGTUPLE_ROW + PGTUPLE_LINE_POINTER
  // RelationGetTargetPageFreeSpace: BLCKSZ * (100 - fillfactor) / 100, integer arithmetic
  const reserve = Math.floor((PGTUPLE_PAGE * (100 - s.ff)) / 100)
  // an INSERT fits while free space >= row + reserve
  const rows = Math.floor((pgtupleFree(0) - PGTUPLE_ROW - reserve) / slot) + 1
  const freeAfterLoad = pgtupleFree(rows)
  // an UPDATE's new version fits on the same page while free space >= row (no reserve)
  const fit = freeAfterLoad >= PGTUPLE_ROW ? Math.floor((freeAfterLoad - PGTUPLE_ROW) / slot) + 1 : 0
  const samePage = Math.min(rows, fit)
  const indexed = s.col === 'driver'
  const hot = indexed ? 0 : samePage
  const moved = rows - samePage
  const coldSamePage = indexed ? samePage : 0
  const nonHot = rows - hot
  const indexEntries = nonHot * s.indexes
  const freeAfterUpdate = pgtupleFree(rows + samePage)
  const newPages = moved ? Math.ceil(moved / rows) : 0
  const pages = Math.ceil(PGTUPLE_ROWS / rows)
  const tableMb = Math.round((pages * PGTUPLE_PAGE * 10) / 1_048_576) / 10
  return {
    reserve, rows, freeAfterLoad, fit, samePage, hot, moved, coldSamePage, nonHot, indexEntries, freeAfterUpdate,
    newPages, pages, tableMb,
    hotShare: Math.round((100 * hot) / rows),
    perUpdate: Math.round((indexEntries / rows) * 10) / 10,
    lower: PGTUPLE_PAGE_HEADER + rows * PGTUPLE_LINE_POINTER,
    upper: PGTUPLE_PAGE - rows * PGTUPLE_ROW,
  }
}

const COL_SQL: Record<PgtupleCol, string> = {
  status: "UPDATE trips SET status = 'settled' WHERE ...",
  driver: 'UPDATE trips SET driver_id = $1 WHERE ...',
}

type Step = (ctx: SimContext) => void

function pgtupleSteps(s: PgtupleSetup): Step[] {
  const o = pgtupleOutcome(s)
  const first = o.rows + 1
  return [
    (ctx) => {
      ctx.emit({ hops: ['job', 'page'], color: COLORS.request, tag: `INSERT ${o.rows} rows` })
      ctx.log('page', `fillfactor ${s.ff}: inserts keep ${o.reserve} bytes free; ${o.rows} rows of ${PGTUPLE_ROW} bytes + 4-byte line pointer`, 'info')
      ctx.log('page', `page_header: lower ${o.lower}, upper ${o.upper}; free for one more item: ${o.freeAfterLoad} bytes`, 'info')
    },
    (ctx) => {
      ctx.log('job', `${COL_SQL[s.col]}  -- every row of page 0, once`, 'info')
      if (o.hot) {
        for (let i = 0; i < Math.min(o.hot, 3); i++) ctx.emit({ hops: ['job', 'page'], color: COLORS.hit, tag: i ? undefined : 'UPDATE, heap-only', delay: i * 0.3 })
        ctx.log('page', `(0,1) HEAP_HOT_UPDATED, t_ctid -> (0,${first}) HEAP_ONLY_TUPLE: no index entry`, 'ok')
        ctx.log('page', `${o.hot} HOT updates on page 0`, 'ok')
      } else if (o.coldSamePage) {
        for (let i = 0; i < Math.min(o.coldSamePage, 3); i++) ctx.emit({ hops: ['job', 'page'], color: COLORS.request, tag: i ? undefined : 'UPDATE driver_id', delay: i * 0.3 })
        ctx.log('page', `(0,1) t_ctid -> (0,${first}): same page, but driver_id is indexed, so not HOT`, 'warn')
      } else {
        ctx.emit({ hops: ['job', 'page'], color: COLORS.miss, tag: 'UPDATE: no room' })
        ctx.log('page', `free space ${o.freeAfterLoad} bytes < ${PGTUPLE_ROW}: the new version cannot stay on page 0`, 'warn')
      }
    },
    (ctx) => {
      if (o.moved) {
        ctx.emit({ hops: ['page', 'other'], color: COLORS.miss, tag: `${o.moved} versions moved` })
        ctx.log('page', `page 0 full after ${o.samePage} updates; ${o.moved} new versions go to ${o.newPages} other page${o.newPages > 1 ? 's' : ''}`, 'warn')
        ctx.log('other', `(0,${o.samePage + 1}) t_ctid -> (N,1): n_tup_newpage_upd + ${o.moved}`, 'warn')
      } else {
        ctx.log('page', `all ${o.rows} new versions fit on page 0; ${o.freeAfterUpdate} bytes left`, 'ok')
        ctx.log('other', 'nothing moved here', 'info')
      }
    },
    (ctx) => {
      if (o.indexEntries) {
        if (o.coldSamePage) ctx.emit({ hops: ['page', 'idx'], color: COLORS.request, tag: `${o.coldSamePage * s.indexes} entries` })
        if (o.moved) ctx.emit({ hops: ['other', 'idx'], color: COLORS.request, tag: `${o.moved * s.indexes} entries`, delay: 0.3 })
        ctx.log('idx', `${o.nonHot} non-HOT updates x ${s.indexes} indexes = ${o.indexEntries} new index entries`, 'warn')
      } else {
        ctx.emit({ hops: ['page', 'idx'], color: COLORS.hit, tag: '0 entries' })
        ctx.log('idx', `0 new entries: index scans reach each new version through its root line pointer`, 'ok')
      }
    },
    (ctx) => {
      ctx.log('job', `pg_stat_user_tables: n_tup_upd ${o.rows}, n_tup_hot_upd ${o.hot}, n_tup_newpage_upd ${o.moved}`, o.hot === o.rows ? 'ok' : 'info')
    },
    () => {},
  ]
}

/** One step per cycle: load page 0, the UPDATE, moved versions, index entries, statistics; then a pause. */
export function pgtupleCycle(round: number, ctx: SimContext) {
  const steps = pgtupleSteps(pgtupleParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function pgtupleStats(ctx: SimContext): Stat[] {
  const s = pgtupleParams(ctx.params)
  const o = pgtupleOutcome(s)
  return [
    { node: 'job', label: 'Rows updated', value: String(o.rows), num: o.rows },
    { node: 'job', label: 'HOT share', value: `${o.hotShare}%`, num: o.hotShare, tone: o.hotShare === 100 ? 'good' : o.hotShare ? 'neutral' : 'bad' },
    { node: 'page', label: 'Rows per page', value: String(o.rows), num: o.rows },
    { node: 'page', label: 'Free after the load', value: `${o.freeAfterLoad} bytes`, num: o.freeAfterLoad },
    { node: 'page', label: 'HOT updates', value: String(o.hot), num: o.hot, tone: o.hot ? 'good' : 'bad' },
    { node: 'page', label: 'Table size, 1M trips', value: `${o.tableMb} MB`, num: o.tableMb },
    { node: 'other', label: 'Moved to another page', value: String(o.moved), num: o.moved, tone: o.moved ? 'bad' : 'good' },
    { node: 'other', label: 'Non-HOT, same page', value: String(o.coldSamePage), num: o.coldSamePage },
    { node: 'idx', label: 'Index entries added', value: String(o.indexEntries), num: o.indexEntries, tone: o.indexEntries ? 'bad' : 'good' },
    { node: 'idx', label: 'Index writes per update', value: String(o.perUpdate), num: o.perUpdate },
    { node: 'idx', label: 'Indexes on trips', value: String(s.indexes), num: s.indexes },
  ]
}

export function pgtupleConfig(ctx: SimContext): ConfigFile[] {
  const s = pgtupleParams(ctx.params)
  const o = pgtupleOutcome(s)
  const lp = (n: number, ctid: string, flags: string) => `${String(n).padEnd(4)}${ctid.padEnd(8)}${flags}`
  const items = ['lp  t_ctid  flags']
  if (o.samePage) {
    items.push(lp(1, `(0,${o.rows + 1})`, o.hot ? 'HEAP_HOT_UPDATED' : ''))
    items.push('...')
    items.push(lp(o.rows + 1, `(0,${o.rows + 1})`, o.hot ? 'HEAP_ONLY_TUPLE' : ''))
  }
  if (o.moved) items.push(lp(o.samePage + 1, '(N,1)', '-- moved: a new page'))
  const extra = Array.from({ length: Math.max(0, s.indexes - 3) }, (_, i) => `CREATE INDEX ON trips (col_${i + 1});`)
  return [
    {
      node: 'page',
      path: 'trips (this example)',
      text: [
        `CREATE TABLE trips (... 12 fixed-width columns ...)`,
        `  WITH (fillfactor = ${s.ff});`,
        '-- trips_pkey on id, plus:',
        'CREATE INDEX ON trips (driver_id);',
        ...(s.indexes >= 3 ? ['CREATE INDEX ON trips (rider_id);'] : []),
        ...extra.slice(0, 3),
        ...(extra.length > 3 ? [`-- and ${extra.length - 3} more, none on status`] : []),
      ].join('\n'),
    },
    {
      node: 'page',
      path: "heap_page_items(get_raw_page('trips', 0))",
      text: items.join('\n'),
    },
    {
      node: 'job',
      path: 'pg_stat_user_tables (after the UPDATE)',
      text: [
        'n_tup_upd  n_tup_hot_upd  n_tup_newpage_upd',
        `${String(o.rows).padEnd(11)}${String(o.hot).padEnd(15)}${o.moved}`,
      ].join('\n'),
    },
  ]
}
