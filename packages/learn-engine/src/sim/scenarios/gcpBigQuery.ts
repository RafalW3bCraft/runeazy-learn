import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── What a BigQuery query scans is what it costs ──
//
// BigQuery documentation and pricing page (read 2026-12-05): BigQuery stores table data in columnar format, each
// column separately. With on-demand pricing a query is charged for the bytes it processes: the total data in the
// columns it references, in logical (uncompressed) bytes, whose size follows the data type (INT64 and TIMESTAMP
// 8 bytes, NUMERIC 16, STRING 2 bytes plus the UTF-8 text). The charge applies "even if you set an explicit LIMIT":
// on a table that is not clustered LIMIT does not change the bytes read. A partitioned table is divided into
// partitions; a filter on the partitioning column that BigQuery can resolve without reading table data prunes the
// partitions outside it, and pruned partitions are not counted. Arithmetic on the partitioning column
// (ts + INTERVAL 1 DAY > CURRENT_TIMESTAMP()) or an unsupported function prevents pruning and scans the whole
// table. A dry run reports the bytes before the query runs, uses no slots and is not charged. The on-demand price
// shown for Iowa (us-central1) is $6.25 per TiB, the first 1 TiB a month is free, and prices differ by region.
//
// This example's table: shop.events, partitioned by day on event_ts, 90 daily partitions, 2^27 (about 134 million)
// rows a day, 8 columns that add up to 256 logical bytes a row, so 32 GiB a day and 2,880 GiB in all. The average
// widths of the STRING and JSON columns are this example's. Simplifications: the table is not clustered; every
// day holds the same amount; the three query shapes always reference event_ts, so the filter adds no column; the
// cost is the list price for one run with no free tier, discount or 10 MB minimum applied; a dry run is taken to
// report exactly what the query then processes (true here because the table is not clustered).

export interface GbqSetup { cols: string; filter: string; limit: boolean }

export const GBQ_DAYS = 90
export const GBQ_ROWS_PER_DAY = 2 ** 27
/** USD per TiB, on-demand, Iowa (us-central1), BigQuery pricing page on 2026-12-05. */
export const GBQ_PRICE_PER_TIB = 6.25
export const GBQ_FREE_TIB = 1

/** The example table: column, type, logical bytes a row, GiB a day at 2^27 rows a day. */
export const GBQ_COLUMNS = [
  { name: 'event_ts', type: 'TIMESTAMP', bytes: 8, gib: 1 },
  { name: 'user_id', type: 'INT64', bytes: 8, gib: 1 },
  { name: 'session_id', type: 'INT64', bytes: 8, gib: 1 },
  { name: 'event_name', type: 'STRING', bytes: 16, gib: 2 },
  { name: 'price', type: 'NUMERIC', bytes: 16, gib: 2 },
  { name: 'page_url', type: 'STRING', bytes: 48, gib: 6 },
  { name: 'user_agent', type: 'STRING', bytes: 56, gib: 7 },
  { name: 'payload', type: 'JSON', bytes: 96, gib: 12 },
] as const

const SELECTS: Record<string, { sql: string; names: readonly string[] }> = {
  all: { sql: '*', names: GBQ_COLUMNS.map((c) => c.name) },
  nopayload: { sql: '* EXCEPT (payload)', names: GBQ_COLUMNS.map((c) => c.name).filter((n) => n !== 'payload') },
  three: { sql: 'event_ts, user_id, event_name', names: ['event_ts', 'user_id', 'event_name'] },
}

const FILTERS: Record<string, { where: string; days: number; prunes: boolean }> = {
  none: { where: '', days: GBQ_DAYS, prunes: false },
  arith: { where: 'WHERE event_ts + INTERVAL 7 DAY > CURRENT_TIMESTAMP()', days: GBQ_DAYS, prunes: false },
  week: { where: "WHERE event_ts >= '2026-11-29' AND event_ts < '2026-12-06'", days: 7, prunes: true },
  day: { where: "WHERE event_ts >= '2026-12-05' AND event_ts < '2026-12-06'", days: 1, prunes: true },
}

export function gbqParams(params: Params): GbqSetup {
  return { cols: String(p(params, 'cols', 'all')), filter: String(p(params, 'filter', 'none')), limit: Boolean(p(params, 'limit', true)) }
}

export function gbqOutcome(s: GbqSetup) {
  const select = SELECTS[s.cols] ?? SELECTS.all
  const filter = FILTERS[s.filter] ?? FILTERS.none
  const gibPerDay = GBQ_COLUMNS.filter((c) => select.names.includes(c.name)).reduce((sum, c) => sum + c.gib, 0)
  const gib = gibPerDay * filter.days
  const tib = gib / 1024
  return {
    columns: select.names.length,
    totalColumns: GBQ_COLUMNS.length,
    gibPerDay,
    partitions: filter.days,
    pruned: GBQ_DAYS - filter.days,
    /** A filter is present but BigQuery cannot use it to skip partitions. */
    wasted: s.filter === 'arith',
    gib,
    tib: Math.round(tib * 10000) / 10000,
    bytes: gib * 2 ** 30,
    cost: Math.round(tib * GBQ_PRICE_PER_TIB * 100) / 100,
    freeRuns: Math.floor((GBQ_FREE_TIB * 1024) / gib),
    rows: s.limit ? '100' : 'all matching',
    sql: `SELECT ${select.sql}\nFROM shop.events${filter.where ? `\n${filter.where}` : ''}${s.limit ? '\nLIMIT 100' : ''}`,
  }
}

const usd = (n: number) => `$${n.toFixed(2)}`

/** Each cycle: a dry run, the query itself, the bytes billed, then a pause. */
export function gbqCycle(round: number, ctx: SimContext) {
  const s = gbqParams(ctx.params)
  const o = gbqOutcome(s)
  const turn = round % 4
  if (turn === 3) return 1.4
  const full = o.partitions === GBQ_DAYS
  if (turn === 0) {
    ctx.emit({ hops: ['analyst', 'bigquery'], color: COLORS.sync, tag: 'dry run', back: true, backColor: COLORS.sync, backTag: `${o.gib} GiB` })
    ctx.log('bigquery', `dry run: this query will process ${o.bytes} bytes (${o.gib} GiB) when run; no slots used, no charge`, 'info')
  } else if (turn === 1) {
    ctx.emit({ hops: ['analyst', 'bigquery'], color: COLORS.request, tag: s.limit ? 'query, LIMIT 100' : 'query' })
    ctx.emit({ hops: ['bigquery', 'events'], color: full ? COLORS.miss : COLORS.request, tag: `${o.columns} columns x ${o.partitions} days`, back: true, backColor: full ? COLORS.miss : COLORS.hit, backTag: `${o.gib} GiB`, delay: 0.4 })
    ctx.emit({ hops: ['bigquery', 'analyst'], color: COLORS.hit, tag: s.limit ? '100 rows' : 'rows', reply: true, delay: 1.3 })
    ctx.log('events', `${o.columns} of ${o.totalColumns} columns (${o.gibPerDay} GiB a day) in ${o.partitions} of ${GBQ_DAYS} partitions${o.wasted ? ': arithmetic on event_ts, no partition pruned' : o.pruned ? `: ${o.pruned} partitions pruned` : ''}`, o.wasted ? 'warn' : o.pruned ? 'ok' : 'info')
  } else {
    ctx.emit({ hops: ['bigquery', 'billing'], color: COLORS.sync, tag: `${o.gib} GiB, ${usd(o.cost)}` })
    ctx.log('billing', `on-demand analysis: ${o.tib} TiB x $${GBQ_PRICE_PER_TIB} = ${usd(o.cost)} for this run${s.limit ? '; LIMIT 100 changed the rows returned, not the bytes' : ''}`, o.gib > 1024 ? 'warn' : 'info')
  }
  return 1.3
}

export function gbqStats(ctx: SimContext): Stat[] {
  const s = gbqParams(ctx.params)
  const o = gbqOutcome(s)
  const full = o.partitions === GBQ_DAYS
  return [
    { node: 'bigquery', label: 'Bytes processed', value: `${o.gib} GiB`, num: o.gib, tone: o.gib > 1024 ? 'bad' : o.gib <= 100 ? 'good' : 'neutral' },
    { node: 'events', label: 'Partitions scanned', value: `${o.partitions} of ${GBQ_DAYS}`, num: o.partitions, tone: o.wasted ? 'bad' : full ? 'neutral' : 'good' },
    { node: 'events', label: 'Columns read', value: `${o.columns} of ${o.totalColumns}`, num: o.columns },
    { node: 'billing', label: 'Cost per run', value: usd(o.cost), num: o.cost, tone: o.cost >= GBQ_PRICE_PER_TIB ? 'bad' : 'neutral' },
    { node: 'billing', label: 'Runs in the free 1 TiB', value: String(o.freeRuns), num: o.freeRuns, tone: o.freeRuns ? 'good' : 'bad' },
    { node: 'analyst', label: 'Rows returned', value: o.rows, ...(s.limit ? { num: 100 } : {}) },
  ]
}

export function gbqConfig(ctx: SimContext): ConfigFile[] {
  const s = gbqParams(ctx.params)
  const o = gbqOutcome(s)
  const schema = GBQ_COLUMNS.map((c) => `  ${c.name.padEnd(11)}${c.type.padEnd(10)}${String(c.gib).padStart(2)} GiB a day`).join('\n')
  return [
    { node: 'analyst', path: 'query.sql', text: o.sql },
    { node: 'events', path: 'shop.events (this example)', text: `PARTITION BY TIMESTAMP_TRUNC(event_ts, DAY)\n${GBQ_DAYS} daily partitions, 2^27 rows a day\n${schema}\n  all 8 columns        32 GiB a day` },
    { node: 'bigquery', path: 'bq query --dry_run', text: `Query successfully validated. Assuming the tables\nare not modified, running this query will process\n${o.bytes} bytes of data.\n(${o.gibPerDay} GiB a day x ${o.partitions} days = ${o.gib} GiB)` },
    { node: 'billing', path: 'on-demand price (us-central1, 2026-12-05)', text: `${o.gib} GiB / 1024 = ${o.tib} TiB\n${o.tib} TiB x $${GBQ_PRICE_PER_TIB} = ${usd(o.cost)} a run\nfirst ${GBQ_FREE_TIB} TiB a month free: ${o.freeRuns} runs fit` },
  ]
}
