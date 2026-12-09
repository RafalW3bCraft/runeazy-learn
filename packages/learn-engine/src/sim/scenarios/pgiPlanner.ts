import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── From SQL text to a plan: the view is expanded, then the join order is searched ──
//
// PostgreSQL 19 docs 51.1 The Path of a Query, 51.3 The Parser Stage: the parser checks syntax and builds a parse
// tree without catalog lookups; the transformation process resolves tables, functions and types into a query tree.
// 39.2 Views and the Rule System: a view is a table with an ON SELECT DO INSTEAD rule named _RETURN, and the rewriter
// replaces the view's range-table entry with a subquery holding the view's query. 51.5 Planner/Optimizer: below
// geqo_threshold the join sequence is found by a near-exhaustive search that tries joins between relations with a
// join clause first; at or above it, GEQO (chapter 61) chooses the sequences heuristically. 14.3 Controlling the
// Planner with Explicit JOIN Clauses and 19.7: join_collapse_limit (default 8, same as from_collapse_limit) is the
// largest FROM list that explicit JOINs are flattened into; 1 keeps the written order; geqo_threshold defaults to 12
// FROM items and geqo is on; geqo_effort defaults to 5.
// Source, REL_19_STABLE: initsplan.c deconstruct_recurse folds the two sides of a JOIN into one list only when
// left + right <= join_collapse_limit, otherwise it keeps the left side as a separate sub-list (a subproblem planned
// on its own); allpaths.c make_rel_from_joinlist plans each list with geqo() when enable_geqo && levels_needed >=
// geqo_threshold, else with standard_join_search, a dynamic-programming search over 2-item joins, then 3-item joins
// and so on; geqo_main.c gimme_pool_size gives 2^(n+1) clamped to 10 * geqo_effort .. 50 * geqo_effort (50 .. 250 at
// the default), and gimme_number_generations as many generations as the pool size, one new join order each.
//
// The story: a reporting query reads one view, order_report, defined as orders followed by `tables - 1` explicit
// inner JOINs to lookup tables, each joined to orders (a star). The rewriter turns the 1-item query into a
// `tables`-item join. You choose the number of tables, join_collapse_limit and geqo_threshold.
// Simplifications, all this model's: every lookup table joins only to orders, so the search builds only the joins
// that contain orders: 2^(k-1) - 1 join relations from (k - 1) * 2^(k-2) pairs for a k-item problem; GEQO costs pool +
// generations join orders of k - 1 joins each; from_collapse_limit stays at 8 and does not split the view further;
// planning time is 2 microseconds per join pair tried, this model's rate, not a PostgreSQL figure. Which plan wins
// and how fast it runs are not modelled: the model only says whether the best order was guaranteed to be searched.

export interface PgplannerSetup { tables: number; limit: number; threshold: number }

export const PGPLANNER_GEQO_EFFORT = 5
/** This model's planning cost per join pair tried, in milliseconds. */
export const PGPLANNER_MS_PER_PAIR = 0.002
export const PGPLANNER_LOOKUPS = [
  'customers', 'products', 'warehouses', 'carriers', 'regions', 'currencies', 'sales_reps', 'campaigns', 'coupons',
  'tax_rates', 'payment_methods', 'channels', 'suppliers', 'brands', 'categories', 'stores', 'price_lists',
  'shipping_zones', 'returns',
]

export function pgplannerParams(params: Params): PgplannerSetup {
  return {
    tables: Number(p(params, 'tables', 12)),
    limit: Number(p(params, 'limit', 8)),
    threshold: Number(p(params, 'threshold', 12)),
  }
}

/**
 * Sizes of the join problems deconstruct_recurse leaves for a left-deep chain of `tables` explicit inner JOINs,
 * innermost first. Each problem with more than one item is planned on its own.
 */
export function pgplannerProblems(tables: number, limit: number): number[] {
  const problems: number[] = []
  let current = 1
  for (let j = 2; j <= tables; j++) {
    if (current + 1 <= limit) current += 1
    else {
      if (current > 1) problems.push(current)
      current = 2
    }
  }
  if (current > 1) problems.push(current)
  return problems
}

/** GEQO pool size at geqo_effort 5 (geqo_main.c gimme_pool_size). */
export function pgplannerPool(k: number) {
  const size = 2 ** (k + 1)
  return Math.min(50 * PGPLANNER_GEQO_EFFORT, Math.max(10 * PGPLANNER_GEQO_EFFORT, size))
}

export function pgplannerOutcome(s: PgplannerSetup) {
  const problems = pgplannerProblems(s.tables, s.limit)
  let pairs = 0
  let joinRels = 0
  let geqoOrders = 0
  let geqoProblems = 0
  for (const k of problems) {
    if (k >= s.threshold) {
      const orders = 2 * pgplannerPool(k)
      geqoOrders += orders
      geqoProblems += 1
      pairs += orders * (k - 1)
    } else {
      pairs += (k - 1) * 2 ** (k - 2)
      joinRels += 2 ** (k - 1) - 1
    }
  }
  const largest = Math.max(0, ...problems)
  const written = problems.length > 0 && largest === 2 && problems.length === s.tables - 1 && s.tables > 2
  const search = problems.length === 0 ? 'none: one table'
    : written ? 'written order'
      : geqoProblems === problems.length ? 'GEQO'
        : geqoProblems ? 'exhaustive + GEQO' : 'exhaustive'
  const guaranteed = problems.length === 0 ? 'yes: nothing to order'
    : geqoProblems ? 'no: GEQO is a heuristic'
      : written ? 'no: the written order'
        : problems.length === 1 ? 'yes: every order searched' : 'only inside each problem'
  const counts = new Map<number, number>()
  for (const k of problems) counts.set(k, (counts.get(k) ?? 0) + 1)
  const joined = problems.length > 3 && counts.size === 1 ? `${problems.length} x ${largest}` : problems.join(' + ')
  const shape = joined.length <= 24 ? joined : `${problems.length} problems, max ${largest}`
  const planningMs = Math.round(pairs * PGPLANNER_MS_PER_PAIR * 1000) / 1000
  return {
    problems, shape, largest, pairs, joinRels, geqoOrders, geqoProblems, search, guaranteed, planningMs,
    split: problems.length > 1 && !written,
    joins: s.tables - 1,
  }
}

export function pgplannerMs(ms: number) {
  if (ms < 10) return `${ms.toFixed(2)} ms`
  if (ms < 100) return `${ms.toFixed(1)} ms`
  return `${Math.round(ms)} ms`
}

type Step = (ctx: SimContext) => void

function pgplannerSteps(s: PgplannerSetup): Step[] {
  const o = pgplannerOutcome(s)
  return [
    (ctx) => {
      ctx.emit({ hops: ['app', 'parser'], color: COLORS.request, tag: 'SELECT ... FROM order_report' })
      ctx.log('app', "EXPLAIN (SUMMARY) SELECT * FROM order_report WHERE order_id = 42;", 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['parser', 'rewriter'], color: COLORS.request, tag: 'query tree: 1 FROM item' })
      ctx.log('parser', 'gram.y: syntax OK, raw parse tree with 1 RangeVar (order_report)', 'info')
      ctx.log('parser', 'analysis: order_report resolved in the catalog: a view', 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['rewriter', 'planner'], color: COLORS.request, tag: `view expanded: ${s.tables} tables` })
      ctx.log('rewriter', `rule _RETURN on order_report: subquery with orders and ${s.tables - 1} JOINs`, 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['rewriter', 'planner'], color: COLORS.sync, tag: `join problems ${o.shape}` })
      if (o.split) ctx.log('planner', `join_collapse_limit ${s.limit}: the JOIN list is cut into problems of ${o.shape} items`, 'warn')
      else if (o.search === 'written order') ctx.log('planner', 'join_collapse_limit 1: the JOINs are kept in their written order', 'warn')
      else ctx.log('planner', `one join problem of ${o.largest} items`, 'info')
      for (const k of o.problems.slice(0, 3)) {
        if (k >= s.threshold) ctx.log('planner', `${k} items >= geqo_threshold ${s.threshold}: GEQO, pool ${pgplannerPool(k)}, ${2 * pgplannerPool(k)} join orders costed`, 'warn')
        else if (k > 2) ctx.log('planner', `${k} items < geqo_threshold ${s.threshold}: dynamic programming, ${2 ** (k - 1) - 1} join relations`, 'info')
      }
      ctx.log('planner', `${o.pairs} join pairs tried, about ${pgplannerMs(o.planningMs)} in this model`, o.planningMs > 100 ? 'err' : 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['planner', 'executor'], color: o.guaranteed.startsWith('yes') ? COLORS.hit : COLORS.miss, tag: `plan: ${o.joins} joins` })
      ctx.log('executor', `plan with ${o.joins} join nodes; best order guaranteed: ${o.guaranteed}`, o.guaranteed.startsWith('yes') ? 'ok' : 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['executor', 'app'], color: COLORS.hit, tag: 'rows' })
      ctx.log('app', `Planning Time: ${pgplannerMs(o.planningMs)}  (this model)`, o.planningMs > 100 ? 'err' : 'ok')
    },
    () => {},
  ]
}

/** One stage of the query's path per cycle, then a pause before it repeats. */
export function pgplannerCycle(round: number, ctx: SimContext) {
  const steps = pgplannerSteps(pgplannerParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.4
}

export function pgplannerStats(ctx: SimContext): Stat[] {
  const s = pgplannerParams(ctx.params)
  const o = pgplannerOutcome(s)
  const slow = o.planningMs > 100
  return [
    { node: 'app', label: 'Planning time, this model', value: pgplannerMs(o.planningMs), num: o.planningMs, tone: slow ? 'bad' : 'neutral', failure: o.planningMs > 1000 ? 'Planning takes over a second' : undefined },
    { node: 'parser', label: 'FROM items written', value: '1 view', num: 1 },
    { node: 'rewriter', label: 'Tables after rewrite', value: String(s.tables), num: s.tables },
    { node: 'planner', label: 'Join search', value: o.search, tone: o.geqoProblems || o.search === 'written order' ? 'bad' : 'neutral' },
    { node: 'planner', label: 'Join problems', value: o.shape || 'none' },
    { node: 'planner', label: 'Join pairs tried', value: String(o.pairs), num: o.pairs, tone: slow ? 'bad' : 'neutral' },
    { node: 'planner', label: 'GEQO join orders', value: String(o.geqoOrders), num: o.geqoOrders },
    { node: 'executor', label: 'Best order guaranteed', value: o.guaranteed, tone: o.guaranteed.startsWith('yes') ? 'good' : 'bad' },
    { node: 'executor', label: 'Joins in the plan', value: String(o.joins), num: o.joins },
  ]
}

export function pgplannerConfig(ctx: SimContext): ConfigFile[] {
  const s = pgplannerParams(ctx.params)
  const o = pgplannerOutcome(s)
  const lookups = PGPLANNER_LOOKUPS.slice(0, s.tables - 1)
  const joins = lookups.map((t) => `  JOIN ${t} USING (${t.replace(/ies$/, 'y').replace(/s$/, '')}_id)`)
  const shown = joins.length <= 6 ? joins : [...joins.slice(0, 4), `  -- ... ${joins.length - 5} more JOINs ...`, joins[joins.length - 1]]
  return [
    {
      node: 'rewriter',
      path: 'CREATE VIEW order_report (this example)',
      text: ['CREATE VIEW order_report AS', 'SELECT orders.*', '  FROM orders', ...shown, ';'].join('\n'),
    },
    {
      node: 'planner',
      path: 'SHOW (session settings)',
      text: [
        `join_collapse_limit = ${s.limit}${s.limit === 8 ? '   # default' : ''}`,
        'from_collapse_limit = 8   # default',
        'geqo = on                 # default',
        `geqo_threshold = ${s.threshold}${s.threshold === 12 ? '      # default' : ''}`,
        'geqo_effort = 5           # default',
        '',
        `join problems: ${o.shape || 'none'}  -> ${o.search}`,
        `join pairs tried: ${o.pairs} (this model)`,
      ].join('\n'),
    },
  ]
}
