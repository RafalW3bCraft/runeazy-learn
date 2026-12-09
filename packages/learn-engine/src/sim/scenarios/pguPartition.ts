import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Partitioning a big table: pruning, retention by DETACH or DROP, and the price of a DEFAULT partition ──
//
// PostgreSQL 18 docs, 5.12 Table Partitioning: a partitioned table has no storage of its own; each row is routed to
// the partition whose bounds hold its key, range bounds are inclusive at the lower end and exclusive at the upper
// end, and a row that fits no partition is an error ("no partition of relation ... found for row",
// execPartition.c) unless a DEFAULT partition exists. 5.12.4: with enable_partition_pruning on (the default) the
// planner excludes partitions whose bounds cannot hold rows matching the WHERE clause; pruning is driven by the
// partition bounds, not by indexes. Values not known at plan time, such as PREPARE parameters, can be pruned
// during initialization of the plan; the count shows as "Subplans Removed" in EXPLAIN, and those partitions are
// still locked. Without a usable clause on the key, every partition is scanned. 5.12.2.2: DROP TABLE of a
// partition "can very quickly delete millions of records" but takes an ACCESS EXCLUSIVE lock on the parent;
// DETACH PARTITION ... CONCURRENTLY needs only SHARE UPDATE EXCLUSIVE on the parent; both "entirely avoid the
// VACUUM overhead caused by a bulk DELETE". ALTER TABLE (18): CONCURRENTLY uses two transactions, waits for all
// transactions using the partitioned table, cannot run in a transaction block and "is not allowed if the
// partitioned table contains a default partition" (tablecmds.c REL_18_STABLE: "cannot detach partitions
// concurrently when a default partition exists"). CREATE TABLE (18): with a DEFAULT partition, adding a partition
// scans the default to check it holds no rows for the new bounds, unless a CHECK constraint proves it; ALTER TABLE
// says this happens under an ACCESS EXCLUSIVE lock on the default partition. 13.3: ACCESS EXCLUSIVE conflicts
// with every mode, so it blocks SELECT; DELETE takes ROW EXCLUSIVE; SHARE UPDATE EXCLUSIVE does not conflict with
// either. 24.1: plain VACUUM removes dead row versions and makes the space reusable but does not, in general,
// return it to the operating system.
//
// The story: payment_events is range-partitioned by month on created_at. On 1 December 2026 it holds 12 months
// with data (December 2025 to November 2026) and 3 empty months ahead, the margin Adyen keeps. A monthly job
// removes December 2025 and creates the partition for March 2027.
// Simplifications, all this example's: 10 million rows a month; a 30 s report is running when the job starts and
// 2000 queries a second arrive meanwhile; the default partition, when there is one, holds 2 million stray rows;
// the job uses no lock_timeout, so a DROP waits its full 30 s; the queries are a one-month report, the same report
// as a prepared statement on a generic plan, or a lookup by merchant without a date. Partitionwise joins,
// sub-partitioning, index work inside each partition and the cost of VACUUM itself are not modelled.

export type PgpartitionQuery = 'key' | 'param' | 'nokey'
export type PgpartitionRetention = 'delete' | 'drop' | 'detach'
export interface PgpartitionSetup { query: PgpartitionQuery; retention: PgpartitionRetention; deflt: boolean }

/** Months that hold data, plus empty partitions created ahead (this example's). */
export const PGPART_MONTHS = 12
export const PGPART_AHEAD = 3
/** This example's: rows in one monthly partition. */
export const PGPART_ROWS = 10_000_000
/** This example's: stray rows in the default partition, when there is one. */
export const PGPART_DEFAULT_ROWS = 2_000_000
/** This example's: the longest transaction on the table when the job starts, and the query rate. */
export const PGPART_REPORT_S = 30
export const PGPART_QPS = 2000

export function pgpartitionParams(params: Params): PgpartitionSetup {
  const q = String(p(params, 'query', 'key'))
  const r = String(p(params, 'retention', 'delete'))
  return {
    query: (q === 'param' || q === 'nokey' ? q : 'key') as PgpartitionQuery,
    retention: (r === 'drop' || r === 'detach' ? r : 'delete') as PgpartitionRetention,
    deflt: Boolean(p(params, 'deflt', false)),
  }
}

export function pgpartitionOutcome(s: PgpartitionSetup) {
  const partitions = PGPART_MONTHS + PGPART_AHEAD + (s.deflt ? 1 : 0)
  // A one-month range lies inside the bounds of existing partitions, so the default partition is pruned too.
  const scanned = s.query === 'nokey' ? partitions : 1
  const subplansRemoved = s.query === 'param' ? partitions - 1 : 0
  const prunedAt = s.query === 'key' ? 'plan time' : s.query === 'param' ? 'executor startup' : 'not pruned'
  const refused = s.retention === 'detach' && s.deflt
  const rowsDeleted = s.retention === 'delete' ? PGPART_ROWS : 0
  const deadTuples = rowsDeleted
  const parentLock = refused ? 'none: refused' : s.retention === 'delete' ? 'ROW EXCLUSIVE' : s.retention === 'drop' ? 'ACCESS EXCLUSIVE' : 'SHARE UPDATE EXCLUSIVE'
  // ACCESS EXCLUSIVE waits behind the 30 s report, and every query that arrives meanwhile waits behind it.
  const queued = s.retention === 'drop' ? PGPART_REPORT_S * PGPART_QPS : 0
  const worstWaitS = s.retention === 'drop' ? PGPART_REPORT_S : 0
  const pastRetention = refused ? 1 : 0
  const run = refused
    ? 'refused: default partition'
    : s.retention === 'delete' ? 'rows deleted, VACUUM due' : s.retention === 'drop' ? 'partition dropped' : 'detached, then dropped'
  const attachScan = s.deflt ? PGPART_DEFAULT_ROWS : 0
  return {
    partitions,
    scanned,
    subplansRemoved,
    prunedAt,
    rowsRead: s.query === 'nokey' ? PGPART_MONTHS * PGPART_ROWS : PGPART_ROWS,
    refused,
    rowsDeleted,
    deadTuples,
    parentLock,
    queued,
    worstWaitS,
    pastRetention,
    run,
    attachScan,
    attachLock: s.deflt ? 'ACCESS EXCLUSIVE on default' : 'SHARE UPDATE EXCLUSIVE',
    ahead: PGPART_AHEAD,
  }
}

const SQL: Record<PgpartitionQuery, string> = {
  key: "WHERE created_at >= '2026-11-01' AND created_at < '2026-12-01'",
  param: 'EXECUTE month_report($1, $2), generic plan',
  nokey: 'WHERE merchant_id = 42 (no created_at)',
}

type Step = (ctx: SimContext) => void

function pgpartitionSteps(s: PgpartitionSetup): Step[] {
  const o = pgpartitionOutcome(s)
  const query: Step = (ctx) => {
    const tag = s.query === 'nokey' ? 'SELECT, merchant_id = 42' : s.query === 'param' ? 'EXECUTE month_report' : 'SELECT, November'
    ctx.emit({ hops: ['app', 'parent'], color: COLORS.request, tag })
    ctx.emit({ hops: ['parent', 'months'], color: s.query === 'nokey' ? COLORS.miss : COLORS.hit, tag: s.query === 'nokey' ? `scan all ${PGPART_MONTHS + PGPART_AHEAD} months` : 'scan p2026_11 only', delay: 0.4, back: true, backColor: COLORS.hit })
    if (s.query === 'nokey' && s.deflt) ctx.emit({ hops: ['parent', 'deflt'], color: COLORS.miss, tag: 'scan default too', delay: 0.6 })
    ctx.log('app', SQL[s.query], 'info')
    if (s.query === 'key') ctx.log('parent', `planner pruned ${o.partitions - 1} of ${o.partitions} partitions`, 'ok')
    else if (s.query === 'param') ctx.log('parent', `Append: Subplans Removed: ${o.subplansRemoved} (pruned at executor startup)`, 'ok')
    else ctx.log('parent', `no clause on created_at: Append over all ${o.partitions} partitions`, 'warn')
  }
  const insert: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'parent'], color: COLORS.request, tag: 'INSERT, created_at today' })
    ctx.emit({ hops: ['parent', 'months'], color: COLORS.request, tag: 'routed to p2026_12', delay: 0.4 })
    ctx.log('months', 'row routed by its created_at to p2026_12, bounds [2026-12-01, 2027-01-01)', 'info')
  }
  const retention: Step = (ctx) => {
    if (s.retention === 'delete') {
      ctx.emit({ hops: ['job', 'parent'], color: COLORS.request, tag: "DELETE < '2026-01-01'" })
      ctx.emit({ hops: ['parent', 'months'], color: COLORS.miss, tag: `${PGPART_ROWS} rows deleted`, delay: 0.4 })
      ctx.log('job', `DELETE ${PGPART_ROWS}: each row is marked dead and logged in WAL`, 'warn')
      ctx.log('months', `p2025_12: ${PGPART_ROWS} dead tuples wait for VACUUM; the empty partition stays`, 'warn')
    } else if (s.retention === 'drop') {
      ctx.emit({ hops: ['job', 'parent'], color: COLORS.request, tag: 'DROP TABLE p2025_12' })
      ctx.emit({ hops: ['app', 'parent'], color: COLORS.request, tag: 'SELECT', dropAt: 1, dropTag: 'waits for the lock', delay: 0.5 })
      ctx.log('parent', `DROP TABLE waits for ACCESS EXCLUSIVE behind a ${PGPART_REPORT_S} s report`, 'warn')
      ctx.log('app', `${o.queued} queries queue behind the DROP for up to ${PGPART_REPORT_S} s`, 'err')
      ctx.log('months', 'p2025_12 dropped: no rows deleted, no dead tuples', 'ok')
    } else if (o.refused) {
      ctx.emit({ hops: ['job', 'parent'], color: COLORS.request, tag: 'DETACH ... CONCURRENTLY', back: true, backColor: COLORS.error, backTag: 'ERROR' })
      ctx.log('job', 'ERROR: cannot detach partitions concurrently when a default partition exists', 'err')
      ctx.log('months', 'p2025_12 is still attached: one month past retention', 'err')
    } else {
      ctx.emit({ hops: ['job', 'parent'], color: COLORS.sync, tag: 'DETACH ... CONCURRENTLY' })
      ctx.emit({ hops: ['app', 'parent'], color: COLORS.request, tag: 'SELECT', back: true, backColor: COLORS.hit, delay: 0.5 })
      ctx.emit({ hops: ['job', 'months'], color: COLORS.sync, tag: 'DROP TABLE p2025_12', delay: 1 })
      ctx.log('parent', `SHARE UPDATE EXCLUSIVE: waits ${PGPART_REPORT_S} s for the report, blocks no query`, 'ok')
      ctx.log('months', 'p2025_12 detached, now a standalone table, then dropped', 'ok')
    }
  }
  const ahead: Step = (ctx) => {
    ctx.emit({ hops: ['job', 'parent'], color: COLORS.request, tag: 'ATTACH p2027_03' })
    if (s.deflt) {
      ctx.emit({ hops: ['parent', 'deflt'], color: COLORS.miss, tag: `scan ${PGPART_DEFAULT_ROWS} rows`, delay: 0.4 })
      ctx.log('deflt', `ACCESS EXCLUSIVE on the default; ${PGPART_DEFAULT_ROWS} rows checked for March 2027`, 'warn')
    } else {
      ctx.log('parent', 'ATTACH PARTITION: SHARE UPDATE EXCLUSIVE on the parent; CHECK constraint skips the scan', 'ok')
    }
    ctx.log('job', `${PGPART_AHEAD} empty months ahead again: January to March 2027`, 'info')
  }
  return [query, insert, retention, ahead, () => {}]
}

/** One step of the month's work per cycle, then a pause before it repeats. */
export function pgpartitionCycle(round: number, ctx: SimContext) {
  const steps = pgpartitionSteps(pgpartitionParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgpartitionStats(ctx: SimContext): Stat[] {
  const s = pgpartitionParams(ctx.params)
  const o = pgpartitionOutcome(s)
  return [
    { node: 'app', label: 'Partitions scanned', value: `${o.scanned} of ${o.partitions}`, num: o.scanned, tone: o.scanned > 1 ? 'bad' : 'good' },
    { node: 'app', label: 'Pruned at', value: o.prunedAt, tone: s.query === 'nokey' ? 'bad' : 'good' },
    { node: 'app', label: 'Subplans Removed', value: String(o.subplansRemoved), num: o.subplansRemoved },
    { node: 'parent', label: 'Lock on the parent', value: o.parentLock, tone: s.retention === 'drop' ? 'bad' : 'neutral' },
    { node: 'parent', label: 'Queries queued', value: String(o.queued), num: o.queued, tone: o.queued ? 'bad' : 'good' },
    { node: 'months', label: 'Rows deleted', value: String(o.rowsDeleted), num: o.rowsDeleted, tone: o.rowsDeleted ? 'bad' : 'good' },
    { node: 'months', label: 'Dead tuples left', value: String(o.deadTuples), num: o.deadTuples, tone: o.deadTuples ? 'bad' : 'good' },
    { node: 'deflt', label: 'Rows scanned at attach', value: String(o.attachScan), num: o.attachScan, tone: o.attachScan ? 'bad' : 'good' },
    { node: 'deflt', label: 'Default partition', value: s.deflt ? 'yes, catch-all' : 'none', tone: s.deflt ? 'bad' : 'neutral' },
    { node: 'job', label: 'Retention run', value: o.run, tone: o.refused ? 'bad' : s.retention === 'delete' ? 'neutral' : 'good', failure: o.refused ? 'DETACH CONCURRENTLY refused' : undefined },
    { node: 'job', label: 'Months past retention', value: String(o.pastRetention), num: o.pastRetention, tone: o.pastRetention ? 'bad' : 'good' },
    { node: 'job', label: 'Free partitions ahead', value: String(o.ahead), num: o.ahead },
  ]
}

export function pgpartitionConfig(ctx: SimContext): ConfigFile[] {
  const s = pgpartitionParams(ctx.params)
  const o = pgpartitionOutcome(s)
  const ddl = [
    'CREATE TABLE payment_events (',
    '  id bigint, merchant_id bigint,',
    '  created_at timestamptz NOT NULL, payload jsonb',
    ') PARTITION BY RANGE (created_at);',
    'CREATE TABLE p2025_12 PARTITION OF payment_events',
    "  FOR VALUES FROM ('2025-12-01') TO ('2026-01-01');",
    '-- ... one per month up to p2027_02',
  ]
  if (s.deflt) ddl.push('CREATE TABLE p_default PARTITION OF payment_events DEFAULT;')
  const job = s.retention === 'delete'
    ? ["DELETE FROM payment_events WHERE created_at < '2026-01-01';", '-- autovacuum must then clean up the dead tuples']
    : s.retention === 'drop'
      ? ['DROP TABLE p2025_12;   -- ACCESS EXCLUSIVE on payment_events']
      : ['ALTER TABLE payment_events', '  DETACH PARTITION p2025_12 CONCURRENTLY;', 'DROP TABLE p2025_12;   -- standalone table now', ...(o.refused ? ['-- ERROR: cannot detach partitions concurrently', '-- when a default partition exists'] : [])]
  const explain = s.query === 'nokey'
    ? ['Append', '  ->  Seq Scan on p2025_12', '        Filter: (merchant_id = 42)', `  ... ${o.partitions} partitions in all`]
    : s.query === 'param'
      ? ['Append', `  Subplans Removed: ${o.subplansRemoved}`, '  ->  Seq Scan on p2026_11', '        Filter: ((created_at >= $1) AND (created_at < $2))']
      : ['Seq Scan on p2026_11', "  Filter: ((created_at >= '2026-11-01') AND", "           (created_at < '2026-12-01'))"]
  return [
    { node: 'parent', path: 'payment_events.sql', text: ddl.join('\n') },
    { node: 'job', path: 'monthly retention job', text: job.join('\n') },
    { node: 'app', path: 'EXPLAIN (this example)', text: explain.join('\n') },
    {
      node: 'months',
      path: 'this example',
      text: [
        `${PGPART_MONTHS} months with data, ${PGPART_ROWS} rows each, ${PGPART_AHEAD} empty months ahead`,
        `a ${PGPART_REPORT_S} s report runs when the job starts; ${PGPART_QPS} queries a second`,
        s.deflt ? `default partition: ${PGPART_DEFAULT_ROWS} stray rows` : 'no default partition',
      ].join('\n'),
    },
  ]
}
