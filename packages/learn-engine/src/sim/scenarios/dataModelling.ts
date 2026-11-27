import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Data modelling and denormalisation: the shop's "Your orders" page (a customer's last 10 orders, 3 lines each)
 * read from one of four models. PostgreSQL always holds the normalised source of truth: customers, orders,
 * order_items and products. The page is read from:
 *   normalised  PostgreSQL, one SQL statement joining 4 tables: 1 customer + 10 orders + 30 lines + 30 products
 *               = 71 rows, each an index lookup.
 *   embedded    MongoDB, one document per order with its lines (and a copy of each product's name) inside:
 *               10 documents through the index on {customer_id, placed_at}.
 *   wide        Cassandra, orders_by_customer: partition key customer_id, clustering placed_at DESC: the page is
 *               one partition, 30 rows read in order.
 *   bykey       Cassandra keyed by order_id: the page asks by customer, which is not the key, so the query needs
 *               ALLOW FILTERING and scans every partition: 120,000 rows per page.
 * Each page view on the stage stands for 100 real ones. A store's CPU is real page rate x cost / its cores; the
 * page latency is the network plus cost / (1 - CPU), and above 97% a share of reads time out (5000 ms).
 *
 * A product rename is one UPDATE of products in PostgreSQL. In the normalised model that is all. In the other
 * three the name is also copied into every order that holds the product ("Orders holding each product"): those
 * copies are stale from the commit on. CDC puts a product.renamed event on Kafka; the copy updater reads it and
 * rewrites the copies at 1,500 a second. While the updater (or the read store) is down, events wait and copies
 * stay stale. A page shows a stale name if any of its 30 lines is a stale copy, out of 500,000 order lines.
 */
type Model = 'normalised' | 'embedded' | 'wide' | 'bykey'
type Store = 'pg' | 'mongo' | 'cass'
interface Shape { store: Store; tables: number; rows: number; ms: number; what: string }
const SHAPE: Record<Model, Shape> = {
  normalised: { store: 'pg', tables: 4, rows: 71, ms: 0.5 + 71 * 0.06, what: 'rows' },
  embedded: { store: 'mongo', tables: 1, rows: 10, ms: 0.6 + 10 * 0.05, what: 'documents' },
  wide: { store: 'cass', tables: 1, rows: 30, ms: 0.6 + 30 * 0.01, what: 'rows' },
  bykey: { store: 'cass', tables: 1, rows: 120000, ms: 120000 * 0.004, what: 'rows' },
}
const CORES: Record<Store, number> = { pg: 4, mongo: 4, cass: 12 }
const [REAL, NET, TIMEOUT, LINES, TOTAL, WRITE_RATE, CONSUME, BATCH] = [100, 1.5, 5000, 30, 500000, 1500, 5, 250]
const PRODUCTS = ['Stoneware mug, blue', 'Enamel kettle 1.7 l', 'Linen tea towel', 'Oak chopping board', 'Cast iron pan 26 cm', 'Glass teapot']

interface Ev { epoch: number; product: number; copies: number; store: Store; t: number }
interface Job { ev: Ev; left: number }
interface Page { t: number; ms: number; stale: boolean }
interface S {
  acc: { t: number }
  renameAcc: { t: number }
  consumeAcc: { t: number }
  batchAcc: { t: number }
  model: Model
  epoch: number
  version: number
  kafka: Ev[]
  jobs: Job[]
  stale: Record<'mongo' | 'cass', number>
  pages: Page[]
  writes: { t: number; n: number }[]
  logAt: Record<string, number>
  m: Record<'views' | 'errors' | 'renames' | 'renameFails' | 'storePages', RateMeter>
}

const model = (ctx: SimContext) => p(ctx.params, 'model', 'normalised') as Model
const fmt = (n: number) => Math.round(n).toLocaleString('en-GB')
/** CPU of a store: the real page rate it serves times the cost of one page, over its cores. */
function cpu(s: S, ctx: SimContext, store: Store) {
  const shape = SHAPE[s.model]
  const pages = shape.store === store ? s.m.storePages.rate(ctx.time) * REAL * shape.ms : 0
  const writes = store === 'pg' ? s.m.renames.rate(ctx.time, 30) * 2 : store === SHAPE[s.model].store && s.model !== 'normalised' ? copyRate(s, ctx) * 0.05 : 0
  return (pages + writes) / (CORES[store] * 1000)
}
function copyRate(s: S, ctx: SimContext) {
  s.writes = s.writes.filter((w) => ctx.time - w.t <= 3)
  return s.writes.reduce((a, w) => a + w.n, 0) / 3
}
/** Throttled logging: one line per key every few seconds. */
function logEvery(s: S, ctx: SimContext, key: string, gap: number, node: string, text: string, tone: 'info' | 'ok' | 'warn' | 'err' = 'info') {
  if ((s.logAt[key] ?? -99) > ctx.time - gap) return
  s.logAt[key] = ctx.time
  ctx.log(node, text, tone)
}
const pgTime = (t: number) => `2026-11-17 ${clock(t)}.${String(Math.floor((t % 1) * 1000)).padStart(3, '0')} UTC`

export const dataModelling: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    renameAcc: { t: 0 },
    consumeAcc: { t: 0 },
    batchAcc: { t: 0 },
    model: 'normalised',
    epoch: 0,
    version: 1,
    kafka: [],
    jobs: [],
    stale: { mongo: 0, cass: 0 },
    pages: [],
    writes: [],
    logAt: {},
    m: { views: new RateMeter(), errors: new RateMeter(), renames: new RateMeter(), renameFails: new RateMeter(), storePages: new RateMeter() },
  }),

  tick(s, ctx, dt) {
    const now = model(ctx)
    if (now !== s.model) {
      // A new read model is built fresh from PostgreSQL: no copies are behind, and old events no longer apply.
      Object.assign(s, { model: now, epoch: s.epoch + 1, kafka: [], jobs: [], stale: { mongo: 0, cass: 0 }, pages: [] })
      ctx.log('app', `${clock(ctx.time)} order-page read model switched to ${now}`, 'info')
    }
    const shape = SHAPE[s.model]

    // Page views: GET /account/orders, read from the store of the current model.
    every(s.acc, p(ctx.params, 'rps', 5) * ctx.traffic, dt, () => {
      s.m.views.mark(ctx.time)
      const down = ctx.failed.has(shape.store)
      if (down) {
        s.m.errors.mark(ctx.time)
        ctx.emit({ hops: ['shoppers', 'app', shape.store], color: COLORS.request, speed: 2.5, dropAt: 2, back: false })
        ctx.emit({ hops: ['app', 'shoppers'], color: COLORS.error, speed: 2.5, reply: true, delay: 0.6 })
        logEvery(s, ctx, 'down', 3, 'app', `${clock(ctx.time)} GET /account/orders 503 error=ECONNREFUSED store=${shape.store === 'pg' ? 'postgresql' : shape.store === 'mongo' ? 'mongodb' : 'cassandra'}`, 'err')
        return
      }
      s.m.storePages.mark(ctx.time)
      const u = cpu(s, ctx, shape.store)
      const jitter = 0.9 + 0.2 * ctx.rand()
      let ms: number
      let timedOut = false
      if (u < 0.97) ms = NET + (shape.ms / (1 - u)) * jitter
      else {
        timedOut = ctx.rand() < 1 - 0.97 / u
        ms = timedOut ? TIMEOUT : Math.min(TIMEOUT, NET + shape.ms * 30 * jitter)
      }
      const f = s.model === 'normalised' ? 0 : s.stale[shape.store as 'mongo' | 'cass'] / TOTAL
      const stale = !timedOut && ctx.rand() < 1 - (1 - f) ** LINES
      s.pages.push({ t: ctx.time, ms, stale })
      if (s.pages.length > 60) s.pages.shift()
      if (timedOut) s.m.errors.mark(ctx.time)
      const slow = s.model === 'bykey' || u > 0.85
      ctx.emit({
        hops: ['shoppers', 'app', shape.store],
        color: slow ? COLORS.miss : COLORS.request,
        back: true,
        backColor: timedOut ? COLORS.error : stale ? COLORS.miss : COLORS.hit,
        speed: 2.5,
      })
      if (shape.store === 'pg' && ms > 20) logEvery(s, ctx, 'slow', 2, 'pg', `${pgTime(ctx.time)} [4121] LOG:  duration: ${ms.toFixed(3)} ms  execute <unnamed>: SELECT o.id, o.placed_at, i.qty, p.name ... JOIN order_items i ... JOIN products p ... WHERE o.customer_id = $1`, 'warn')
      if (s.model === 'bykey') logEvery(s, ctx, 'drop', 5, 'cass', `INFO  [ScheduledTasks:1] 2026-11-17 ${clock(ctx.time)},118 MessagingService.java:1278 - READ messages were dropped in last 5000 ms: ${Math.round(s.m.storePages.rate(ctx.time) * REAL * 4)} internal and 0 cross node. Mean internal dropped latency: 5127 ms`, 'err')
      if (stale) logEvery(s, ctx, 'stale', 4, 'app', `${clock(ctx.time)} GET /account/orders 200 ${Math.round(ms)}ms stale_product_name=true`, 'warn')
      else logEvery(s, ctx, 'page', 6, 'app', `${clock(ctx.time)} GET /account/orders ${timedOut ? '504' : '200'} ${Math.round(ms)}ms queries=1 tables=${shape.tables} ${shape.what}=${shape.rows}`, timedOut ? 'err' : 'ok')
    })

    // Product renames from the merchant's catalogue tool: one UPDATE in PostgreSQL.
    every(s.renameAcc, p(ctx.params, 'renames', 6) / 60, dt, () => {
      const product = 40 + Math.floor(ctx.rand() * PRODUCTS.length)
      ctx.emit({ hops: ['merchant', 'app', 'pg'], color: COLORS.write, speed: 2.5, dropAt: ctx.failed.has('pg') ? 2 : undefined, meta: { kind: 'rename', product, epoch: s.epoch } })
    })

    // The copy updater reads product.renamed events from Kafka, a few a second.
    if (!ctx.failed.has('updater') && s.kafka.length) {
      every(s.consumeAcc, CONSUME, dt, () => {
        const ev = s.kafka.shift()
        if (ev) ctx.emit({ hops: ['kafka', 'updater'], color: COLORS.sync, speed: 2.5, meta: { kind: 'consume', ev } })
      })
    } else s.consumeAcc.t = 0

    // ... and rewrites the copies, 1,500 a second, in batches of 250.
    const job = s.jobs[0]
    if (job && !ctx.failed.has('updater') && !ctx.failed.has(job.ev.store)) {
      let budget = WRITE_RATE * dt
      let written = 0
      while (budget > 0 && s.jobs.length) {
        const j = s.jobs[0]
        const n = Math.min(budget, j.left)
        j.left -= n
        budget -= n
        written += n
        const key = j.ev.store as 'mongo' | 'cass'
        s.stale[key] = Math.max(0, s.stale[key] - n)
        if (j.left <= 0.001) {
          s.jobs.shift()
          ctx.log('updater', `${clock(ctx.time)} copy-updater product ${j.ev.product}: ${fmt(j.ev.copies)} copies rewritten in ${num(ctx.time - j.ev.t)} s since the rename`, 'ok')
        }
      }
      s.writes.push({ t: ctx.time, n: written })
      every(s.batchAcc, WRITE_RATE / BATCH, dt, () => ctx.emit({ hops: ['updater', job.ev.store], color: COLORS.write, speed: 2.5 }))
    } else s.batchAcc.t = 0
  },

  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta
    if (!m) return
    if (m.kind === 'rename') {
      s.m.renames.mark(ctx.time)
      if (dropped) {
        s.m.renameFails.mark(ctx.time)
        ctx.emit({ hops: ['app', 'merchant'], color: COLORS.error, speed: 2.5, reply: true })
        return
      }
      s.version++
      const product = m.product as number
      const name = PRODUCTS[product - 40]
      ctx.log('pg', `${pgTime(ctx.time)} [4188] LOG:  duration: 0.412 ms  statement: UPDATE products SET name = '${name} (v${s.version})' WHERE id = ${product}`, 'info')
      ctx.emit({ hops: ['pg', 'app', 'merchant'], color: COLORS.hit, speed: 2.5, reply: true })
      if (s.model === 'normalised' || m.epoch !== s.epoch) return
      const store = SHAPE[s.model].store
      const copies = p(ctx.params, 'fan', 1000)
      s.stale[store as 'mongo' | 'cass'] += copies
      ctx.emit({ hops: ['pg', 'kafka'], color: COLORS.sync, speed: 2.5, meta: { kind: 'event', ev: { epoch: s.epoch, product, copies, store, t: ctx.time } } })
    } else if (m.kind === 'event') {
      const ev = m.ev as Ev
      if (ev.epoch === s.epoch) s.kafka.push(ev)
    } else if (m.kind === 'consume') {
      const ev = m.ev as Ev
      if (ev.epoch !== s.epoch) return
      if (ctx.failed.has('updater')) return void s.kafka.unshift(ev)
      s.jobs.push({ ev, left: ev.copies })
      ctx.log('updater', `${clock(ctx.time)} copy-updater product.renamed id=${ev.product}: ${fmt(ev.copies)} copies to rewrite in ${ev.store === 'mongo' ? 'shop.orders' : 'shop.orders_by_customer'} (${Math.ceil(ev.copies / BATCH)} batches)`, 'info')
    }
  },

  stats(s, ctx) {
    const shape = SHAPE[s.model]
    s.pages = s.pages.filter((x) => ctx.time - x.t <= 6)
    const recent = s.pages.slice(-20)
    const lat = recent.length ? recent.reduce((a, x) => a + x.ms, 0) / recent.length : 0
    const staleShare = s.pages.length ? Math.round((100 * s.pages.filter((x) => x.stale).length) / s.pages.length) : 0
    const rate = (k: keyof S['m']) => s.m[k].rate(ctx.time)
    /** Renames are rare: counted over the last 30 s. */
    const perMin = (k: 'renames' | 'renameFails') => s.m[k].rate(ctx.time, 30) * 60
    const perSec = (node: string, label: string, n: number, bad = false): Stat => ({ node, label, value: num(n), num: n, tone: bad && n > 0 ? 'bad' : undefined })
    const count = (node: string, label: string, n: number, bad = false): Stat => ({ node, label, value: fmt(n), num: Math.round(n), tone: bad ? 'bad' : undefined })
    const cpuStat = (store: Store): Stat => {
      const u = Math.min(1, cpu(s, ctx, store))
      return { node: store, label: 'CPU', value: `${Math.round(u * 100)}%`, num: Math.round(u * 100), tone: u > 0.85 ? 'bad' : undefined }
    }
    const rowsPerSec = (store: Store) => (shape.store === store ? rate('storePages') * shape.rows : 0)
    const copiesPer = s.model === 'normalised' ? 0 : p(ctx.params, 'fan', 1000)
    return [
      perSec('shoppers', 'Page views / s', rate('views')),
      { node: 'app', label: 'Page latency', value: recent.length ? `${num(lat, lat < 100 ? 1 : 0)} ms` : '–', num: Math.round(lat * 10) / 10, tone: lat > 50 ? 'bad' : lat < 6 ? 'good' : undefined },
      count('app', 'Tables per page', shape.tables),
      count('app', 'Rows read per page', shape.rows, s.model === 'bykey'),
      perSec('app', 'Errors / s', rate('errors'), true),
      { node: 'app', label: 'Stale names shown', value: s.pages.length ? `${staleShare}%` : '–', num: staleShare, tone: staleShare > 0 ? 'bad' : 'good' },
      { node: 'merchant', label: 'Renames / min', value: num(perMin('renames')), num: perMin('renames') },
      { node: 'merchant', label: 'Renames failed / min', value: num(perMin('renameFails')), num: perMin('renameFails'), tone: perMin('renameFails') > 0 ? 'bad' : undefined },
      cpuStat('pg'),
      perSec('pg', 'Rows read / s', rowsPerSec('pg')),
      cpuStat('mongo'),
      perSec('mongo', 'Documents read / s', rowsPerSec('mongo')),
      count('mongo', 'Stale copies', s.stale.mongo, s.stale.mongo > 0),
      cpuStat('cass'),
      perSec('cass', 'Rows read / s', rowsPerSec('cass')),
      count('cass', 'Stale copies', s.stale.cass, s.stale.cass > 0),
      count('kafka', 'Events waiting', s.kafka.length, s.kafka.length > 3),
      count('updater', 'Copies per rename', copiesPer),
      perSec('updater', 'Copy writes / s', copyRate(s, ctx)),
    ]
  },

  config(s, ctx): ConfigFile[] {
    const m = s.model
    const fan = p(ctx.params, 'fan', 1000)
    const files: ConfigFile[] = [
      {
        node: 'app',
        path: '/srv/shop/config/order-page.yml',
        text: [
          '# GET /account/orders: the customer\'s last 10 orders, 3 lines each',
          `read_model: ${m}`,
          `store: ${m === 'normalised' ? 'postgresql://orders-db.internal:5432/shop' : m === 'embedded' ? 'mongodb://orders-docs.internal:27017/shop' : 'cassandra://cass-1.internal:9042/shop'}`,
          `query: ${m === 'normalised' ? 'sql/your_orders.sql   # 4 tables, 3 joins' : m === 'embedded' ? 'orders.find({customer_id}).sort({placed_at: -1}).limit(10)' : m === 'wide' ? 'SELECT * FROM orders_by_customer WHERE customer_id = ? LIMIT 30' : 'SELECT * FROM orders WHERE customer_id = ? ALLOW FILTERING'}`,
          'page_size: 10',
          'timeout_ms: 5000',
        ].join('\n'),
      },
      {
        node: 'pg',
        path: '/srv/shop/db/schema.sql',
        text: [
          '-- Source of truth, in third normal form: each fact once.',
          'CREATE TABLE customers (id bigint PRIMARY KEY, name text, email text UNIQUE);',
          'CREATE TABLE products  (id bigint PRIMARY KEY, name text NOT NULL, price_cents int);',
          'CREATE TABLE orders (',
          '  id bigint PRIMARY KEY,',
          '  customer_id bigint NOT NULL REFERENCES customers,',
          '  placed_at timestamptz NOT NULL);',
          'CREATE TABLE order_items (',
          '  order_id bigint REFERENCES orders,',
          '  product_id bigint REFERENCES products,',
          '  qty int, price_cents int,   -- price paid: a fact of the order',
          '  PRIMARY KEY (order_id, product_id));',
          'CREATE INDEX ON orders (customer_id, placed_at DESC);',
        ].join('\n'),
      },
      {
        node: 'cass',
        path: '/srv/shop/db/orders.cql',
        text:
          m === 'bykey'
            ? ['CREATE TABLE shop.orders (', '  order_id bigint, line int,', '  customer_id bigint, placed_at timestamp,', '  product_id bigint, product_name text, qty int,', '  PRIMARY KEY ((order_id), line)', ');', '-- partition key: order_id. The page asks by customer_id.'].join('\n')
            : ['CREATE TABLE shop.orders_by_customer (', '  customer_id bigint, placed_at timestamp,', '  order_id bigint, line int,', '  product_id bigint, product_name text, qty int,', '  PRIMARY KEY ((customer_id), placed_at, order_id, line)', ') WITH CLUSTERING ORDER BY (placed_at DESC, order_id ASC, line ASC);'].join('\n'),
      },
      {
        node: 'mongo',
        path: '/srv/shop/db/order-document.json',
        text: [
          '{ "_id": 7731, "customer_id": 318,',
          '  "placed_at": ISODate("2026-11-02T09:14:00Z"),',
          '  "customer": { "name": "Asha Patel" },          // copy',
          '  "items": [',
          '    { "product_id": 42, "name": "Stoneware mug, blue",  // copy',
          '      "qty": 2, "price_cents": 1200 },              // fact',
          '    { "product_id": 43, "name": "Enamel kettle 1.7 l", "qty": 1, "price_cents": 4200 } ] }',
        ].join('\n'),
      },
      {
        node: 'updater',
        path: '/srv/copy-updater/config.yml',
        text: [
          'source:',
          '  topic: shop.products.renamed      # from Debezium, CDC on products',
          '  group: copy-updater',
          `target: ${m === 'embedded' ? 'mongodb shop.orders (updateMany with arrayFilters)' : m === 'normalised' ? 'none: the normalised model keeps no copies' : 'cassandra shop.orders_by_customer'}`,
          `copies_per_rename: ${m === 'normalised' ? 0 : fan}`,
          `batch_size: ${BATCH}`,
          `max_writes_per_second: ${WRITE_RATE}`,
          'idempotent: true   # SET name = new name: safe to run twice',
        ].join('\n'),
      },
    ]
    return files
  },

  onCommand(s, id, ctx) {
    const shape = SHAPE[s.model]
    const recent = s.pages.slice(-10)
    const ms = recent.length ? recent.reduce((a, x) => a + x.ms, 0) / recent.length : shape.ms
    if (id === 'explain') {
      if (ctx.failed.has('pg')) return void ctx.print('psql: error: connection to server at "orders-db.internal" (10.0.3.21), port 5432 failed: Connection refused', 'err')
      const exec = s.model === 'normalised' ? ms - NET : SHAPE.normalised.ms
      ctx.print(' Limit  (actual rows=30 loops=1)')
      ctx.print('   ->  Nested Loop  (actual rows=30 loops=1)')
      ctx.print('         ->  Nested Loop  (actual rows=30 loops=1)')
      ctx.print('               ->  Index Scan using orders_customer_id_placed_at_idx on orders o  (actual rows=10 loops=1)')
      ctx.print('                     Index Cond: (customer_id = 318)')
      ctx.print('               ->  Index Scan using order_items_pkey on order_items i  (actual rows=3 loops=10)')
      ctx.print('         ->  Index Scan using products_pkey on products p  (actual rows=1 loops=30)')
      ctx.print('   ->  Index Scan using customers_pkey on customers c  (actual rows=1 loops=1)')
      ctx.print(` Planning Time: 0.311 ms`)
      ctx.print(` Execution Time: ${exec.toFixed(3)} ms   (4 tables, 71 rows, 71 index lookups)`, s.model === 'normalised' && exec > 20 ? 'warn' : 'ok')
      if (s.model !== 'normalised') ctx.print(`-- the order page reads ${s.model === 'embedded' ? 'MongoDB' : 'Cassandra'} now; PostgreSQL only takes the writes`, 'info')
    } else if (id === 'cql') {
      if (ctx.failed.has('cass')) return void ctx.print("Connection error: ('Unable to connect to any servers', {'10.0.3.31:9042': ConnectionRefusedError(111, 'Connection refused')})", 'err')
      if (s.model === 'bykey') {
        ctx.print('-- the read model is now shop.orders, keyed by order_id: SELECT * FROM shop.orders WHERE customer_id = 318', 'info')
        ctx.print('InvalidRequest: Error from server: code=2200 [Invalid query] message="Cannot execute this query as it might involve data filtering and thus may have unpredictable performance. If you want to execute this query despite the performance unpredictability, use ALLOW FILTERING"', 'err')
        ctx.print('-- the app adds ALLOW FILTERING: every partition is read to find customer 318: 120,000 rows', 'warn')
        ctx.print("ReadTimeout: Error from server: code=1200 [Coordinator node timed out waiting for replica nodes' responses] message=\"Operation timed out - received only 0 responses.\"", 'err')
        return
      }
      ctx.print(' customer_id | placed_at                | order_id | line | product_name        | qty')
      ctx.print('-------------+--------------------------+----------+------+---------------------+-----')
      ctx.print(' 318         | 2026-11-02 09:14:00+0000 | 7731     | 1    | Stoneware mug, blue | 2')
      ctx.print(' 318         | 2026-11-02 09:14:00+0000 | 7731     | 2    | Enamel kettle 1.7 l | 1')
      ctx.print(' 318         | 2026-10-19 17:40:00+0000 | 7604     | 1    | Linen tea towel     | 4')
      ctx.print('(30 rows)')
      ctx.print(`Tracing: Executing single-partition query on orders_by_customer, partition key 318 · Read 30 live rows and 0 tombstone cells · ${Math.max(0.4, s.model === 'wide' ? ms - NET : SHAPE.wide.ms).toFixed(2)} ms`, 'ok')
      if (s.stale.cass > 0) ctx.print(`-- ${fmt(s.stale.cass)} product_name copies in this table still hold an old name`, 'warn')
    } else if (id === 'mongo') {
      if (ctx.failed.has('mongo')) return void ctx.print('MongoServerSelectionError: connect ECONNREFUSED 10.0.3.41:27017', 'err')
      ctx.print("executionStats: {")
      ctx.print("  executionSuccess: true, nReturned: 10,")
      ctx.print(`  executionTimeMillis: ${Math.round(s.model === 'embedded' ? ms - NET : SHAPE.embedded.ms)},`)
      ctx.print("  totalKeysExamined: 10, totalDocsExamined: 10,")
      ctx.print("  executionStages: { stage: 'LIMIT', inputStage: { stage: 'FETCH',")
      ctx.print("    inputStage: { stage: 'IXSCAN', indexName: 'customer_id_1_placed_at_-1' } } }")
      ctx.print('}', 'ok')
      if (s.stale.mongo > 0) ctx.print(`-- ${fmt(s.stale.mongo)} embedded item names still hold an old name`, 'warn')
    } else if (id === 'lag') {
      const waiting = s.kafka.length
      const lag = waiting + s.jobs.length
      ctx.print('GROUP          TOPIC                   PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG  CONSUMER-ID')
      ctx.print(`copy-updater   shop.products.renamed   0          ${1840 + s.version - lag}            ${1840 + s.version}            ${lag}    ${ctx.failed.has('updater') ? '-' : 'copy-updater-1-7f3a'}`, lag > 3 ? 'warn' : 'ok')
      if (ctx.failed.has('updater')) ctx.print("Consumer group 'copy-updater' has no active members.", 'err')
      const stale = s.stale.mongo + s.stale.cass
      ctx.print(`-- copies still to rewrite: ${fmt(stale)}`, stale > 0 ? 'warn' : 'ok')
    }
  },
}
