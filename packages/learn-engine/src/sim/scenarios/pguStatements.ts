import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── pg_stat_statements: which column you rank by decides which statement you fix ──
//
// PostgreSQL 18 docs, F.32 pg_stat_statements: the module must be in shared_preload_libraries and needs query
// identifiers (compute_query_id, default auto, lets the module turn them on). The view has one row per database,
// user, queryid and toplevel flag. Statements that differ only in literal constants share a queryid and are shown
// with $1, $2...; since PostgreSQL 18 a list of constants of any length is squashed to `IN ($1 /*, ... */)`.
// calls, total_exec_time and mean_exec_time (milliseconds) count from the last pg_stat_statements_reset() (or the
// entry's stats_since). pg_stat_statements.track: top (the default) counts only statements issued by clients, all
// also counts nested statements such as those run inside functions (toplevel = false), none counts nothing.
// REL_18_STABLE contrib/pg_stat_statements/pg_stat_statements.c: pgss_enabled(level) is true for level 0 under top
// and for every level under all; the executor hooks raise nesting_level around ExecutorRun, so statements a
// function runs are stored with key.toplevel = false; each execution adds 1 to calls and its elapsed time to
// total_time, and mean_time is the running mean. The outer call's time includes the time of what it ran, so under
// track = all the nested time appears twice in the column total. Heroku's pg:outliers (heroku/cli,
// src/commands/pg/outliers.ts) orders by total_exec_time and shows each row's share of the column total.
//
// The story, all of it this example's: a shop's database, one hour after pg_stat_statements_reset(). The web app
// serves 20,000 order pages an hour and runs one `SELECT * FROM order_items WHERE order_id = $1` per order shown
// (an N+1 pattern, `n` queries per page, 0.35 ms each); it also runs `SELECT * FROM products WHERE id = $1`
// 1,200,000 times at 0.02 ms, and 6,000 checkouts call the PL/pgSQL function apply_discounts($1), 15.5 ms each,
// which runs an UPDATE of cart_items with no index on cart_id (14 ms) and a SELECT on discounts (0.5 ms); 1 ms is the
// function's own work. A report job runs the monthly sales query 12 times at 4,000 ms. Every call of a statement
// takes its mean time exactly. Planning time (track_planning is off by default), the engineer's own queries against
// the view, utility statements and other users and databases are left out.

export type PgstatRank = 'total' | 'mean' | 'calls'
export type PgstatTrack = 'top' | 'all'
export interface PgstatSetup { rank: PgstatRank; n: number; track: PgstatTrack }

export interface PgstatRow {
  id: string
  name: string
  query: string
  toplevel: boolean
  calls: number
  /** mean_exec_time, ms */
  mean: number
  /** total_exec_time, ms */
  total: number
}

export const PGSTAT_PAGES = 20_000
export const PGSTAT_ITEM_MS = 0.35
const RANK_COLUMN: Record<PgstatRank, string> = { total: 'total_exec_time', mean: 'mean_exec_time', calls: 'calls' }

export function pgstatParams(params: Params): PgstatSetup {
  return {
    rank: p(params, 'rank', 'total') as PgstatRank,
    n: Number(p(params, 'n', 25)),
    track: p(params, 'track', 'top') as PgstatTrack,
  }
}

const row = (id: string, name: string, query: string, toplevel: boolean, calls: number, mean: number): PgstatRow =>
  ({ id, name, query, toplevel, calls, mean, total: Math.round(calls * mean * 1000) / 1000 })

/** Every row the view would hold at this setup, in no particular order. */
export function pgstatRows(s: PgstatSetup): PgstatRow[] {
  const rows = [
    row('products', 'products lookup', 'SELECT * FROM products WHERE id = $1', true, 1_200_000, 0.02),
    row('items', 'order_items lookup', 'SELECT * FROM order_items WHERE order_id = $1', true, PGSTAT_PAGES * s.n, PGSTAT_ITEM_MS),
    row('report', 'monthly sales report', "SELECT date_trunc($1, created_at), sum(total) FROM orders ...", true, 12, 4000),
    row('discounts', 'apply_discounts()', 'SELECT apply_discounts($1)', true, 6000, 15.5),
  ]
  if (s.track === 'all') {
    rows.push(
      row('update', 'UPDATE cart_items', 'UPDATE cart_items SET price = price * (1 - pct) WHERE cart_id = p_cart', false, 6000, 14),
      row('lookup', 'discounts lookup', 'SELECT pct FROM discounts WHERE code = p_code', false, 6000, 0.5),
    )
  }
  return rows
}

const by = (rank: PgstatRank) => (a: PgstatRow, b: PgstatRow) => (rank === 'calls' ? b.calls - a.calls : rank === 'mean' ? b.mean - a.mean : b.total - a.total)
const r1 = (x: number) => Math.round(x * 10) / 10

export function pgstatOutcome(s: PgstatSetup) {
  const rows = pgstatRows(s).sort(by(s.rank))
  const top = rows[0]
  const sumMs = rows.reduce((t, r) => t + r.total, 0)
  // what the server really spent: top-level statements only (nested time is inside its caller's)
  const realMs = rows.filter((r) => r.toplevel).reduce((t, r) => t + r.total, 0)
  const nested = rows.filter((r) => !r.toplevel).sort(by('total'))
  const items = rows.find((r) => r.id === 'items')!
  return {
    rows,
    top,
    column: RANK_COLUMN[s.rank],
    count: rows.length,
    sumS: r1(sumMs / 1000),
    realS: r1(realMs / 1000),
    /** the top row's share of the column total, as pg:outliers computes prop_exec_time */
    share: r1((100 * top.total) / sumMs),
    topS: r1(top.total / 1000),
    nested: nested[0] ?? null,
    nestedS: nested.length ? r1(nested.reduce((t, r) => t + r.total, 0) / 1000) : 0,
    itemCalls: items.calls,
    itemS: r1(items.total / 1000),
  }
}

type Step = (ctx: SimContext) => void

const fmt = (n: number) => n.toLocaleString('en-US')

function pgstatSteps(s: PgstatSetup): Step[] {
  const o = pgstatOutcome(s)
  return [
    (ctx) => {
      ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: `order_id = 41 ... x${s.n}`, back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: 'products id = 7', delay: 0.4, back: true, backColor: COLORS.hit })
      ctx.log('app', `GET /orders: ${s.n} x SELECT * FROM order_items WHERE order_id = 41, 42, ... (${PGSTAT_ITEM_MS} ms each)`, s.n > 1 ? 'warn' : 'info')
      ctx.log('pg', `${s.n} statements, different constants, one queryid: SELECT * FROM order_items WHERE order_id = $1`, 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: 'SELECT apply_discounts(9)', back: true, backColor: COLORS.miss, backTag: '15.5 ms' })
      ctx.emit({ hops: ['pg', 'pgss'], color: COLORS.sync, tag: s.track === 'all' ? '3 rows updated' : '1 row updated', delay: 0.5 })
      ctx.log('pg', 'apply_discounts($1): UPDATE cart_items ... 14 ms, SELECT pct FROM discounts ... 0.5 ms', 'info')
      ctx.log('pgss', s.track === 'all'
        ? 'track = all: SELECT apply_discounts($1) toplevel t, and its UPDATE and SELECT toplevel f'
        : 'track = top: only SELECT apply_discounts($1); what it ran inside is not counted on its own', s.track === 'all' ? 'ok' : 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['report', 'pg'], color: COLORS.request, tag: 'monthly sales report', back: true, backColor: COLORS.miss, backTag: '4000 ms' })
      ctx.log('report', 'SELECT date_trunc(\'month\', created_at), sum(total) FROM orders ...  4000 ms, 12 runs an hour', 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['pg', 'pgss'], color: COLORS.sync, tag: 'calls + 1, total_exec_time + t' })
      ctx.log('pgss', `${o.count} rows since pg_stat_statements_reset(); sum of total_exec_time ${o.sumS} s, of which ${r1(o.sumS - o.realS)} s counted twice`, 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['engineer', 'pgss'], color: COLORS.request, tag: `ORDER BY ${o.column} DESC`, back: true, backColor: COLORS.hit, backTag: o.top.name })
      ctx.log('engineer', `ORDER BY ${o.column} DESC LIMIT 1: ${o.top.query}`, 'info')
      ctx.log('engineer', `calls ${fmt(o.top.calls)}, mean ${o.top.mean} ms, total ${o.topS} s, ${o.share}% of the column total`, o.top.id === 'items' ? 'warn' : 'info')
      if (o.nested) ctx.log('engineer', `nested: ${o.nested.query}, ${fmt(o.nested.calls)} calls, ${o.nested.mean} ms`, 'warn')
    },
    () => {},
  ]
}

/** One step per cycle: a page view, a checkout, the report, the counters, the engineer's ranking; then a pause. */
export function pgstatCycle(round: number, ctx: SimContext) {
  const steps = pgstatSteps(pgstatParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function pgstatStats(ctx: SimContext): Stat[] {
  const s = pgstatParams(ctx.params)
  const o = pgstatOutcome(s)
  return [
    { node: 'app', label: 'Item queries per page', value: String(s.n), num: s.n, tone: s.n > 1 ? 'bad' : 'good' },
    { node: 'app', label: 'order_items calls / hour', value: String(o.itemCalls), num: o.itemCalls },
    { node: 'report', label: 'Report runs / hour', value: '12', num: 12 },
    { node: 'pg', label: 'Time executing / hour', value: `${o.realS} s`, num: o.realS },
    { node: 'pgss', label: 'Rows in the view', value: String(o.count), num: o.count },
    { node: 'pgss', label: 'Sum of total_exec_time', value: `${o.sumS} s`, num: o.sumS, tone: o.sumS > o.realS ? 'bad' : 'neutral' },
    { node: 'pgss', label: 'Slowest nested statement', value: o.nested ? `${o.nested.name}, ${r1(o.nested.total / 1000)} s` : 'not tracked', tone: o.nested ? 'bad' : 'neutral' },
    { node: 'engineer', label: 'Top statement', value: o.top.name, tone: o.top.id === 'items' || o.top.id === 'discounts' ? 'bad' : 'neutral' },
    { node: 'engineer', label: 'Top statement share', value: `${o.share}%`, num: o.share },
    { node: 'engineer', label: 'Top statement total', value: `${o.topS} s`, num: o.topS },
    { node: 'engineer', label: 'Top statement mean', value: `${o.top.mean} ms`, num: o.top.mean },
    { node: 'engineer', label: 'Top statement calls', value: String(o.top.calls), num: o.top.calls },
  ]
}

export function pgstatConfig(ctx: SimContext): ConfigFile[] {
  const s = pgstatParams(ctx.params)
  const o = pgstatOutcome(s)
  const line = (r: PgstatRow) =>
    `${(r.toplevel ? 't' : 'f').padEnd(4)}${String(r.calls).padStart(8)} ${String(r1(r.total / 1000)).padStart(6)} ${String(r.mean).padStart(6)}  ${r.name}`
  return [
    {
      node: 'pgss',
      path: 'postgresql.conf',
      text: [
        "shared_preload_libraries = 'pg_stat_statements'",
        'compute_query_id = auto          # the default',
        `pg_stat_statements.track = ${s.track}${s.track === 'top' ? '   # the default' : ''}`,
        'pg_stat_statements.track_planning = off',
      ].join('\n'),
    },
    {
      node: 'engineer',
      path: `pg_stat_statements ORDER BY ${o.column} DESC`,
      text: ['top    calls  total_s mean_ms  statement', ...o.rows.map(line), `(${o.count} rows; sum of total_exec_time ${o.sumS} s)`].join('\n'),
    },
  ]
}
