import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Types, constraints and JSONB: what the table refuses, what jsonb keeps, what a GIN index can serve ──
//
// PostgreSQL 19 docs 5.5 Constraints: "a check constraint is satisfied if the check expression evaluates to true or
// the null value", so CHECK (amount > 0) lets a NULL amount through and a NOT NULL constraint is needed as well; by
// default two NULLs are not equal for UNIQUE (NULLS NOT DISTINCT changes that); a foreign key only accepts values
// present in the referenced table (a NULL key is not checked). REL_19_STABLE execMain.c (ExecConstraints) tests
// NOT NULL, then CHECK (ExecRelCheck uses ExecCheck: "a NULL result from a constraint expression is not to be
// treated as a failure"); nbtinsert.c reports "duplicate key value violates unique constraint" when the unique
// index entry is inserted; ri_triggers.c checks the foreign key in an AFTER trigger.
// Docs 8.14 JSON Types: json stores an exact copy of the input text (white space, key order and duplicate keys kept;
// processing functions take the last value), jsonb a decomposed binary form without white space, key order or
// duplicate keys ("only the last value is kept"; jsonb_util.c uniqueifyJsonbObject). Docs 9.17: @> and ? exist only
// for jsonb, so on a json column they fail with "operator does not exist". Docs 8.14.4 and jsonb_gin.c: the default
// GIN operator class jsonb_ops supports ?, ?|, ?&, @>, @? and @@ and extracts one index key for each key and each
// value (gin_extract_jsonb); jsonb_path_ops supports only @>, @? and @@ and extracts one hash per value, mixing in
// the keys leading to it (gin_extract_jsonb_path), so its index is usually much smaller. pg_opclass.dat: both
// classes take only jsonb, and json has no GIN operator class at all (indexcmds.c: "operator class ... does not
// accept data type json").
//
// The story, all this example's: an import job inserts 8 orders into `orders`, one INSERT per row in autocommit, so a
// rejected row does not stop the others. 4 rows are good (one of them, A-1002, sends the key "channel" twice);
// 4 are bad: a negative amount, a NULL amount, a repeated order_ref and an unknown customer_id. Every document has
// two keys with string values, so jsonb_ops extracts 4 keys per row and jsonb_path_ops 2. The dashboard runs two
// queries: props @> '{"coupon": "SPRING"}' and props ? 'coupon'. Simplifications: the readout counts index keys as
// extracted per row (GIN stores each distinct key once with a list of rows), whether the planner would choose the
// index for 8 rows is not modelled, and sizes in bytes are left out.

export type PgtypesType = 'json' | 'jsonb'
export type PgtypesRules = 'none' | 'check' | 'notnull' | 'all'
export type PgtypesOpclass = 'jsonb_ops' | 'jsonb_path_ops'
export interface PgtypesSetup { type: PgtypesType; rules: PgtypesRules; opclass: PgtypesOpclass }

interface Row { ref: string; customer: number; amount: number | null; props: string; bad?: 'check' | 'notnull' | 'unique' | 'fk' }

/** This example's import batch. customers holds ids 1 to 3. */
export const PGTYPES_ROWS: Row[] = [
  { ref: 'A-1001', customer: 1, amount: 25, props: '{"channel": "web", "coupon": "SPRING"}' },
  { ref: 'A-1002', customer: 2, amount: 40, props: '{"channel": "web", "coupon": "SPRING", "channel": "app"}' },
  { ref: 'A-1003', customer: 3, amount: 12.5, props: '{"coupon": "SPRING", "channel": "app"}' },
  { ref: 'A-1004', customer: 1, amount: 8, props: '{"channel": "web", "coupon": "NONE"}' },
  { ref: 'A-1005', customer: 2, amount: -8, props: '{"channel": "app", "coupon": "NONE"}', bad: 'check' },
  { ref: 'A-1006', customer: 3, amount: null, props: '{"channel": "web", "coupon": "SPRING"}', bad: 'notnull' },
  { ref: 'A-1002', customer: 1, amount: 15, props: '{"channel": "web", "coupon": "NONE"}', bad: 'unique' },
  { ref: 'A-1008', customer: 99, amount: 30, props: '{"channel": "app", "coupon": "SPRING"}', bad: 'fk' },
]

const ENFORCED: Record<PgtypesRules, string[]> = {
  none: [],
  check: ['check'],
  notnull: ['check', 'notnull'],
  all: ['check', 'notnull', 'unique', 'fk'],
}

export const PGTYPES_ERRORS: Record<string, string> = {
  check: 'new row for relation "orders" violates check constraint "orders_amount_check"',
  notnull: 'null value in column "amount" of relation "orders" violates not-null constraint',
  unique: 'duplicate key value violates unique constraint "orders_order_ref_key"',
  fk: 'insert or update on table "orders" violates foreign key constraint "orders_customer_id_fkey"',
}

/** Keys per stored document: each has two keys with a string value each. */
const KEYS_PER_ROW: Record<PgtypesOpclass, number> = { jsonb_ops: 4, jsonb_path_ops: 2 }

export function pgtypesParams(params: Params): PgtypesSetup {
  return {
    type: p(params, 'type', 'jsonb') as PgtypesType,
    rules: p(params, 'rules', 'check') as PgtypesRules,
    opclass: p(params, 'opclass', 'jsonb_path_ops') as PgtypesOpclass,
  }
}

export function pgtypesOutcome(s: PgtypesSetup) {
  const on = ENFORCED[s.rules]
  const results = PGTYPES_ROWS.map((row) => ({ row, rejected: Boolean(row.bad && on.includes(row.bad)) }))
  const stored = results.filter((r) => !r.rejected).length
  const rejected = results.length - stored
  const bad = results.filter((r) => r.row.bad && !r.rejected).length
  const nullAmount = results.some((r) => r.row.bad === 'notnull' && !r.rejected) ? 1 : 0
  const orphans = results.filter((r) => r.row.bad === 'fk' && !r.rejected).length
  const duplicates = results.filter((r) => r.row.bad === 'unique' && !r.rejected).length
  const jsonb = s.type === 'jsonb'
  const indexBuilt = jsonb
  const ginKeys = indexBuilt ? stored * KEYS_PER_ROW[s.opclass] : 0
  // @> is served by both classes; ? only by jsonb_ops. On json neither operator exists.
  const served = !jsonb ? 0 : s.opclass === 'jsonb_ops' ? 2 : 1
  const failing = jsonb ? 0 : 2
  return {
    results,
    stored,
    rejected,
    bad,
    nullAmount,
    orphans,
    duplicates,
    indexBuilt,
    ginKeys,
    served,
    failing,
    /** key/value pairs stored for order A-1002, which sent "channel" twice */
    pairs: jsonb ? 2 : 3,
    channel: 'app',
    keyOrder: jsonb ? 'not kept' : 'kept, text as sent',
    stored1002: jsonb ? '{"coupon": "SPRING", "channel": "app"}' : PGTYPES_ROWS[1].props,
    indexError: jsonb ? '' : `operator class "${s.opclass}" does not accept data type json`,
  }
}

type Step = (ctx: SimContext) => void

function amountText(a: number | null) {
  return a === null ? 'NULL' : a.toFixed(2)
}

function pgtypesSteps(s: PgtypesSetup): Step[] {
  const o = pgtypesOutcome(s)
  const on = ENFORCED[s.rules]
  const insert = (from: number, to: number): Step => (ctx) => {
    for (let i = from; i < to; i++) {
      const r = o.results[i]
      const delay = (i - from) * 0.35
      if (r.rejected) {
        ctx.emit({ hops: ['import', 'orders'], color: COLORS.request, tag: `INSERT ${r.row.ref}`, delay, back: true, backColor: COLORS.error, backTag: 'ERROR' })
        ctx.log('import', `${r.row.ref}: ERROR:  ${PGTYPES_ERRORS[r.row.bad!]}`, 'err')
      } else {
        ctx.emit({ hops: ['import', 'orders'], color: COLORS.request, tag: `INSERT ${r.row.ref}`, delay, back: true, backColor: r.row.bad ? COLORS.miss : COLORS.hit, backTag: 'INSERT 0 1' })
        if (on.includes('fk')) ctx.emit({ hops: ['orders', 'customers'], color: COLORS.sync, tag: `customer ${r.row.customer}?`, delay: delay + 0.2 })
        if (o.indexBuilt) ctx.emit({ hops: ['orders', 'gin'], color: COLORS.sync, tag: `${KEYS_PER_ROW[s.opclass]} keys`, delay: delay + 0.3 })
        const note = r.row.bad === 'notnull' ? '  (amount NULL: CHECK (amount > 0) is NULL, so it passes)'
          : r.row.bad === 'check' ? '  (amount -8.00 stored: no CHECK)'
          : r.row.bad === 'unique' ? '  (second A-1002 stored: no UNIQUE)'
          : r.row.bad === 'fk' ? '  (customer 99 does not exist: no FOREIGN KEY)' : ''
        ctx.log('import', `${r.row.ref}, customer ${r.row.customer}, amount ${amountText(r.row.amount)}: INSERT 0 1${note}`, r.row.bad ? 'warn' : 'ok')
      }
    }
  }
  return [
    (ctx) => {
      ctx.emit({ hops: ['import', 'orders'], color: COLORS.sync, tag: 'CREATE TABLE orders' })
      ctx.emit({ hops: ['orders', 'gin'], color: COLORS.sync, tag: `CREATE INDEX ... ${s.opclass}`, delay: 0.5, ...(o.indexBuilt ? {} : { dropAt: 1, dropTag: 'ERROR' }) })
      ctx.log('orders', `props ${s.type}; constraints: ${on.length ? on.map((c) => c.toUpperCase().replace('NOTNULL', 'NOT NULL').replace('FK', 'FOREIGN KEY')).join(', ') : 'none'}`, 'info')
      if (o.indexBuilt) ctx.log('gin', `CREATE INDEX orders_props_gin ON orders USING gin (props ${s.opclass});`, 'ok')
      else ctx.log('gin', `ERROR:  ${o.indexError}`, 'err')
    },
    insert(0, 4),
    insert(4, 8),
    (ctx) => {
      if (s.type === 'json') {
        ctx.emit({ hops: ['dash', 'orders'], color: COLORS.request, tag: `props @> '{"coupon": ...}'`, back: true, backColor: COLORS.error, backTag: 'ERROR' })
        ctx.emit({ hops: ['dash', 'orders'], color: COLORS.request, tag: "props ? 'coupon'", delay: 0.4, back: true, backColor: COLORS.error, backTag: 'ERROR' })
        ctx.log('dash', 'ERROR:  operator does not exist: json @> unknown', 'err')
        ctx.log('dash', 'ERROR:  operator does not exist: json ? unknown', 'err')
      } else {
        ctx.emit({ hops: ['dash', 'gin'], color: COLORS.request, tag: `props @> '{"coupon": ...}'`, back: true, backColor: COLORS.hit, backTag: 'index' })
        if (s.opclass === 'jsonb_ops') ctx.emit({ hops: ['dash', 'gin'], color: COLORS.request, tag: "props ? 'coupon'", delay: 0.4, back: true, backColor: COLORS.hit, backTag: 'index' })
        else ctx.emit({ hops: ['dash', 'orders'], color: COLORS.request, tag: "props ? 'coupon'", delay: 0.4, back: true, backColor: COLORS.miss, backTag: 'Seq Scan' })
        ctx.log('dash', `props @> '{"coupon": "SPRING"}': the ${s.opclass} index can serve it`, 'ok')
        ctx.log('dash', s.opclass === 'jsonb_ops' ? "props ? 'coupon': jsonb_ops can serve it" : "props ? 'coupon': jsonb_path_ops has no ? operator, so a scan of orders", s.opclass === 'jsonb_ops' ? 'ok' : 'warn')
      }
    },
    (ctx) => {
      ctx.emit({ hops: ['dash', 'orders'], color: COLORS.request, tag: "SELECT props WHERE id = 2", back: true, backColor: COLORS.hit, backTag: `${o.pairs} pairs` })
      ctx.log('orders', `A-1002 props: ${o.stored1002}`, 'info')
      ctx.log('orders', `props ->> 'channel' = '${o.channel}'  (${s.type === 'json' ? 'both pairs kept; the last one counts' : 'only the last value was kept'})`, 'info')
    },
    () => {},
  ]
}

/** One step per cycle: create, insert the good rows, insert the bad rows, query, read A-1002 back; then a pause. */
export function pgtypesCycle(round: number, ctx: SimContext) {
  const steps = pgtypesSteps(pgtypesParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgtypesStats(ctx: SimContext): Stat[] {
  const s = pgtypesParams(ctx.params)
  const o = pgtypesOutcome(s)
  return [
    { node: 'import', label: 'Rows rejected', value: String(o.rejected), num: o.rejected },
    { node: 'orders', label: 'Bad rows accepted', value: String(o.bad), num: o.bad, tone: o.bad ? 'bad' : 'good' },
    { node: 'orders', label: 'Rows stored', value: String(o.stored), num: o.stored },
    { node: 'orders', label: 'Pairs stored for A-1002', value: String(o.pairs), num: o.pairs },
    { node: 'orders', label: 'Key order and spacing', value: o.keyOrder },
    { node: 'customers', label: 'Orders with no customer', value: String(o.orphans), num: o.orphans, tone: o.orphans ? 'bad' : 'good' },
    o.indexBuilt
      ? { node: 'gin', label: 'GIN keys extracted', value: String(o.ginKeys), num: o.ginKeys }
      : { node: 'gin', label: 'GIN keys extracted', value: '0', num: 0, tone: 'bad', failure: 'No GIN operator class for json' },
    { node: 'dash', label: 'Queries the index serves', value: `${o.served} of 2`, num: o.served, tone: o.served === 2 ? 'good' : 'neutral' },
    { node: 'dash', label: 'Queries that fail', value: String(o.failing), num: o.failing, tone: o.failing ? 'bad' : 'good' },
  ]
}

export function pgtypesConfig(ctx: SimContext): ConfigFile[] {
  const s = pgtypesParams(ctx.params)
  const o = pgtypesOutcome(s)
  const on = ENFORCED[s.rules]
  const ddl = [
    'CREATE TABLE orders (',
    '  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,',
    `  order_ref   text${on.includes('unique') ? ' UNIQUE' : ''},`,
    `  customer_id bigint${on.includes('fk') ? ' REFERENCES customers' : ''},`,
    `  amount      numeric${on.includes('notnull') ? ' NOT NULL' : ''}${on.includes('check') ? ' CHECK (amount > 0)' : ''},`,
    `  props       ${s.type} NOT NULL`,
    ');',
    `CREATE INDEX orders_props_gin ON orders USING gin (props ${s.opclass});`,
    o.indexBuilt ? '' : `-- ERROR:  ${o.indexError}`,
  ].filter(Boolean)
  const rows = o.results.map(({ row, rejected }) =>
    `${row.ref}  ${String(row.customer).padEnd(3)}${amountText(row.amount).padStart(7)}  ${rejected ? 'rejected: ' + row.bad : row.bad ? 'stored (bad)' : 'stored'}`)
  return [
    { node: 'orders', path: 'schema.sql', text: ddl.join('\n') },
    { node: 'import', path: 'this example: the 8 INSERTs', text: ['ref     cust amount  result', ...rows].join('\n') },
  ]
}
