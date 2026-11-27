import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Design a distributed key-value store: the shop keeps 40 shopping carts in a five-node Riak ring, N = 3.
 *
 * Each key's preference list is three nodes in a row on the ring (its homes), then the two others (fallbacks).
 * A cart update goes to the coordinator, which sends the new version to every live home and answers the cart
 * service after W acks. The page then reloads the cart at once: the coordinator asks the first N live nodes of
 * the list and answers after R replies, with the newest version among them. A read that returns a version older
 * than the latest acknowledged write is stale. When every reply is in, older copies are fixed (read repair).
 *
 * "Replication lag": one replica write in three is applied late, by about that much. With a sloppy quorum, a
 * down home is replaced by the next live fallback, which keeps a hint and hands the write over once the home is
 * back. Without it, a write with fewer than W live homes is refused at once and nothing is written. A read with
 * fewer than R live targets fails. The stage is slowed down a hundred times: 1 s of stage time is shown as 10 ms.
 */
const NODES = ['n1', 'n2', 'n3', 'n4', 'n5']
const [KEYS, N, MS] = [40, 3, 10]
const [FAST, NEAR] = [3, 16] // coordinator ↔ nodes, and cart service ↔ coordinator (same rack)
const HANDOFF_RATE = 3 // hints one node hands back per second
const QUORUM: Record<string, [w: number, r: number]> = { w1r1: [1, 1], w1r2: [1, 2], w2r2: [2, 2], w3r1: [3, 1] }

interface Hint { home: number; k: number; v: number; sending: boolean }
/** One read or write at the coordinator: the replies it needs, how many may still come, and those already in. */
interface Op { k: number; v: number; start: number; need: number; pending: number; done: boolean; read: boolean; expect: number; replies: { n: number; v: number; hintFor?: number }[] }
interface S {
  acc: { t: number }
  handoff: { t: number }[]
  /** Versions written, and the newest version of each cart the cart service was told is saved. */
  seq: number[]
  acked: number[]
  store: number[][]
  hints: Map<string, Hint>[]
  ms: { write: number[]; read: number[] }
  reads: { t: number; stale: boolean }[]
  m: Record<'updates' | 'errors' | 'refused' | 'repairs', RateMeter>
}

const homes = (k: number) => [0, 1, 2].map((i) => (k + i) % 5)
const down = (ctx: SimContext, n: number) => ctx.failed.has(NODES[n])
/** What a node holds for a key: its own copy if it is a home, or else the newest hint it keeps for the key. */
const held = (s: S, n: number, k: number) => (homes(k).includes(n) ? s.store[n][k] : Math.max(0, ...[...s.hints[n].values()].filter((h) => h.k === k).map((h) => h.v)))
/** The live homes, and with a sloppy quorum the next live fallbacks in place of the homes that are down. */
function targets(ctx: SimContext, k: number): { n: number; hintFor?: number }[] {
  const live = homes(k).filter((n) => !down(ctx, n)).map((n) => ({ n }))
  if (!p(ctx.params, 'sloppy', true)) return live
  const spare = [3, 4].map((i) => (k + i) % 5).filter((n) => !down(ctx, n))
  return [...live, ...homes(k).filter((n) => down(ctx, n)).flatMap((h) => (spare.length ? [{ n: spare.shift()!, hintFor: h }] : []))]
}
/** A hint travels the short way round the ring, or through the coordinator when a node on the way is down. */
function ringPath(ctx: SimContext, from: number, to: number) {
  const path = [from]
  while (path[path.length - 1] !== to) path.push((path[path.length - 1] + ((to - from + 5) % 5 <= 2 ? 1 : 4)) % 5)
  return path.slice(1, -1).some((n) => down(ctx, n)) ? [NODES[from], 'coord', NODES[to]] : path.map((n) => NODES[n])
}
const answer = (ctx: SimContext, color: string, meta: Record<string, unknown>) => ctx.emit({ hops: ['coord', 'app'], color, speed: NEAR, reply: true, meta })
function fail(s: S, op: Op, ctx: SimContext) {
  op.done = true
  if (!op.read) s.m.refused.mark(ctx.time)
  answer(ctx, COLORS.error, { kind: 'error' })
}

export const kvStore: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    handoff: NODES.map(() => ({ t: 0 })),
    seq: Array(KEYS).fill(0),
    acked: Array(KEYS).fill(0),
    store: NODES.map(() => Array(KEYS).fill(0)),
    hints: NODES.map(() => new Map()),
    ms: { write: [], read: [] },
    reads: [],
    m: { updates: new RateMeter(), errors: new RateMeter(), refused: new RateMeter(), repairs: new RateMeter() },
  }),

  tick(s, ctx, dt) {
    every(s.acc, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => {
      s.m.updates.mark(ctx.time)
      ctx.emit({ hops: ['app', 'coord'], color: COLORS.write, speed: NEAR, meta: { kind: 'put', k: Math.floor(ctx.rand() * KEYS) } })
    })
    // Hinted handoff: a node gives the writes it keeps for others back to their homes once they are up again.
    NODES.forEach((_, n) => {
      const ready = down(ctx, n) ? [] : [...s.hints[n].entries()].filter(([, h]) => !h.sending && !down(ctx, h.home))
      if (!ready.length) return void (s.handoff[n].t = 0)
      every(s.handoff[n], HANDOFF_RATE, dt, () => {
        const [id, hint] = ready.shift() ?? []
        if (!hint) return
        hint.sending = true
        ctx.emit({ hops: ringPath(ctx, n, hint.home), color: COLORS.sync, speed: FAST, meta: { kind: 'handoff', from: n, id } })
      })
    })
  },

  onArrive(s, trip, ctx) {
    const meta = trip.meta!
    const kind = meta.kind as string
    if (kind === 'put' || kind === 'get') {
      const [k, read] = [meta.k as number, kind === 'get']
      const [w, r] = QUORUM[p(ctx.params, 'quorum', 'w2r2')] ?? [2, 2]
      const list = targets(ctx, k).slice(0, N)
      const op: Op = { k, v: read ? 0 : s.seq[k] + 1, start: ctx.time, need: read ? r : w, pending: list.length, done: false, read, expect: s.acked[k], replies: [] }
      // Too few live replicas for the quorum: refused at once, and nothing is written.
      if (list.length < op.need) return fail(s, op, ctx)
      if (!read) s.seq[k] = op.v
      const lag = p(ctx.params, 'lag', 20) / MS
      for (const t of list) {
        // One replica write in three is applied late. A read reply is now and then slow (a busy disk, a GC pause).
        const delay = read ? (ctx.rand() < 0.1 ? 0.4 : 0) : ctx.rand() < 1 / 3 ? lag * (0.75 + 0.25 * ctx.rand()) : 0.1 * ctx.rand()
        ctx.emit({ hops: ['coord', NODES[t.n]], color: read ? COLORS.request : COLORS.write, back: true, backColor: COLORS.hit, speed: FAST, delay, meta: { kind: read ? 'rget' : 'rput', op, n: t.n, hintFor: t.hintFor } })
      }
    } else if (kind === 'rput' || kind === 'rget' || kind === 'repair') {
      const [op, n, hintFor] = [meta.op as Op, meta.n as number, meta.hintFor as number | undefined]
      if (down(ctx, n)) {
        // The node died while the message was on its way: no reply will come.
        trip.back = false
        if (kind !== 'repair' && --op.pending + op.replies.length < op.need && !op.done) fail(s, op, ctx)
      } else if (kind === 'rget') {
        meta.v = held(s, n, op.k)
        if ((meta.v as number) < op.expect) trip.backColor = COLORS.miss
      } else if (hintFor === undefined) s.store[n][op.k] = Math.max(s.store[n][op.k], op.v)
      else {
        const old = s.hints[n].get(`${hintFor}:${op.k}`)
        if (!old || old.v < op.v) s.hints[n].set(`${hintFor}:${op.k}`, { home: hintFor, k: op.k, v: op.v, sending: old?.sending ?? false })
      }
    } else if (kind === 'handoff') {
      const hint = s.hints[meta.from as number].get(meta.id as string)
      if (!hint) return
      if (down(ctx, hint.home)) return void (hint.sending = false)
      s.store[hint.home][hint.k] = Math.max(s.store[hint.home][hint.k], hint.v)
      s.hints[meta.from as number].delete(meta.id as string)
    } else if (kind === 'ok' && meta.reload !== undefined) {
      // The page shows the cart again straight after the update: the customer reads their own write.
      ctx.emit({ hops: ['app', 'coord'], color: COLORS.request, speed: NEAR, meta: { kind: 'get', k: meta.reload } })
    } else if (kind === 'error') s.m.errors.mark(ctx.time)
  },

  onReturn(s, trip, ctx) {
    const meta = trip.meta!
    if (meta.kind !== 'rput' && meta.kind !== 'rget') return
    const op = meta.op as Op
    op.pending--
    op.replies.push({ n: meta.n as number, v: op.read ? (meta.v as number) : op.v, hintFor: meta.hintFor as number | undefined })
    const newest = Math.max(...op.replies.map((x) => x.v))
    if (!op.done && op.replies.length >= op.need) {
      op.done = true
      const list = s.ms[op.read ? 'read' : 'write']
      list.push((ctx.time - op.start) * MS)
      if (list.length > 20) list.shift()
      if (op.read) s.reads.push({ t: ctx.time, stale: newest < op.expect })
      else s.acked[op.k] = Math.max(s.acked[op.k], op.v)
      answer(ctx, op.read && newest < op.expect ? COLORS.miss : COLORS.hit, { kind: newest < op.expect ? 'stale' : 'ok', reload: op.read ? undefined : op.k })
    }
    // Read repair: once every reply is in, the copies that were older get the newest version.
    if (!op.read || op.pending > 0) return
    for (const x of op.replies.filter((x) => x.v < newest)) {
      s.m.repairs.mark(ctx.time)
      ctx.emit({ hops: ['coord', NODES[x.n]], color: COLORS.sync, speed: FAST, meta: { kind: 'repair', op: { ...op, v: newest }, n: x.n, hintFor: x.hintFor } })
    }
  },

  stats(s, ctx) {
    s.reads = s.reads.filter((r) => ctx.time - r.t <= 6)
    const stale = s.reads.length ? Math.round((100 * s.reads.filter((r) => r.stale).length) / s.reads.length) : 0
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0)
    const time = (node: string, label: string, xs: number[]): Stat => ({ node, label, value: xs.length ? `${avg(xs)} ms` : '–', num: avg(xs) })
    const perSec = (node: string, label: string, n: number, bad = false): Stat => ({ node, label, value: num(n), num: n, tone: bad && n > 0 ? 'bad' : undefined })
    const rate = (m: keyof S['m']) => s.m[m].rate(ctx.time)
    return [
      perSec('app', 'Cart updates / s', rate('updates')),
      { node: 'app', label: 'Stale reads', value: s.reads.length ? `${stale}%` : '–', num: stale, tone: stale > 0 ? 'bad' : 'good' },
      perSec('app', 'Errors / s', rate('errors'), true),
      time('coord', 'Write latency', s.ms.write),
      time('coord', 'Read latency', s.ms.read),
      perSec('coord', 'Writes refused / s', rate('refused'), true),
      perSec('coord', 'Read repairs / s', rate('repairs')),
      ...NODES.flatMap((id, n): Stat[] => {
        const behind = s.acked.filter((v, k) => homes(k).includes(n) && s.store[n][k] < v).length
        const count = (label: string, x: number, bad = false): Stat => ({ node: id, label, value: String(x), num: x, tone: bad ? 'bad' : undefined })
        return [perSec(id, 'Requests / s', ctx.flow(id)), count('Keys behind', behind, behind > 3), count('Hints held', s.hints[n].size)]
      }),
    ]
  },
}
