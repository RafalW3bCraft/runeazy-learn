import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Unique IDs at scale: shoppers place orders at three order services, and every order needs an id before it is
 * inserted into the orders table, whose primary key is a B-tree.
 *
 * Schemes ("ID scheme"):
 *   counter    every id is one round trip to a MySQL ticket server (REPLACE INTO Tickets64, LAST_INSERT_ID()).
 *   range      a service takes a block of BLOCK ids from the ticket server and hands them out locally; an order
 *              that finds its block empty waits for the next block.
 *   uuid4      122 random bits, made locally.
 *   uuid7      a 48-bit Unix millisecond timestamp, then random bits (RFC 9562), made locally.
 *   snowflake  41 bits of milliseconds since the shop's epoch, a 10-bit machine id, a 12-bit sequence (Twitter's
 *              layout). Same millisecond: sequence + 1; new millisecond: sequence 0; sequence past 4095: wait for
 *              the next millisecond; clock behind the last id: refuse, as Twitter's IdWorker does.
 *
 * The ID clock runs a thousand times slower than real time: one second on the stage is one millisecond in the
 * ids, so what happens inside one millisecond can be seen. A ticket round trip of about 2 s is shown as 2 ms.
 *
 * "Second ticket server" adds Flickr's second MySQL server: one hands out odd numbers, the other even ones, and a
 * service uses whichever is up, in turn. "Clock steps back on server 2" makes chrony step ORDER SERVICE 2's clock
 * back STEP_BACK ms every SKEW_EVERY s. "Machine ids from a copied config" gives servers 1 and 3 the same machine
 * id instead of each holding its own lease in etcd. The orders index is modelled as leaf pages of PAGE keys: a key
 * after every other key is appended at the right edge; a key that lands inside a full page splits it in two.
 * Changing the scheme starts a fresh orders table, so the numbers on the ORDERS DB belong to the scheme in use.
 */
const APPS = ['app1', 'app2', 'app3'] as const
const [BLOCK, PAGE, STEP_BACK, SKEW_EVERY, RENEW, FAST] = [10, 8, 5, 8, 3, 2]
const EPOCH = Date.UTC(2024, 0, 1) // the shop's custom epoch
const START = Date.UTC(2026, 10, 17, 12) // the stage's wall clock at time 0
const START_TICKET = 7101
const KEEP = 1600 // keys kept in the modelled index

type Scheme = 'counter' | 'range' | 'uuid4' | 'uuid7' | 'snowflake'
interface Minted { key: bigint; text: string; app: string; ms?: number; machine?: number; seq?: number }
interface App {
  offset: number
  last: number
  seq: number
  block: { next: number; end: number } | null
  fetching: boolean
  waiting: { t0: number }[]
  waits: { t: number; v: number }[]
  made: RateMeter
  refused: number
  newest: Minted | null
}
interface S {
  acc: { t: number }
  scheme: Scheme
  table: number
  nextTicket: [number, number]
  two: boolean
  turn: number
  skewAt: number
  renewAt: number
  pages: bigint[][]
  keys: number
  max: bigint
  recent: boolean[]
  seen: Set<string>
  dupes: number
  splits: number
  newest: Minted | null
  apps: Record<string, App>
  logAt: Record<string, number>
  m: Record<'orders' | 'failed' | 'inserts' | 'renewals' | 't1' | 't2', RateMeter>
}

const app = (): App => ({ offset: 0, last: -1, seq: 0, block: null, fetching: false, waiting: [], waits: [], made: new RateMeter(), refused: 0, newest: null })
const hex = (ctx: SimContext, n: number) => Array.from({ length: n }, () => Math.floor(ctx.rand() * 16).toString(16)).join('')
const uuidText = (h: string) => `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
const machineOf = (ctx: SimContext, a: string) => (a === 'app3' && p(ctx.params, 'shared', false) ? 1 : APPS.indexOf(a as (typeof APPS)[number]) + 1)
/** The service's own clock, in milliseconds since the Unix epoch, on the slowed-down ID clock. */
const nowMs = (s: S, ctx: SimContext, a: string) => START + Math.floor(ctx.time) + s.apps[a].offset
const ticketsUp = (s: S, ctx: SimContext) => (['ticket', 'ticket2'] as const).filter((t) => (t === 'ticket' || s.two) && !ctx.failed.has(t))
function logEvery(s: S, ctx: SimContext, node: string, gap: number, text: string, tone: 'info' | 'ok' | 'warn' | 'err' = 'info') {
  if (ctx.time < (s.logAt[node] ?? -1)) return
  s.logAt[node] = ctx.time + gap
  ctx.log(node, text, tone)
}
const pgTime = (t: number) => `2026-11-17 ${clock(t)}.${String(Math.floor((t % 1) * 1000)).padStart(3, '0')} UTC`

/** Hand out the next ticket from one of the ticket servers that are up, in turn (odd on one, even on the other). */
function ticketTarget(s: S, ctx: SimContext) {
  const up = ticketsUp(s, ctx)
  if (!up.length) return null
  return up[s.turn++ % up.length]
}
function takeTicket(s: S, server: string) {
  const i = server === 'ticket' ? 0 : 1
  const n = s.nextTicket[i]
  s.nextTicket[i] += s.two ? 2 : 1
  return n
}

/** Make an id locally, or say why not: the clock went backwards, or the sequence is used up for this millisecond. */
function mintLocal(s: S, ctx: SimContext, a: string): Minted | 'clock' | 'wait' {
  const st = s.apps[a]
  if (s.scheme === 'uuid4') {
    const h = hex(ctx, 32).split('')
    h[12] = '4'
    h[16] = '89ab'[Math.floor(ctx.rand() * 4)]
    const t = h.join('')
    return { key: BigInt('0x' + t), text: uuidText(t), app: a }
  }
  const ms = nowMs(s, ctx, a)
  if (s.scheme === 'uuid7') {
    const t = ms.toString(16).padStart(12, '0') + '7' + hex(ctx, 3) + '89ab'[Math.floor(ctx.rand() * 4)] + hex(ctx, 15)
    return { key: BigInt('0x' + t), text: uuidText(t), app: a, ms }
  }
  // Snowflake, as in Twitter's IdWorker.nextId().
  if (ms < st.last) return 'clock'
  if (ms === st.last) {
    st.seq = (st.seq + 1) & 4095
    if (st.seq === 0) return 'wait'
  } else st.seq = 0
  st.last = ms
  const machine = machineOf(ctx, a)
  const key = (BigInt(ms - EPOCH) << 22n) | (BigInt(machine) << 12n) | BigInt(st.seq)
  return { key, text: key.toString(), app: a, ms, machine, seq: st.seq }
}
function fromNumber(n: number, a: string): Minted {
  return { key: BigInt(n), text: String(n), app: a }
}

function reply(s: S, ctx: SimContext, a: string, ok: boolean) {
  if (!ok) s.m.failed.mark(ctx.time)
  ctx.emit({ hops: [a, 'shoppers'], color: ok ? COLORS.hit : COLORS.error, speed: FAST, reply: true, meta: { kind: ok ? 'done' : 'failed' } })
}
function refuse(s: S, ctx: SimContext, a: string) {
  s.apps[a].refused++
  reply(s, ctx, a, false)
}
/** The order has its id: record the wait, and insert it. */
function insert(s: S, ctx: SimContext, a: string, id: Minted, t0: number) {
  const st = s.apps[a]
  st.waits = [...st.waits.slice(-11), { t: ctx.time, v: ctx.time - t0 }]
  st.made.mark(ctx.time)
  st.newest = id
  ctx.emit({ hops: [a, 'orders'], color: COLORS.write, speed: FAST, back: true, backColor: COLORS.hit, meta: { kind: 'insert', id, table: s.table } })
}
/** Give the orders waiting at a service ids from its block; ask for a new block when it runs out. */
function drain(s: S, ctx: SimContext, a: string) {
  const st = s.apps[a]
  while (st.waiting.length && st.block && st.block.next <= st.block.end) insert(s, ctx, a, fromNumber(st.block.next++, a), st.waiting.shift()!.t0)
  if (st.block && st.block.next > st.block.end) st.block = null
  if (!st.waiting.length || st.fetching) return
  const target = ticketTarget(s, ctx)
  if (!target) {
    for (const _ of st.waiting.splice(0)) refuse(s, ctx, a)
    logEvery(s, ctx, a, 2, `{"level":50,"msg":"no id block: connect ECONNREFUSED tickets1:3306"}`, 'err')
    return
  }
  st.fetching = true
  ctx.emit({ hops: [a, target], color: COLORS.miss, speed: FAST, back: true, backColor: COLORS.miss, meta: { kind: 'block', app: a, server: target, table: s.table } })
}

/** The B-tree's leaf pages: append at the right edge, or insert inside a page and split it when it is full. */
function addKey(s: S, key: bigint) {
  if (!s.pages.length) return void ((s.pages = [[key]]), (s.keys = 1))
  let lo = 0
  let hi = s.pages.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (s.pages[mid][0] <= key) lo = mid
    else hi = mid - 1
  }
  const page = s.pages[lo]
  let at = page.length
  while (at > 0 && page[at - 1] > key) at--
  page.splice(at, 0, key)
  s.keys++
  while (s.keys > KEEP && s.pages.length > 2) s.keys -= s.pages.shift()!.length
  if (page.length <= PAGE) return false
  // The rightmost page is full: a new page starts, and the old one keeps one slot free for a late arrival, as
  // PostgreSQL's leaf fillfactor of 90 does (the sequential-insert fast path).
  if (page === s.pages[s.pages.length - 1]) return void s.pages.push(page.splice(PAGE - 1))
  // Anywhere else a full page splits in two, and both halves are left half empty.
  s.pages.splice(s.pages.indexOf(page) + 1, 0, page.splice(page.length >> 1))
  return true
}

function fresh(s: S, scheme: Scheme) {
  Object.assign(s, { scheme, table: s.table + 1, pages: [], keys: 0, max: -1n, recent: [], seen: new Set(), dupes: 0, splits: 0, newest: null })
  for (const st of Object.values(s.apps)) Object.assign(st, { block: null, fetching: false, waits: [], newest: null })
}

export const uniqueIds: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    scheme: 'counter',
    table: 0,
    nextTicket: [START_TICKET, START_TICKET + 1],
    two: false,
    turn: 0,
    skewAt: SKEW_EVERY,
    renewAt: 0,
    pages: [],
    keys: 0,
    max: -1n,
    recent: [],
    seen: new Set(),
    dupes: 0,
    splits: 0,
    newest: null,
    apps: Object.fromEntries(APPS.map((a) => [a, app()])),
    logAt: {},
    m: { orders: new RateMeter(), failed: new RateMeter(), inserts: new RateMeter(), renewals: new RateMeter(), t1: new RateMeter(), t2: new RateMeter() },
  }),

  tick(s, ctx, dt) {
    const scheme = p(ctx.params, 'scheme', 'counter') as Scheme
    if (scheme !== s.scheme) fresh(s, scheme)
    const two = p(ctx.params, 'ticket2', false)
    if (two !== s.two) {
      // Flickr's set-up: auto-increment-increment = 2, one server on odd numbers, the other on even ones.
      const top = Math.max(...s.nextTicket)
      s.two = two
      s.nextTicket = two ? [top % 2 ? top : top + 1, top % 2 ? top + 1 : top] : [top, top + 1]
      ctx.log('ticket', two ? '[Note] auto_increment_increment=2, auto_increment_offset=1' : '[Note] auto_increment_increment=1, auto_increment_offset=1')
    }
    // chrony steps ORDER SERVICE 2's clock back now and then.
    if (p(ctx.params, 'skew', false)) {
      if (ctx.time >= s.skewAt) {
        s.skewAt = ctx.time + SKEW_EVERY
        s.apps.app2.offset -= STEP_BACK
        ctx.log('app2', `chronyd[612]: System clock was stepped by -0.00${STEP_BACK}000 seconds`, 'warn')
      }
    } else s.skewAt = ctx.time + SKEW_EVERY
    // Each service keeps its etcd lease on its machine id alive.
    if (s.scheme === 'snowflake' && !p(ctx.params, 'shared', false) && ctx.time >= s.renewAt) {
      s.renewAt = ctx.time + RENEW
      APPS.forEach((a, i) => ctx.emit({ hops: [a, 'etcd'], color: COLORS.sync, speed: FAST, back: true, backColor: COLORS.sync, delay: i * 0.4, meta: { kind: 'renew' } }))
    }
    every(s.acc, p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => {
      const a = APPS[Math.floor(ctx.rand() * APPS.length)]
      s.m.orders.mark(ctx.time)
      ctx.emit({ hops: ['shoppers', a], color: COLORS.request, speed: FAST, meta: { kind: 'order' } })
    })
    // Orders that waited for the next millisecond (a used-up sequence) try again.
    for (const a of APPS) {
      const st = s.apps[a]
      if (s.scheme === 'snowflake' && st.waiting.length && nowMs(s, ctx, a) > st.last) {
        const w = st.waiting.shift()!
        const id = mintLocal(s, ctx, a)
        if (typeof id === 'object') insert(s, ctx, a, id, w.t0)
        else st.waiting.unshift(w)
      }
    }
  },

  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta ?? {}
    if (m.kind === 'order') {
      const a = trip.hops[1]
      if (s.scheme === 'counter') {
        const target = ticketTarget(s, ctx)
        if (!target) {
          logEvery(s, ctx, a, 2, '{"level":50,"msg":"cannot get an order id: connect ECONNREFUSED tickets1:3306"}', 'err')
          return refuse(s, ctx, a)
        }
        ctx.emit({ hops: [a, target], color: COLORS.request, speed: FAST, back: true, backColor: COLORS.hit, meta: { kind: 'ticket', app: a, server: target, t0: ctx.time, table: s.table } })
      } else if (s.scheme === 'range') {
        s.apps[a].waiting.push({ t0: ctx.time })
        drain(s, ctx, a)
      } else {
        const id = mintLocal(s, ctx, a)
        if (id === 'clock') {
          const behind = s.apps[a].last - nowMs(s, ctx, a)
          logEvery(s, ctx, a, 1, `{"level":50,"msg":"Clock moved backwards.  Refusing to generate id for ${behind} milliseconds"}`, 'err')
          return refuse(s, ctx, a)
        }
        if (id === 'wait') return void s.apps[a].waiting.push({ t0: ctx.time })
        insert(s, ctx, a, id, ctx.time)
      }
    } else if ((m.kind === 'ticket' || m.kind === 'block') && !dropped) {
      // REPLACE INTO Tickets64 (stub) VALUES ('a'); SELECT LAST_INSERT_ID();
      const server = m.server as string
      if (ctx.failed.has(server)) return void (trip.back = false)
      const n = takeTicket(s, server)
      s.m[server === 'ticket' ? 't1' : 't2'].mark(ctx.time)
      m.n = n
      logEvery(s, ctx, server, 1.5, `${pgTime(ctx.time).replace(' UTC', '')}  ${m.kind === 'block' ? 31 : 27} Query\tREPLACE INTO Tickets64 (stub) VALUES ('a') /* LAST_INSERT_ID() = ${n} */`)
    } else if (m.kind === 'renew' && !dropped) s.m.renewals.mark(ctx.time)
    else if (m.kind === 'insert') {
      const id = m.id as Minted
      if (m.table !== s.table) return
      const k = id.key.toString()
      s.m.inserts.mark(ctx.time)
      if (s.seen.has(k)) {
        s.dupes++
        trip.backColor = COLORS.error
        m.dup = true
        ctx.log('orders', `${pgTime(ctx.time)} [4121] ERROR:  duplicate key value violates unique constraint "orders_pkey"`, 'err')
        ctx.log('orders', `${pgTime(ctx.time)} [4121] DETAIL:  Key (id)=(${id.text}) already exists.`, 'err')
        return
      }
      s.seen.add(k)
      if (s.seen.size > 4000) s.seen.delete(s.seen.values().next().value!)
      s.recent = [...s.recent.slice(-39), id.key < s.max]
      if (id.key > s.max) s.max = id.key
      if (addKey(s, id.key)) s.splits++
      s.newest = id
      logEvery(s, ctx, 'orders', 2, `${pgTime(ctx.time)} [4121] LOG:  duration: 0.4${Math.floor(ctx.rand() * 9)} ms  statement: INSERT INTO orders (id, ...) VALUES ('${id.text}', ...)`)
    }
  },

  onReturn(s, trip, ctx) {
    const m = trip.meta ?? {}
    if (m.kind === 'insert') return reply(s, ctx, trip.hops[0], !m.dup)
    if (m.table !== s.table || m.n === undefined) return
    const a = m.app as string
    if (m.kind === 'ticket') insert(s, ctx, a, fromNumber(m.n as number, a), m.t0 as number)
    else if (m.kind === 'block') {
      const st = s.apps[a]
      st.fetching = false
      st.block = { next: (m.n as number) * BLOCK, end: (m.n as number) * BLOCK + BLOCK - 1 }
      ctx.log(a, `{"level":30,"msg":"new id block ${st.block.next}-${st.block.end} from ${m.server === 'ticket' ? 'tickets1' : 'tickets2'}"}`, 'ok')
      drain(s, ctx, a)
    }
  },

  stats(s, ctx) {
    const rate = (k: keyof S['m']) => s.m[k].rate(ctx.time)
    const perSec = (node: string, label: string, n: number, bad = false): Stat => ({ node, label, value: num(n), num: n, tone: bad && n > 0 ? 'bad' : undefined })
    /** The mean wait for an id over the ids of the last 15 s: a dash when the service made none. */
    const ms = (node: string, all: { t: number; v: number }[]): Stat => {
      const waits = all.filter((w) => ctx.time - w.t <= 15).map((w) => w.v)
      const v = waits.length ? waits.reduce((x, y) => x + y, 0) / waits.length : 0
      return { node, label: 'ID wait', value: waits.length ? `${num(v, 2)} ms` : '–', num: v }
    }
    const ooo = s.recent.length ? Math.round((100 * s.recent.filter(Boolean).length) / s.recent.length) : 0
    // How full the leaf pages are, leaving out the rightmost one, which is still filling.
    const done = s.pages.length - 1
    const fill = done > 0 ? Math.round((100 * (s.keys - s.pages[done].length)) / (done * PAGE)) : 0
    const snow = s.scheme === 'snowflake'
    const leases = snow && !p(ctx.params, 'shared', false) ? 3 : 0
    const ticket = (node: string, k: 't1' | 't2', i: number): Stat[] => [
      perSec(node, 'Tickets / s', rate(k)),
      { node, label: 'Next ticket', value: String(s.nextTicket[i]), num: s.nextTicket[i] },
    ]
    return [
      perSec('shoppers', 'Orders / s', rate('orders')),
      perSec('shoppers', 'Failed / s', rate('failed'), true),
      ...APPS.flatMap((a): Stat[] => {
        const st = s.apps[a]
        return [
          perSec(a, 'IDs / s', st.made.rate(ctx.time)),
          ms(a, st.waits),
          { node: a, label: 'Refused', value: String(st.refused), num: st.refused, tone: st.refused > 0 ? 'bad' : undefined },
          ...(snow ? [{ node: a, label: 'Machine id', value: String(machineOf(ctx, a)), num: machineOf(ctx, a) }] : []),
          ...(s.scheme === 'range' ? [{ node: a, label: 'Left in block', value: String(st.block ? st.block.end - st.block.next + 1 : 0), num: st.block ? st.block.end - st.block.next + 1 : 0 }] : []),
        ]
      }),
      ...ticket('ticket', 't1', 0),
      ...(s.two ? ticket('ticket2', 't2', 1) : []),
      { node: 'etcd', label: 'Leases held', value: String(leases), num: leases },
      perSec('etcd', 'Keepalives / s', rate('renewals')),
      perSec('orders', 'Inserts / s', rate('inserts')),
      { node: 'orders', label: 'Duplicate keys', value: String(s.dupes), num: s.dupes, tone: s.dupes > 0 ? 'bad' : undefined },
      { node: 'orders', label: 'Out of order', value: s.recent.length ? `${ooo}%` : '–', num: ooo, tone: ooo > 30 ? 'bad' : undefined },
      { node: 'orders', label: 'Page splits', value: String(s.splits), num: s.splits, tone: s.splits > 0 ? 'bad' : undefined },
      { node: 'orders', label: 'Page fill', value: done > 0 ? `${fill}%` : '–', num: fill, tone: fill && fill < 80 ? 'bad' : undefined },
    ]
  },

  config(s, ctx) {
    const scheme = s.scheme
    const files = APPS.map((a) => ({
      node: a,
      path: '/srv/orders/config/ids.yaml',
      text: [
        `# ORDER SERVICE ${a.slice(3)}: how order ids are made`,
        `scheme: ${scheme}`,
        ...(scheme === 'counter' || scheme === 'range'
          ? [`ticket_servers: [${s.two ? 'tickets1:3306, tickets2:3306' : 'tickets1:3306'}]`, ...(scheme === 'range' ? [`block_size: ${BLOCK}   # real systems take 1000 or more`] : [])]
          : []),
        ...(scheme === 'snowflake'
          ? [
              `epoch_ms: ${EPOCH}   # 2024-01-01T00:00:00Z`,
              'bits: { time: 41, machine: 10, sequence: 12 }',
              p(ctx.params, 'shared', false) ? `machine_id: ${machineOf(ctx, a)}   # copied from server 1's config` : `machine_id_lease: { etcd: "http://etcd:2379", prefix: /shop/id-workers/, ttl_s: 10 }`,
              'on_clock_backwards: refuse',
            ]
          : []),
        ...(scheme === 'uuid4' || scheme === 'uuid7' ? [`uuid_version: ${scheme === 'uuid4' ? 4 : 7}`] : []),
      ].join('\n'),
    }))
    const tickets = (node: string, offset: number) => ({
      node,
      path: '/etc/mysql/conf.d/tickets.cnf',
      text: `[mysqld]\nserver-id                = ${offset}\nauto-increment-increment = ${s.two ? 2 : 1}\nauto-increment-offset    = ${offset}\n\n# CREATE TABLE Tickets64 (\n#   id bigint(20) unsigned NOT NULL auto_increment,\n#   stub char(1) NOT NULL default '',\n#   PRIMARY KEY (id), UNIQUE KEY stub (stub)\n# ) ENGINE=InnoDB;`,
    })
    const keyType = scheme === 'uuid4' || scheme === 'uuid7' ? 'uuid' : 'bigint'
    return [
      ...files,
      tickets('ticket', 1),
      ...(s.two ? [tickets('ticket2', 2)] : []),
      { node: 'etcd', path: '/etc/etcd/etcd.conf.yml', text: "name: etcd-1\ndata-dir: /var/lib/etcd\nlisten-client-urls: http://0.0.0.0:2379\nadvertise-client-urls: http://etcd:2379\n# machine ids live under /shop/id-workers/<id>, each key tied to a lease" },
      { node: 'orders', path: '/srv/orders/migrations/0001_orders.sql', text: `CREATE TABLE orders (\n  id          ${keyType} PRIMARY KEY,   -- B-tree index, made by the ${scheme} scheme\n  customer_id bigint NOT NULL,\n  total_cents integer NOT NULL,\n  created_at  timestamptz NOT NULL DEFAULT now()\n);` },
    ]
  },

  onCommand(s, id, ctx) {
    if (id === 'latest') {
      const top = s.pages.flat().sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)).slice(0, 5)
      const text = (k: bigint) => (s.scheme === 'uuid4' || s.scheme === 'uuid7' ? uuidText(k.toString(16).padStart(32, '0')) : k.toString())
      ctx.print('                  id')
      ctx.print('--------------------------------------')
      for (const k of top) ctx.print(` ${text(k)}`)
      ctx.print(`(${top.length} rows)`)
      if (s.newest && top.length && top[0] !== s.newest.key) ctx.print(`-- the newest order, ${s.newest.text}, is not among them`, 'warn')
    } else if (id === 'decode') {
      const n = s.newest
      if (!n) return ctx.print('no orders yet', 'warn')
      ctx.print(`id        ${n.text}`)
      if (s.scheme === 'snowflake') {
        const bits = n.key.toString(2).padStart(64, '0')
        ctx.print(`binary    ${bits.slice(0, 1)} ${bits.slice(1, 42)} ${bits.slice(42, 52)} ${bits.slice(52)}`)
        ctx.print(`time      ${n.ms! - EPOCH} ms after epoch = ${new Date(n.ms!).toISOString()}`)
        ctx.print(`machine   ${n.machine}`)
        ctx.print(`sequence  ${n.seq}`, 'ok')
      } else if (s.scheme === 'uuid7') {
        ctx.print(`version   7: 48-bit Unix milliseconds, then 74 random bits`)
        ctx.print(`time      ${new Date(n.ms!).toISOString()}`, 'ok')
      } else if (s.scheme === 'uuid4') {
        ctx.print('version   4: 122 random bits')
        ctx.print('time      none: the id says nothing about when it was made', 'warn')
      } else {
        ctx.print('type      plain counter')
        ctx.print(`leaks     about ${Number(n.key) - START_TICKET * (s.scheme === 'range' ? BLOCK : 1)} orders since this table began`, 'warn')
      }
    } else if (id === 'etcd') {
      if (s.scheme !== 'snowflake' || p(ctx.params, 'shared', false)) return ctx.print('(no keys: no service holds a machine id lease)', 'warn')
      APPS.forEach((_a, i) => {
        ctx.print(`/shop/id-workers/${i + 1}`)
        ctx.print(`orders-${i + 1} lease=694d8a3b2c1f${(i + 10).toString(16)}0 ttl=10s`)
      })
    } else if (id === 'tickets') {
      if (ctx.failed.has('ticket')) return ctx.print("ERROR 2003 (HY000): Can't connect to MySQL server on 'tickets1:3306' (111)", 'err')
      ctx.print('+--------------------------+-------+')
      ctx.print('| Variable_name            | Value |')
      ctx.print('+--------------------------+-------+')
      ctx.print(`| auto_increment_increment | ${s.two ? 2 : 1}     |`)
      ctx.print('| auto_increment_offset    | 1     |')
      ctx.print('+--------------------------+-------+')
      ctx.print(`next ticket on tickets1: ${s.nextTicket[0]}`, 'ok')
    }
  },
}
