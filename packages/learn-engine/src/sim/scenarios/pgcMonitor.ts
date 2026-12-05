import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Monitoring many tenant databases on one server with pg_stat_statements ──
//
// PostgreSQL docs, F.34 pg_stat_statements (read 2026-12-05): the module tracks statistics of all SQL statements
// executed by a server; plannable queries with identical structure are combined into one entry, identified by
// queryid; pg_stat_statements.max (default 5000, set only at server start) is the maximum number of statements
// tracked, and "if more distinct statements than that are observed, information about the least-executed statements
// is discarded"; pg_stat_statements_info.dealloc counts how often that happened. Source, contrib/pg_stat_statements/
// pg_stat_statements.c (REL_18_STABLE): an entry's key is (userid, dbid, queryid, toplevel), so one shared table
// holds every database's statements; each execution adds 1 to an entry's usage; when the table is full,
// entry_dealloc multiplies every usage by 0.99, sorts by usage and removes the lowest 5% (at least 10); a new entry
// starts with zeroed counters.
// Datadog Database Monitoring docs (read 2026-12-05): recommends pg_stat_statements.max = 10000 and warns that a
// higher value may make the collection query slow enough to time out and leave gaps; the Agent reads
// pg_stat_statements every 10 seconds by default and keeps per-query metrics for the top 200 normalized queries by
// total execution time on the host.
//
// This example: a provider runs one PostgreSQL server holding `tenants` databases (shop_01, shop_02 ...), one per
// customer, all used by the same app through one role. The app has 250 distinct normalized statements: 50 hot ones,
// each run 12 times a second at 0.5 ms, and 200 rare ones, each run between 2 and 60 times an hour at 20 ms. In
// shop_07 a migration dropped an index, and the orders report, one of the rare statements, now takes 4,000 ms
// instead of 40 ms; it runs 12 times an hour. A collector reads the view every 10 seconds and adds up the
// differences of each entry between reads, which is what delta-based collectors such as Datadog's Agent do.
// The dashboard sorts statements by total time, or shows mean execution time per database or for the server, and
// this example's alert fires when a row's mean is at least twice its usual value.
//
// Simplifications: one role, no nested statements, no utility commands; the deallocations per hour and the share of
// the report's calls the collector counts come from a simulation of entry_alloc and entry_dealloc for this workload
// (Poisson arrivals, two hours after a 30-minute warm-up, three runs averaged, tabulated below by the ratio of entries
// needed to pg_stat_statements.max); the database and server means use every call, as if nothing were lost; memory
// and the cost of reading a larger view are not modelled beyond Datadog's documented warning.

export type PgmonGroup = 'statement' | 'database' | 'server'
export interface PgmonSetup { tenants: number; max: number; group: PgmonGroup }

export const PGMON_STATEMENTS = 250
export const PGMON_HOT = 50
export const PGMON_HOT_PER_S = 12
export const PGMON_HOT_MS = 0.5
export const PGMON_RARE = 200
export const PGMON_RARE_PER_H = 31
export const PGMON_RARE_MS = 20
export const PGMON_REPORT_PER_H = 12
export const PGMON_REPORT_MS = 4000
export const PGMON_REPORT_USUAL_MS = 40
/** Simulated, for this workload: [deallocations an hour, % of the report's calls a 10-second delta collector counts],
 * by entries needed / pg_stat_statements.max = 1.1, 1.2 ... 2.0. */
export const PGMON_TABLE: [number, number][] = [
  [32, 71], [74, 55], [126, 43], [186, 38], [244, 32], [305, 28], [366, 24], [428, 22], [491, 20], [553, 17],
]

export function pgmonParams(params: Params): PgmonSetup {
  return {
    tenants: Number(p(params, 'tenants', 16)),
    max: Number(p(params, 'max', '5000')),
    group: p(params, 'group', 'statement') as PgmonGroup,
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function pgmonOutcome(s: PgmonSetup) {
  const needed = s.tenants * PGMON_STATEMENTS
  const kept = Math.min(needed, s.max)
  const ratio = needed / s.max
  const row = ratio <= 1 ? null : PGMON_TABLE[Math.min(PGMON_TABLE.length - 1, Math.max(0, Math.round(ratio * 10) - 11))]
  const dealloc = row ? row[0] : 0
  const counted = row ? row[1] : 100
  // per tenant per hour: calls and execution time
  const hotCalls = PGMON_HOT * PGMON_HOT_PER_S * 3600
  const rareCalls = PGMON_RARE * PGMON_RARE_PER_H
  const tenantCalls = hotCalls + rareCalls
  const tenantMs = hotCalls * PGMON_HOT_MS + rareCalls * PGMON_RARE_MS
  const extraMs = PGMON_REPORT_PER_H * (PGMON_REPORT_MS - PGMON_REPORT_USUAL_MS)
  const usualMean = tenantMs / tenantCalls
  const shopMean = (tenantMs + extraMs) / tenantCalls
  const serverMean = (s.tenants * tenantMs + extraMs) / (s.tenants * tenantCalls)
  const hotTotalS = (PGMON_HOT_PER_S * 3600 * PGMON_HOT_MS) / 1000
  const reportSeenS = Math.round((PGMON_REPORT_PER_H * PGMON_REPORT_MS * counted) / 100 / 1000)
  const reportFirst = reportSeenS > hotTotalS
  const rank = reportFirst ? 1 : s.tenants * PGMON_HOT + 1
  let found: boolean
  let top: string
  if (s.group === 'statement') {
    found = reportFirst
    top = reportFirst ? `orders report, shop_07: ${reportSeenS} s/h` : `a hot SELECT: ${Math.round(hotTotalS)} s/h`
  } else if (s.group === 'database') {
    found = shopMean >= 2 * usualMean
    top = `shop_07 mean ${round2(shopMean).toFixed(2)} ms`
  } else {
    found = serverMean >= 2 * usualMean
    top = `server mean ${round2(serverMean).toFixed(2)} ms`
  }
  return {
    needed, kept, dropped: needed - kept, dealloc, counted, reportSeenS, rank, found, top,
    usualMean: round2(usualMean), shopMean: round2(shopMean), serverMean: round2(serverMean),
    hotTotalS: Math.round(hotTotalS), callsPerS: Math.round((s.tenants * tenantCalls) / 3600),
    warn: s.max > 10000,
  }
}

type Step = (ctx: SimContext) => void

function pgmonSteps(s: PgmonSetup): Step[] {
  const o = pgmonOutcome(s)
  const last = `shop_${String(s.tenants).padStart(2, '0')}`
  return [
    (ctx) => {
      ctx.emit({ hops: ['apps', 'server'], color: COLORS.request, tag: 'hot SELECT', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['apps', 'server'], color: COLORS.request, tag: 'orders report, shop_07', delay: 0.5, back: true, backColor: COLORS.miss, backTag: '4,000 ms' })
      ctx.log('apps', `${s.tenants} tenant databases, shop_01 to ${last}: ${o.callsPerS} statements a second in all`, 'info')
      ctx.log('server', 'shop_07: LOG:  duration: 4012.338 ms  statement: SELECT customer_id, sum(total) FROM orders ...', 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['server', 'pgss'], color: COLORS.sync, tag: '(dbid, queryid)' })
      ctx.log('pgss', `one table for the whole server: ${s.tenants} databases x 250 statements = ${o.needed} entries needed, pg_stat_statements.max = ${s.max}`, o.dropped ? 'warn' : 'info')
      if (o.dropped) {
        ctx.emit({ hops: ['server', 'pgss'], color: COLORS.error, tag: 'full: drop least-used 5%', delay: 0.6 })
        ctx.log('pgss', `full: entry_dealloc removes the ${Math.max(10, Math.floor((s.max * 5) / 100))} least-used entries, about ${o.dealloc} times an hour`, 'warn')
        ctx.log('pgss', 'the orders report runs 12 times an hour, so it is among the least used: its entry is removed and re-created with zeroed counters', 'warn')
      } else {
        ctx.log('pgss', `${o.needed} of ${s.max} entries used: nothing is discarded`, 'ok')
      }
    },
    (ctx) => {
      ctx.emit({ hops: ['agent', 'pgss'], color: COLORS.request, tag: 'SELECT ... every 10 s', back: true, backColor: COLORS.sync, backTag: `${o.kept} rows` })
      ctx.log('agent', `SELECT dealloc FROM pg_stat_statements_info;  -> ${o.dealloc ? 'rising, about ' + o.dealloc + ' an hour' : 'unchanged'}`, o.dealloc ? 'warn' : 'ok')
      ctx.log('agent', `orders report, shop_07: ${o.counted}% of its calls counted (a call counts only if its entry survives to the next read)`, o.counted < 100 ? 'warn' : 'ok')
      if (o.warn) ctx.log('agent', 'pg_stat_statements.max above 10000: Datadog warns the collection query may time out and leave gaps', 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['agent', 'dash'], color: COLORS.sync, tag: 'deltas, per entry' })
      ctx.log('dash', `grouped by ${s.group}: top row ${o.top}`, 'info')
      if (o.found) {
        ctx.emit({ hops: ['dash', 'agent'], color: COLORS.hit, tag: 'alert: shop_07 report', delay: 0.6 })
        ctx.log('dash', 'ALERT  shop_07 orders report: mean 4000 ms, usually 40 ms', 'ok')
      } else {
        ctx.emit({ hops: ['dash', 'agent'], color: COLORS.miss, tag: 'no alert', delay: 0.6 })
        ctx.log('dash', s.group === 'statement'
          ? `the report counts ${o.reportSeenS} s an hour, under every hot statement's ${o.hotTotalS} s: rank ${o.rank}`
          : `mean ${s.group === 'database' ? o.shopMean : o.serverMean} ms against ${o.usualMean} ms usually: no alert`, 'warn')
      }
    },
    () => {},
  ]
}

/** One step of the read path per cycle, then a pause before it repeats. */
export function pgmonCycle(round: number, ctx: SimContext) {
  const steps = pgmonSteps(pgmonParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgmonStats(ctx: SimContext): Stat[] {
  const s = pgmonParams(ctx.params)
  const o = pgmonOutcome(s)
  return [
    { node: 'apps', label: 'Statements / s, all', value: `${o.callsPerS}/s`, num: o.callsPerS },
    { node: 'server', label: 'Entries needed', value: String(o.needed), num: o.needed },
    { node: 'pgss', label: 'Entries kept', value: String(o.kept), num: o.kept, tone: o.dropped ? 'bad' : 'good' },
    { node: 'pgss', label: 'Deallocations / hour', value: String(o.dealloc), num: o.dealloc, tone: o.dealloc ? 'bad' : 'good' },
    { node: 'agent', label: 'Report calls counted', value: `${o.counted}%`, num: o.counted, tone: o.counted < 100 ? 'bad' : 'good' },
    { node: 'agent', label: 'Collector warning', value: o.warn ? 'max above 10000' : 'none', tone: o.warn ? 'bad' : 'neutral' },
    { node: 'dash', label: 'Slow report found', value: o.found ? 'Yes' : 'No', num: o.found ? 1 : 0, tone: o.found ? 'good' : 'bad', failure: o.found ? undefined : 'The slow report is hidden' },
    { node: 'dash', label: 'Top row', value: o.top },
  ]
}

export function pgmonConfig(ctx: SimContext): ConfigFile[] {
  const s = pgmonParams(ctx.params)
  const o = pgmonOutcome(s)
  return [
    {
      node: 'server',
      path: 'postgresql.conf',
      text: [
        "shared_preload_libraries = 'pg_stat_statements'",
        `pg_stat_statements.max = ${s.max}   # needs a restart`,
        "pg_stat_statements.track = 'top'",
        '# one server, one table of entries for every database',
      ].join('\n'),
    },
    {
      node: 'pgss',
      path: 'pg_stat_statements_info',
      text: [
        'SELECT dealloc, stats_reset FROM pg_stat_statements_info;',
        ` dealloc | stats_reset`,
        `---------+------------------------`,
        ` ${String(o.dealloc).padStart(7)} | one hour ago`,
        o.dealloc ? `-- ${o.dropped} statements have no row at any moment` : '-- every statement has its row',
      ].join('\n'),
    },
    {
      node: 'dash',
      path: `dashboard query (grouped by ${s.group})`,
      text: s.group === 'statement'
        ? 'SELECT d.datname, s.query, sum(delta_exec_ms)\n  ... GROUP BY dbid, queryid ORDER BY 3 DESC LIMIT 10'
        : s.group === 'database'
          ? 'SELECT d.datname, sum(delta_exec_ms) / sum(delta_calls)\n  ... GROUP BY dbid'
          : 'SELECT sum(delta_exec_ms) / sum(delta_calls)\n  ... -- the whole server',
    },
  ]
}
