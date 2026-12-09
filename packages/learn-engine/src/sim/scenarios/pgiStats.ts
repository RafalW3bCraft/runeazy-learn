import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Planner statistics: per-column selectivities, the independence assumption and functional dependencies ──
//
// PostgreSQL 19 docs 14.2 Statistics Used by the Planner: ANALYZE stores per-column statistics in pg_statistic
// (most_common_vals, histogram_bounds, n_distinct), default_statistics_target is 100 and bounds the MCV list and
// histogram; "The planner normally assumes that multiple conditions are independent of each other"; CREATE STATISTICS
// only records interest, ANALYZE collects the data from the same sample; a dependencies object measures a degree per
// column pair, applied only to equality (and IN) clauses against constants, and assumes the conditions are compatible
// ("If they are incompatible, the correct estimate would be zero rows, but that possibility is not considered").
// 69.1 Row Estimation Examples: eqsel uses the MCV frequency, or (1 - sum(mcv_freqs)) / (num_distinct - num_mcv).
// 69.2 Multivariate Statistics Examples: a = 1 AND b = 1 on perfectly correlated columns is estimated at 1 row instead
// of 100 until CREATE STATISTICS (dependencies) and ANALYZE. SQL ANALYZE: the largest statistics target among the
// columns sets how many rows are sampled. REL_19_STABLE source: analyze.c std_typanalyze sets minrows = 300 *
// attstattarget (30,000 rows at 100); clausesel.c clauselist_selectivity_ext multiplies the selectivities of clauses
// that no extended statistic covered; dependencies.c clauselist_apply_dependencies combines them as
// P(a,b) = f * Min(P(a), P(b)) + (1-f) * P(a) * P(b), where f is the degree ANALYZE measured; indxpath.c
// choose_bitmap_and adds a further index to a BitmapAnd only "if it results in a reduction in the estimated total
// scan cost". Planner cost constants (19.7.2): cpu_index_tuple_cost 0.005, cpu_operator_cost 0.0025.
//
// The story (this example's numbers, after Aha!'s features table): features holds 1,000,000 rows, 10 accounts of
// 100,000 rows each and 200 products of 5,000 rows each, with indexes on account_id and on product_id. The app runs
// SELECT count(*) FROM features WHERE account_id = 42 AND product_id = 7. ANALYZE sees 10 accounts at 0.1 each and
// 200 products, so P(account) = 0.1 and P(product) = 0.005. `tied` is the share of products whose rows all sit in one
// account (the degree ANALYZE measures for product_id => account_id); the other products spread their rows evenly
// over the 10 accounts, and product 7 stands for an average product, so its actual rows are the expected count.
// `mismatch` asks for account 43, which product 7's tied rows are not in.
// Simplifications, all this example's: the planner's cost comparison is reduced to 0.0075 per index entry
// (cpu_index_tuple_cost + cpu_operator_cost) plus 1 unit per heap row fetched, with no page costs or caching; only two
// plans are compared, an Index Scan on product_id (filtering account_id) and a BitmapAnd of both indexes; sampling
// error is ignored, so the measured degree equals `tied` and the per-column frequencies are exact.

export interface PgstatsSetup { deps: boolean; tied: number; mismatch: boolean }

export const PGSTATS_ROWS = 1_000_000
export const PGSTATS_ACCOUNT_ROWS = 100_000
export const PGSTATS_PRODUCT_ROWS = 5_000
export const PGSTATS_TARGET = 100
/** analyze.c: minrows = 300 * attstattarget. */
export const PGSTATS_SAMPLE = 300 * PGSTATS_TARGET
/** This example's: cpu_index_tuple_cost 0.005 + cpu_operator_cost 0.0025 per index entry. */
export const PGSTATS_PER_ENTRY = 0.0075
/** This example's: one cost unit per heap row fetched. */
export const PGSTATS_PER_HEAP_ROW = 1

export function pgstatsParams(params: Params): PgstatsSetup {
  return {
    deps: Boolean(p(params, 'deps', false)),
    tied: Number(p(params, 'tied', 100)),
    mismatch: Boolean(p(params, 'mismatch', false)),
  }
}

const round = (n: number) => Math.round(n * 100) / 100

export function pgstatsOutcome(s: PgstatsSetup) {
  const f = s.tied / 100
  const pa = PGSTATS_ACCOUNT_ROWS / PGSTATS_ROWS
  const pp = PGSTATS_PRODUCT_ROWS / PGSTATS_ROWS
  // clausesel.c: no extended statistic, so the two selectivities are multiplied
  const independent = Math.round(PGSTATS_ROWS * pa * pp)
  // dependencies.c: P(a,b) = f * Min(P(a), P(b)) + (1-f) * P(a) * P(b); compatible values assumed
  const withDeps = Math.round(PGSTATS_ROWS * (f * Math.min(pa, pp) + (1 - f) * pa * pp))
  const estimated = s.deps ? withDeps : independent
  // product 7's rows: tied rows all in account 42, the rest spread evenly over the 10 accounts
  const spread = Math.round((1 - f) * PGSTATS_PRODUCT_ROWS * pa)
  const actual = s.mismatch ? spread : Math.round(f * PGSTATS_PRODUCT_ROWS) + spread
  // choose_bitmap_and, reduced: add the account index if the heap rows it saves cost more than reading it
  const indexScanCost = PGSTATS_PRODUCT_ROWS * PGSTATS_PER_ENTRY + PGSTATS_PRODUCT_ROWS * PGSTATS_PER_HEAP_ROW
  const bitmapCost = (PGSTATS_PRODUCT_ROWS + PGSTATS_ACCOUNT_ROWS) * PGSTATS_PER_ENTRY + estimated * PGSTATS_PER_HEAP_ROW
  const bitmap = bitmapCost < indexScanCost
  const entries = bitmap ? PGSTATS_PRODUCT_ROWS + PGSTATS_ACCOUNT_ROWS : PGSTATS_PRODUCT_ROWS
  // an Index Scan fetches every product 7 row and filters account_id; a BitmapAnd fetches only rows in both bitmaps
  const heap = bitmap ? actual : PGSTATS_PRODUCT_ROWS
  const work = round(entries * PGSTATS_PER_ENTRY + heap * PGSTATS_PER_HEAP_ROW)
  const otherEntries = bitmap ? PGSTATS_PRODUCT_ROWS : PGSTATS_PRODUCT_ROWS + PGSTATS_ACCOUNT_ROWS
  const otherWork = round(otherEntries * PGSTATS_PER_ENTRY + (bitmap ? PGSTATS_PRODUCT_ROWS : actual) * PGSTATS_PER_HEAP_ROW)
  let off: string
  if (actual === 0) off = estimated ? `${estimated} rows, none real` : 'exact'
  else if (actual > estimated * 1.05) off = `${Math.round(actual / Math.max(estimated, 1))}x too low`
  else if (actual < estimated * 0.95) off = `${Math.round(estimated / actual)}x too high`
  else off = 'exact'
  return {
    f, pa, pp, independent, withDeps, estimated, actual, spread,
    indexScanCost: round(indexScanCost), bitmapCost: round(bitmapCost), bitmap,
    plan: bitmap ? 'BitmapAnd, 2 indexes' : 'Index Scan, product_id',
    entries, heap, work, otherWork, better: work <= otherWork, off,
    degree: s.deps ? f.toFixed(2) : 'not collected',
    account: s.mismatch ? 43 : 42,
  }
}

type Step = (ctx: SimContext) => void

function pgstatsSteps(s: PgstatsSetup): Step[] {
  const o = pgstatsOutcome(s)
  const where = `account_id = ${o.account} AND product_id = 7`
  return [
    (ctx) => {
      ctx.emit({ hops: ['stats', 'heap'], color: COLORS.sync, tag: `ANALYZE: ${PGSTATS_SAMPLE} rows`, back: true, backColor: COLORS.sync })
      ctx.log('stats', `ANALYZE features;  sample of ${PGSTATS_SAMPLE} rows (300 x default_statistics_target ${PGSTATS_TARGET})`, 'info')
      ctx.log('stats', 'account_id: 10 values, 0.1 each;  product_id: n_distinct 200', 'info')
      if (s.deps) ctx.log('stats', `features_stats (dependencies): product_id => account_id degree ${o.f.toFixed(6)}`, 'ok')
      else ctx.log('stats', 'no statistics object: nothing links product_id to account_id', 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['app', 'planner'], color: COLORS.request, tag: 'SELECT count(*)' })
      ctx.emit({ hops: ['planner', 'stats'], color: COLORS.sync, tag: 'selectivities?', back: true, backColor: COLORS.sync, backTag: s.deps ? `0.1, 0.005, f ${o.f}` : '0.1 and 0.005', delay: 0.3 })
      ctx.log('app', `SELECT count(*) FROM features WHERE ${where};`, 'info')
      ctx.log('planner', s.deps
        ? `${o.f} x Min(0.1, 0.005) + ${round(1 - o.f)} x 0.1 x 0.005 -> rows=${o.estimated}`
        : `independent: 0.1 x 0.005 x ${PGSTATS_ROWS} -> rows=${o.estimated}`, o.estimated === o.actual ? 'ok' : 'warn')
    },
    (ctx) => {
      ctx.log('planner', `Index Scan on product_id: ${o.indexScanCost} units;  BitmapAnd: ${o.bitmapCost} units`, 'info')
      ctx.log('planner', `chosen: ${o.plan}`, o.better ? 'ok' : 'warn')
      ctx.emit({ hops: ['planner', 'indexes'], color: COLORS.request, tag: o.plan })
    },
    (ctx) => {
      ctx.emit({ hops: ['indexes', 'heap'], color: o.better ? COLORS.hit : COLORS.miss, tag: `${o.entries} entries, ${o.heap} fetches`, back: true, backColor: COLORS.hit, backTag: `count = ${o.actual}` })
      ctx.log('indexes', o.bitmap
        ? `Bitmap Index Scans: ${PGSTATS_PRODUCT_ROWS} + ${PGSTATS_ACCOUNT_ROWS} entries, ANDed`
        : `Index Scan on features_product_id_idx: ${PGSTATS_PRODUCT_ROWS} entries`, 'info')
      ctx.log('heap', o.bitmap
        ? `Bitmap Heap Scan: ${o.heap} rows fetched, all match`
        : `${o.heap} rows fetched, ${PGSTATS_PRODUCT_ROWS - o.actual} removed by Filter: account_id = ${o.account}`, o.heap === o.actual ? 'ok' : 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['planner', 'app'], color: COLORS.hit, tag: `rows=${o.estimated}, actual ${o.actual}` })
      ctx.log('app', `estimated rows=${o.estimated}, actual rows=${o.actual}.00: ${o.off}`, o.off === 'exact' ? 'ok' : 'warn')
      ctx.log('app', `work: ${o.work} units; the other plan would have taken ${o.otherWork}`, o.better ? 'ok' : 'err')
    },
    () => {},
  ]
}

/** One step per cycle: ANALYZE, the estimate, the plan choice, execution, the comparison; then a pause. */
export function pgstatsCycle(round: number, ctx: SimContext) {
  const steps = pgstatsSteps(pgstatsParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function pgstatsStats(ctx: SimContext): Stat[] {
  const s = pgstatsParams(ctx.params)
  const o = pgstatsOutcome(s)
  return [
    { node: 'app', label: 'Actual rows', value: String(o.actual), num: o.actual },
    { node: 'app', label: 'Estimate off by', value: o.off, tone: o.off === 'exact' ? 'good' : 'bad' },
    { node: 'planner', label: 'Estimated rows', value: String(o.estimated), num: o.estimated, tone: o.estimated === o.actual ? 'good' : 'bad' },
    { node: 'planner', label: 'Plan chosen', value: o.plan, tone: o.better ? 'good' : 'bad' },
    { node: 'stats', label: 'Rows sampled', value: String(PGSTATS_SAMPLE), num: PGSTATS_SAMPLE },
    s.deps
      ? { node: 'stats', label: 'Dependency degree', value: o.degree, num: o.f }
      : { node: 'stats', label: 'Dependency degree', value: o.degree, tone: 'neutral' },
    { node: 'indexes', label: 'Index entries read', value: String(o.entries), num: o.entries, tone: o.bitmap && !o.better ? 'bad' : 'neutral' },
    { node: 'heap', label: 'Heap rows fetched', value: String(o.heap), num: o.heap, tone: o.heap > o.actual ? 'bad' : 'good' },
    { node: 'heap', label: 'Work done, units', value: String(o.work), num: o.work, tone: o.better ? 'good' : 'bad' },
  ]
}

export function pgstatsConfig(ctx: SimContext): ConfigFile[] {
  const s = pgstatsParams(ctx.params)
  const o = pgstatsOutcome(s)
  const plan = o.bitmap
    ? [
        `Bitmap Heap Scan on features  (rows=${o.estimated}) (actual rows=${o.actual}.00)`,
        `  Recheck Cond: ((product_id = 7) AND (account_id = ${o.account}))`,
        '  ->  BitmapAnd',
        '        ->  Bitmap Index Scan on features_product_id_idx',
        '        ->  Bitmap Index Scan on features_account_id_idx',
      ]
    : [
        `Index Scan using features_product_id_idx on features  (rows=${o.estimated}) (actual rows=${o.actual}.00)`,
        '  Index Cond: (product_id = 7)',
        `  Filter: (account_id = ${o.account})`,
        `  Rows Removed by Filter: ${PGSTATS_PRODUCT_ROWS - o.actual}`,
      ]
  return [
    {
      node: 'stats',
      path: 'statistics on features',
      text: [
        `default_statistics_target = ${PGSTATS_TARGET}   # sample ${PGSTATS_SAMPLE} rows`,
        s.deps
          ? 'CREATE STATISTICS features_stats (dependencies)\n  ON account_id, product_id FROM features;'
          : '-- no CREATE STATISTICS: columns treated as independent',
        'ANALYZE features;',
        s.deps ? `-- product_id => account_id  degree ${o.f.toFixed(6)}` : '-- pg_stats_ext: (no rows)',
      ].join('\n'),
    },
    { node: 'planner', path: 'EXPLAIN (ANALYZE) trimmed to rows', text: plan.join('\n') },
    {
      node: 'heap',
      path: 'this example',
      text: [
        `features: ${PGSTATS_ROWS} rows, 10 accounts x ${PGSTATS_ACCOUNT_ROWS}, 200 products x ${PGSTATS_PRODUCT_ROWS}`,
        `products tied to one account: ${s.tied}%`,
        `cost sketch: ${PGSTATS_PER_ENTRY} per index entry + ${PGSTATS_PER_HEAP_ROW} per heap row`,
        `Index Scan ${o.indexScanCost} vs BitmapAnd ${o.bitmapCost} (estimated)`,
      ].join('\n'),
    },
  ]
}
