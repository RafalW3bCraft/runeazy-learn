import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Reading EXPLAIN (ANALYZE, BUFFERS): estimated against actual rows, loops and shared buffers ──
//
// PostgreSQL 19 docs 14.1 Using EXPLAIN: EXPLAIN shows the planner's estimates (start-up and total cost in arbitrary
// units, rows, width); ANALYZE runs the statement and adds actual time in milliseconds, actual rows and loops; when a
// node runs more than once (the inner side of a nested loop runs once per outer row) "the loops value reports the
// total number of executions of the node, and the actual time and rows values shown are averages per-execution", so
// multiply by loops for the totals. Since PostgreSQL 18 actual rows are printed with two decimals and ANALYZE
// includes BUFFERS by default (E.7 release notes, explain.c: "rows=%.2f loops=%.0f"); buffer counts are non-distinct
// block accesses of the node and all its children, and a hit is a block found already in shared buffers. 19.7.1:
// enable_nestloop = off only discourages nested loops; pathnode.c compare_path_costs prefers the path with fewer
// disabled nodes before comparing cost. 19.7.2: seq_page_cost 1.0, random_page_cost 4.0, cpu_tuple_cost 0.01,
// cpu_operator_cost 0.0025. costsize.c initial_cost_nestloop: a nested loop costs the outer path plus one rescan of
// the inner path per estimated outer row. 24.1.6: autovacuum analyzes a table only after 50 + 10% of its rows were
// inserted, updated or deleted since the last ANALYZE (autovacuum_analyze_threshold, autovacuum_analyze_scale_factor).
//
// The story, all of it this example's: orders has 1,000,000 rows in 12,000 pages, order_items 3,000,000 rows (3 per
// order) in 30,000 pages with a B-tree on order_id. A screen lists pending orders with their items:
//   SELECT o.id, i.sku FROM orders o JOIN order_items i ON i.order_id = o.id WHERE o.status = 'pending'
// When statistics were last gathered 50 orders were pending. An outage leaves a backlog; while it is under the
// autoanalyze threshold (100,050 changed rows here) the planner still estimates 50.
// Simplifications: only two plans are compared, a Nested Loop (Seq Scan on orders, Index Scan on order_items per
// outer row) and a Hash Join (hash the pending orders, Seq Scan order_items); merge joins, bitmap scans and parallel
// plans are left out. Costs use the documented defaults on a simplified formula: Seq Scan with a filter costs
// pages * 1.0 + rows * (0.01 + 0.0025), one index probe costs 8 (near the 7.90 the docs show for a one-row probe), the
// hash probe of each order_items row one cpu_operator_cost. Every probe touches 4 buffers (3 B-tree levels and 1 heap
// page). The cache is warm, so every access is a shared hit, and time is 0.005 ms per buffer accessed (about what the
// docs' Seq Scan on tenk1 shows: 1.995 ms for 345 buffers); real timing also depends on CPU, rows and I/O.

export interface PgexplainSetup { pending: number; analyzed: boolean; nestloop: boolean }

export const PGX_ORDERS_ROWS = 1_000_000
export const PGX_ORDERS_PAGES = 12_000
export const PGX_ITEMS_ROWS = 3_000_000
export const PGX_ITEMS_PAGES = 30_000
export const PGX_ITEMS_PER_ORDER = 3
/** Pending orders when statistics were last gathered: the stale estimate. */
export const PGX_STALE_ESTIMATE = 50
/** This example's planner cost of one index probe into order_items. */
export const PGX_PROBE_COST = 8
/** Buffers one probe touches: 3 B-tree levels and 1 heap page (this example's). */
export const PGX_PROBE_BUFFERS = 4
/** This example's time per buffer accessed, warm cache. */
export const PGX_MS_PER_BUFFER = 0.005
/** autovacuum_analyze_threshold + autovacuum_analyze_scale_factor * reltuples, at the defaults. */
export const PGX_AUTOANALYZE_AT = 50 + 0.1 * PGX_ORDERS_ROWS

const SEQ_PAGE_COST = 1.0
const CPU_TUPLE_COST = 0.01
const CPU_OPERATOR_COST = 0.0025

/** Seq Scan on orders with the status filter. */
export const PGX_OUTER_COST = PGX_ORDERS_PAGES * SEQ_PAGE_COST + PGX_ORDERS_ROWS * (CPU_TUPLE_COST + CPU_OPERATOR_COST)
/** Seq Scan on order_items plus one hash probe per row. */
export const PGX_ITEMS_SCAN_COST = PGX_ITEMS_PAGES * SEQ_PAGE_COST + PGX_ITEMS_ROWS * CPU_TUPLE_COST
export const PGX_HASH_COST = PGX_OUTER_COST + PGX_ITEMS_SCAN_COST + PGX_ITEMS_ROWS * CPU_OPERATOR_COST

export const PGX_PENDING_OPTIONS = ['50', '5000', '20000', '50000', '90000']

export function pgexplainParams(params: Params): PgexplainSetup {
  return {
    pending: Number(p(params, 'pending', '50')),
    analyzed: Boolean(p(params, 'analyzed', false)),
    nestloop: Boolean(p(params, 'nestloop', true)),
  }
}

export type PgxJoin = 'Nested Loop' | 'Hash Join'

export function pgexplainOutcome(s: PgexplainSetup) {
  const estimate = s.analyzed ? s.pending : PGX_STALE_ESTIMATE
  const nestCost = PGX_OUTER_COST + estimate * PGX_PROBE_COST
  const join: PgxJoin = s.nestloop && nestCost <= PGX_HASH_COST ? 'Nested Loop' : 'Hash Join'
  const nested = join === 'Nested Loop'
  const cost = nested ? nestCost : PGX_HASH_COST
  const loops = nested ? s.pending : 1
  const rowsPerLoop = nested ? PGX_ITEMS_PER_ORDER : PGX_ITEMS_ROWS
  const outerBuffers = PGX_ORDERS_PAGES
  const innerBuffers = nested ? s.pending * PGX_PROBE_BUFFERS : PGX_ITEMS_PAGES
  const buffers = outerBuffers + innerBuffers
  const ms = Math.round(buffers * PGX_MS_PER_BUFFER * 1000) / 1000
  const innerMs = Math.round(innerBuffers * PGX_MS_PER_BUFFER * 1000) / 1000
  const perLoopMs = Math.round((innerMs / loops) * 1000) / 1000
  return {
    estimate,
    actual: s.pending,
    /** How many times more rows came back than the planner expected. */
    off: Math.round(s.pending / estimate),
    join,
    nestCost,
    hashCost: PGX_HASH_COST,
    cost,
    loops,
    rowsPerLoop,
    innerRows: loops * rowsPerLoop,
    joinRows: s.pending * PGX_ITEMS_PER_ORDER,
    estJoinRows: estimate * PGX_ITEMS_PER_ORDER,
    outerBuffers,
    innerBuffers,
    buffers,
    mb: Math.round((buffers * 8) / 1024),
    ms,
    innerMs,
    perLoopMs,
    /** The break-even estimate: below it the nested loop is the cheaper estimated plan. */
    breakEven: (PGX_HASH_COST - PGX_OUTER_COST) / PGX_PROBE_COST,
    removed: PGX_ORDERS_ROWS - s.pending,
    autoanalyze: s.pending - PGX_STALE_ESTIMATE >= PGX_AUTOANALYZE_AT,
  }
}

const n = (x: number) => x.toFixed(2)

/** The EXPLAIN (ANALYZE, BUFFERS) output of this example's plan. */
export function pgexplainPlan(s: PgexplainSetup): string[] {
  const o = pgexplainOutcome(s)
  const outerMs = o.outerBuffers * PGX_MS_PER_BUFFER
  const seqOrders = (ind: string) => [
    `${ind}->  Seq Scan on orders o  (cost=0.00..${n(PGX_OUTER_COST)} rows=${o.estimate} width=8)`,
    `${ind}      (actual time=0.010..${outerMs.toFixed(3)} rows=${n(o.actual)} loops=1)`,
    `${ind}      Filter: (status = 'pending'::text)`,
    `${ind}      Rows Removed by Filter: ${o.removed}`,
    `${ind}      Buffers: shared hit=${o.outerBuffers}`,
  ]
  if (o.join === 'Nested Loop') {
    return [
      `Nested Loop  (cost=0.43..${n(o.cost)} rows=${o.estJoinRows} width=24)`,
      `  (actual time=0.050..${o.ms.toFixed(3)} rows=${n(o.joinRows)} loops=1)`,
      `  Buffers: shared hit=${o.buffers}`,
      ...seqOrders('  '),
      `  ->  Index Scan using order_items_order_id_idx on order_items i`,
      `        (cost=0.43..${n(PGX_PROBE_COST)} rows=3 width=16)`,
      `        (actual time=${o.perLoopMs.toFixed(3)}..${o.perLoopMs.toFixed(3)} rows=${n(o.rowsPerLoop)} loops=${o.loops})`,
      `        Index Cond: (order_id = o.id)`,
      `        Index Searches: ${o.loops}`,
      `        Buffers: shared hit=${o.innerBuffers}`,
      `Execution Time: ${o.ms.toFixed(3)} ms`,
    ]
  }
  return [
    `Hash Join  (cost=${n(PGX_OUTER_COST)}..${n(o.cost)} rows=${o.estJoinRows} width=24)`,
    `  (actual time=${outerMs.toFixed(3)}..${o.ms.toFixed(3)} rows=${n(o.joinRows)} loops=1)`,
    `  Hash Cond: (i.order_id = o.id)`,
    `  Buffers: shared hit=${o.buffers}`,
    `  ->  Seq Scan on order_items i  (cost=0.00..${n(PGX_ITEMS_SCAN_COST)} rows=${PGX_ITEMS_ROWS} width=16)`,
    `        (actual time=0.010..${o.innerMs.toFixed(3)} rows=${n(PGX_ITEMS_ROWS)} loops=1)`,
    `        Buffers: shared hit=${o.innerBuffers}`,
    `  ->  Hash  (cost=${n(PGX_OUTER_COST)}..${n(PGX_OUTER_COST)} rows=${o.estimate} width=8)`,
    `        (actual time=${outerMs.toFixed(3)}..${outerMs.toFixed(3)} rows=${n(o.actual)} loops=1)`,
    `        Buffers: shared hit=${o.outerBuffers}`,
    ...seqOrders('        '),
    `Execution Time: ${o.ms.toFixed(3)} ms`,
  ]
}

type Step = (ctx: SimContext) => void

function pgexplainSteps(s: PgexplainSetup): Step[] {
  const o = pgexplainOutcome(s)
  const nested = o.join === 'Nested Loop'
  const plan: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'planner'], color: COLORS.request, tag: 'EXPLAIN (ANALYZE, BUFFERS)' })
    ctx.log('planner', `orders.status = 'pending': estimate ${o.estimate} rows${s.analyzed ? ' (fresh ANALYZE)' : ' (statistics from the last ANALYZE)'}`, s.analyzed || o.estimate === o.actual ? 'info' : 'warn')
    ctx.log('planner', `Nested Loop cost ${o.nestCost.toFixed(2)}, Hash Join cost ${o.hashCost.toFixed(2)}`, 'info')
    if (!s.nestloop) ctx.log('planner', 'enable_nestloop = off: a nested loop counts as a disabled node, so the Hash Join wins', 'warn')
    ctx.log('planner', `chosen: ${o.join}`, nested && o.off > 1 ? 'warn' : 'ok')
  }
  const outer: Step = (ctx) => {
    ctx.emit({ hops: ['planner', 'orders'], color: COLORS.request, tag: 'Seq Scan on orders' })
    ctx.emit({ hops: ['orders', 'cache'], color: COLORS.hit, tag: `shared hit=${o.outerBuffers}`, back: true, backColor: COLORS.hit, delay: 0.3 })
    ctx.log('orders', `Seq Scan: rows=${n(o.actual)} loops=1, estimated rows=${o.estimate}`, o.off > 1 ? 'warn' : 'ok')
    ctx.log('orders', `Rows Removed by Filter: ${o.removed}; Buffers: shared hit=${o.outerBuffers}`, 'info')
  }
  const inner: Step = (ctx) => {
    if (nested) {
      const shown = Math.min(o.loops, 4)
      for (let i = 0; i < shown; i++) {
        ctx.emit({ hops: ['orders', 'items'], color: o.loops > 1000 ? COLORS.miss : COLORS.request, tag: i === 0 ? 'order_id = o.id' : undefined, delay: i * 0.25 })
      }
      ctx.emit({ hops: ['items', 'cache'], color: COLORS.hit, tag: `4 buffers x ${o.loops}`, back: true, backColor: COLORS.hit, delay: 0.5 })
      ctx.log('items', `Index Scan: rows=${n(o.rowsPerLoop)} loops=${o.loops} (per-loop averages)`, o.loops > 1000 ? 'warn' : 'info')
      ctx.log('items', `Index Searches: ${o.loops}; Buffers: shared hit=${o.innerBuffers} (totals)`, o.loops > 1000 ? 'warn' : 'info')
    } else {
      ctx.emit({ hops: ['orders', 'items'], color: COLORS.sync, tag: `hash table, ${o.actual} rows` })
      ctx.emit({ hops: ['items', 'cache'], color: COLORS.hit, tag: `shared hit=${o.innerBuffers}`, back: true, backColor: COLORS.hit, delay: 0.3 })
      ctx.log('items', `Seq Scan on order_items: rows=${n(o.rowsPerLoop)} loops=1, each row probes the hash`, 'ok')
      ctx.log('items', `Buffers: shared hit=${o.innerBuffers}`, 'info')
    }
  }
  const done: Step = (ctx) => {
    ctx.emit({ hops: ['planner', 'app'], color: COLORS.hit, tag: `Execution Time: ${o.ms} ms` })
    ctx.log('cache', `Buffers: shared hit=${o.buffers} = ${o.mb} MB of 8 kB blocks`, o.mb > 512 ? 'warn' : 'info')
    ctx.log('app', `${o.join}: ${n(o.joinRows)} rows in ${o.ms} ms`, o.ms > 500 ? 'err' : o.ms > 100 ? 'warn' : 'ok')
    if (nested && o.off > 1) ctx.log('app', `planned for ${o.estimate} outer rows, ran the inner scan ${o.loops} times`, 'err')
  }
  return [plan, outer, inner, done, () => {}]
}

/** One step of planning and running the query per cycle, then a pause before it repeats. */
export function pgexplainCycle(round: number, ctx: SimContext) {
  const steps = pgexplainSteps(pgexplainParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgexplainStats(ctx: SimContext): Stat[] {
  const s = pgexplainParams(ctx.params)
  const o = pgexplainOutcome(s)
  const nested = o.join === 'Nested Loop'
  return [
    { node: 'app', label: 'Execution Time', value: `${o.ms} ms`, num: o.ms, tone: o.ms > 500 ? 'bad' : o.ms > 100 ? 'neutral' : 'good' },
    { node: 'planner', label: 'Join chosen', value: o.join, tone: nested && o.off > 1 ? 'bad' : 'neutral' },
    { node: 'planner', label: 'Rows estimated', value: String(o.estimate), num: o.estimate },
    { node: 'planner', label: 'Estimated cost', value: o.cost.toFixed(2), num: o.cost },
    { node: 'orders', label: 'Pending rows, actual', value: String(o.actual), num: o.actual },
    { node: 'orders', label: 'Estimate off by', value: `${o.off}x`, num: o.off, tone: o.off >= 10 ? 'bad' : 'good' },
    { node: 'items', label: 'Inner loops', value: String(o.loops), num: o.loops, tone: o.loops > 1000 ? 'bad' : 'neutral', failure: nested && o.off >= 100 ? 'Inner scan repeated far more than planned' : undefined },
    { node: 'items', label: 'Rows per loop', value: n(o.rowsPerLoop), num: o.rowsPerLoop },
    { node: 'cache', label: 'Shared hit buffers', value: String(o.buffers), num: o.buffers, tone: o.mb > 512 ? 'bad' : 'neutral' },
    { node: 'cache', label: 'Buffers in MB', value: `${o.mb} MB`, num: o.mb },
  ]
}

export function pgexplainConfig(ctx: SimContext): ConfigFile[] {
  const s = pgexplainParams(ctx.params)
  const o = pgexplainOutcome(s)
  return [
    {
      node: 'app',
      path: 'psql: EXPLAIN (ANALYZE, BUFFERS)',
      text: [
        'EXPLAIN (ANALYZE, BUFFERS)',
        'SELECT o.id, i.sku',
        '  FROM orders o JOIN order_items i ON i.order_id = o.id',
        " WHERE o.status = 'pending';",
        '',
        ...pgexplainPlan(s),
      ].join('\n'),
    },
    {
      node: 'planner',
      path: 'planner settings and statistics',
      text: [
        `enable_nestloop = ${s.nestloop ? 'on' : 'off'}`,
        'seq_page_cost = 1.0   cpu_tuple_cost = 0.01   cpu_operator_cost = 0.0025',
        `estimate for status = 'pending': ${o.estimate} rows${s.analyzed ? ', after ANALYZE orders' : ', statistics from the last ANALYZE'}`,
        `Nested Loop: ${PGX_OUTER_COST} + ${o.estimate} x ${PGX_PROBE_COST} = ${o.nestCost}`,
        `Hash Join:   ${PGX_OUTER_COST} + ${PGX_ITEMS_SCAN_COST} + ${PGX_ITEMS_ROWS * CPU_OPERATOR_COST} = ${PGX_HASH_COST}`,
        `the nested loop is cheaper below ${o.breakEven} estimated rows`,
      ].join('\n'),
    },
    {
      node: 'orders',
      path: 'this example',
      text: [
        `orders: ${PGX_ORDERS_ROWS} rows in ${PGX_ORDERS_PAGES} pages; ${o.actual} pending now`,
        `order_items: ${PGX_ITEMS_ROWS} rows in ${PGX_ITEMS_PAGES} pages, B-tree on order_id`,
        `autoanalyze of orders after ${PGX_AUTOANALYZE_AT} changed rows (50 + 10%)`,
        `each probe: ${PGX_PROBE_BUFFERS} buffers; warm cache; ${PGX_MS_PER_BUFFER} ms per buffer`,
      ].join('\n'),
    },
  ]
}
