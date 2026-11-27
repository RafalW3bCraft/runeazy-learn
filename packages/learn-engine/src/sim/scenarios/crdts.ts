import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, num, p } from '../types'

/**
 * Conflict-free data types: one product's like counter, kept by two replicas in two regions. Both accept likes.
 *
 * Shoppers in each region like the product at random moments, at the chosen rate on average. Each like goes to
 * the region's own replica, which counts it at once, answers, and sends its whole state to the other replica,
 * which merges it. With "Last writer wins" the state is one number and the time it was last written: a newer
 * state replaces an older one, so likes that only the older one held are thrown away (red packets go back to
 * the shoppers who made them). Two likes in different regions closer together than a state takes to cross
 * therefore collide. With the G-counter the state is one count per region, and a merge keeps the larger of
 * each: nothing is thrown away, and a state that arrives late or twice changes nothing. A cut link drops every
 * state, so the replicas drift apart until it is mended. A replica that is down refuses likes, sends nothing
 * and keeps its data; the first state that reaches it afterwards brings it up to date.
 * To measure what is lost, each replica also keeps the ids of the likes its state stands for (bookkeeping only).
 * A like that both replicas hold can never be thrown away again, so it is moved into a shared count.
 */
/** Likes travel a little faster than normal, and states faster still, so a state usually lands before the next like. */
const FAST = 2
const SYNC_SPEED = 3
const SIDES = { dbEU: { client: 'clientEU', other: 'dbUS', origin: 0 }, dbUS: { client: 'clientUS', other: 'dbEU', origin: 1 } } as const
type Db = keyof typeof SIDES
const DBS = Object.keys(SIDES) as Db[]

interface Replica {
  /** Ids of the likes this replica's state includes, apart from those both replicas hold (counted in `base`). */
  has: Set<number>
  /** When the number was last written (what last writer wins compares), and likes its merges threw away. */
  ts: number
  lost: number
}

interface S {
  next: number
  /** Likes both replicas hold, by the region they were made in. */
  base: [number, number]
  /** Ids that some replica still holds and that are not in `base`. */
  live: Set<number>
  made: [number, number]
  dbs: Record<Db, Replica>
  sent: Record<Db, RateMeter>
  refused: Record<Db, RateMeter>
}

const isCrdt = (ctx: SimContext) => p(ctx.params, 'merge', 'crdt') === 'crdt'
const origin = (id: number) => id % 2
const value = (s: S, db: Db) => s.base[0] + s.base[1] + s.dbs[db].has.size
const slot = (s: S, db: Db, o: number) => s.base[o] + [...s.dbs[db].has].filter((id) => origin(id) === o).length

/** Ids both replicas hold can never be thrown away again: count them once, in `base`. */
function compact(s: S) {
  const [a, b] = [s.dbs.dbEU.has, s.dbs.dbUS.has]
  for (const id of a) {
    if (!b.has(id)) continue
    a.delete(id)
    b.delete(id)
    s.live.delete(id)
    s.base[origin(id)]++
  }
}

/** A state from the other replica arrives. Ids it carries that are already counted in `base` are skipped. */
function merge(s: S, ctx: SimContext, db: Db, ids: number[], ts: number) {
  const me = s.dbs[db]
  const incoming = ids.filter((id) => s.live.has(id))
  if (isCrdt(ctx)) {
    // G-counter: the larger count for each region. Seen as sets of likes, that is the union.
    for (const id of incoming) me.has.add(id)
    me.ts = Math.max(me.ts, ts)
  } else if (ts > me.ts) {
    // Last writer wins: the newer number replaces ours, and with it every like that only ours included.
    const keep = new Set(incoming)
    const other = s.dbs[SIDES[db].other].has
    const gone = [...me.has].filter((id) => !keep.has(id) && !other.has(id))
    for (const id of gone) s.live.delete(id)
    me.has = keep
    me.ts = ts
    me.lost += gone.length
    if (gone.length) ctx.emit({ hops: [db, SIDES[db].client], color: COLORS.error, speed: FAST, reply: true, dropAt: 1 })
  }
  compact(s)
}

export const crdts: Scenario<S> = {
  init: () => ({
    next: 0,
    base: [0, 0],
    live: new Set(),
    made: [0, 0],
    dbs: { dbEU: { has: new Set(), ts: 0, lost: 0 }, dbUS: { has: new Set(), ts: 0, lost: 0 } },
    sent: { dbEU: new RateMeter(), dbUS: new RateMeter() },
    refused: { dbEU: new RateMeter(), dbUS: new RateMeter() },
  }),

  tick(s, ctx, dt) {
    for (const db of DBS) {
      const side = SIDES[db]
      const down = ctx.failed.has(db)
      // Shoppers like at random moments, at the chosen rate on average.
      if (ctx.rand() < p(ctx.params, 'rps', 2) * ctx.traffic * dt) {
        s.sent[db].mark(ctx.time)
        if (down) s.refused[db].mark(ctx.time)
        const id = s.next++ * 2 + side.origin // ids alternate by region, so an id says where the like was made
        ctx.emit({ hops: [side.client, db], color: COLORS.request, back: true, backColor: COLORS.hit, speed: FAST, dropAt: down ? 1 : undefined, meta: { kind: 'like', id } })
      }
    }
  },

  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta
    if (!m || dropped) return
    const db = trip.hops[1] as Db
    if (m.kind === 'like') {
      // One more like: the G-counter adds 1 to this region's count; last writer wins writes "value + 1", now.
      s.dbs[db].has.add(m.id as number)
      s.live.add(m.id as number)
      s.dbs[db].ts = ctx.time + ctx.rand() * 1e-3
      s.made[SIDES[db].origin]++
      // After every change the whole state goes to the other region. A cut link or a replica that is down drops it.
      const other = SIDES[db].other
      const dropAt = p(ctx.params, 'partition', false) || ctx.failed.has(other) ? 1 : undefined
      ctx.emit({ hops: [db, other], color: isCrdt(ctx) ? COLORS.sync : COLORS.miss, speed: SYNC_SPEED, dropAt, meta: { kind: 'state', ids: [...s.dbs[db].has], ts: s.dbs[db].ts } })
    } else if (m.kind === 'state') {
      merge(s, ctx, db, m.ids as number[], m.ts as number)
    }
  },

  stats(s, ctx) {
    return DBS.flatMap((db): Stat[] => {
      const side = SIDES[db]
      const me = s.dbs[db]
      const behind = [...s.dbs[side.other].has].filter((id) => !me.has.has(id)).length
      const likes = s.sent[db].rate(ctx.time)
      const refused = s.refused[db].rate(ctx.time)
      const n = value(s, db)
      return [
        { node: side.client, label: 'Likes / s', value: num(likes), num: likes },
        { node: side.client, label: 'Likes made here', value: String(s.made[side.origin]), num: s.made[side.origin] },
        { node: side.client, label: 'Refused / s', value: num(refused), num: refused, tone: refused > 0 ? 'bad' : 'neutral' },
        { node: db, label: 'Likes counted', value: String(n), num: n },
        { node: db, label: 'Stored as', value: isCrdt(ctx) ? `EU ${slot(s, db, 0)} · US ${slot(s, db, 1)}` : `${n}, set at ${clock(me.ts)}` },
        { node: db, label: 'Not merged in yet', value: String(behind), num: behind, tone: behind > 10 ? 'bad' : 'neutral' },
        { node: db, label: 'Lost in merges', value: String(me.lost), num: me.lost, tone: me.lost > 0 ? 'bad' : 'good' },
      ]
    })
  },

  cutEdges: (params) => (p(params, 'partition', false) ? [['dbEU', 'dbUS']] : []),
}
