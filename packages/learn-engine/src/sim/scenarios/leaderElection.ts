import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Leader election and distributed locks: three copies of the stock worker, a lock service (etcd) and the
 * stock database. Only the leader may write.
 *
 * A worker campaigns by creating a key with a lease of its own; etcd gives every key it creates or deletes the
 * next revision. The oldest key holds the lock, and its revision is the holder's fencing token. Each worker
 * renews its lease a third of the way into "Lease length", as etcd's client does. A lease not renewed in time
 * expires, its key is deleted, and the next worker in line is told that it leads.
 *
 * GAP seconds after the last pause, the leader stops for "GC pause length": no renewals, no writes. On waking
 * it sends the write it had already checked its lease for, then steps down if its own clock says the lease
 * may be gone, or when a renewal is refused. Every write carries the writer's token. With fencing tokens on,
 * the database refuses a token lower than the highest it has stored. Without, a stale write is stored and puts
 * back stock levels worked out before the pause, wiping out every update stored since.
 */
const WORKERS = ['w1', 'w2', 'w3']
/** Seconds from the end of one pause to the next. Calls to the lock service are quick; writes a little faster than normal. */
const [GAP, QUICK, FAST] = [8, 5, 2]

type Role = 'idle' | 'waiting' | 'leader' | 'down'
/** okAt: when the last renewal that worked was sent. base: writes stored when its own last write was stored. */
type Worker = { id: string; role: Role; token: number; okAt: number; nextRenew: number; nextAsk: number; asking: boolean; pausedUntil: number; base: number; acc: { t: number }; sent: RateMeter }
type Key = { worker: string; rev: number; expires: number }
type Meta = { kind: string; w: string; at: number; token: number; rev: number; ok?: boolean; leads?: boolean }
/** rev: etcd's revision counter. queue: the keys waiting for the lock, in revision order. db: what the database did. */
type S = { workers: Record<string, Worker>; rev: number; queue: Key[]; holder: string | null; last: string | null; renewedAt: number; failovers: number; took: number | null; nextPause: number } & {
  db: { maxToken: number; stored: number; refused: number; accepted: number; lost: number; rate: RateMeter }
}

const call = (ctx: SimContext, w: Worker, kind: 'campaign' | 'renew') =>
  ctx.emit({ hops: [w.id, 'lock'], color: kind === 'renew' ? COLORS.sync : COLORS.dns, back: true, speed: QUICK, dropAt: ctx.failed.has('lock') ? 1 : undefined, meta: { kind, w: w.id, at: ctx.time } })
function write(w: Worker, ctx: SimContext) {
  w.sent.mark(ctx.time)
  ctx.emit({ hops: [w.id, 'db'], color: COLORS.write, back: true, speed: FAST, meta: { kind: 'write', w: w.id, token: w.token } })
}
const stepDown = (w: Worker) => Object.assign(w, { role: 'idle', token: 0 })
/** The lock goes to the first key in line. A new holder is a failover, timed from the old holder's last renewal. */
function grant(s: S, ctx: SimContext, worker: string) {
  if (s.last && s.last !== worker) Object.assign(s, { failovers: s.failovers + 1, took: ctx.time - s.renewedAt })
  Object.assign(s, { holder: worker, last: worker, renewedAt: ctx.time })
}
/** Delete the keys that fail the test. Every deletion takes one revision. */
function keep(s: S, test: (k: Key) => boolean) {
  const kept = s.queue.filter(test)
  s.rev += s.queue.length - kept.length
  s.queue = kept
}
function promote(s: S, ctx: SimContext) {
  const head = s.queue[0]
  if (!head) s.holder = null
  if (!head || head.worker === s.holder) return
  grant(s, ctx, head.worker)
  ctx.emit({ hops: ['lock', head.worker], color: COLORS.hit, speed: QUICK, reply: true, meta: { kind: 'lead', w: head.worker, rev: head.rev } })
}

export const leaderElection: Scenario<S> = {
  init: () => ({
    workers: Object.fromEntries(WORKERS.map((id, i) => [id, { id, role: 'idle', token: 0, okAt: 0, nextRenew: Infinity, nextAsk: 0.2 + i * 0.4, asking: false, pausedUntil: 0, base: 0, acc: { t: 0 }, sent: new RateMeter() }])),
    ...{ rev: 1830, queue: [], holder: null, last: null, renewedAt: 0, failovers: 0, took: null, nextPause: GAP },
    db: { maxToken: 0, stored: 0, refused: 0, accepted: 0, lost: 0, rate: new RateMeter() },
  }),
  tick(s, ctx, dt) {
    const lease = p(ctx.params, 'lease', 5)
    if (!ctx.failed.has('lock')) {
      keep(s, (k) => k.expires >= ctx.time) // leases that were not renewed in time expire, with their keys
      promote(s, ctx)
    }
    if (ctx.time >= s.nextPause) {
      const pause = p(ctx.params, 'pause', 2)
      // The pause hits the worker that holds the lock, once it knows it leads; not an old leader that only thinks so.
      const holder = s.holder ? s.workers[s.holder] : null
      const leader = pause > 0 && holder && holder.role === 'leader' && !holder.pausedUntil && !ctx.failed.has(holder.id) && holder
      if (leader) leader.pausedUntil = ctx.time + pause
      s.nextPause = ctx.time + (leader ? pause + GAP : 1)
    }
    for (const w of Object.values(s.workers)) {
      if (ctx.failed.has(w.id)) {
        Object.assign(w, { role: 'down', token: 0, pausedUntil: 0, asking: false, nextRenew: Infinity })
        continue
      }
      if (w.role === 'down') w.role = 'idle'
      if (ctx.time < w.pausedUntil) continue
      // Awake again: the write it had already checked its lease for goes out first.
      if (w.pausedUntil && w.role === 'leader') write(w, ctx)
      w.pausedUntil = 0
      if (w.role !== 'idle' && ctx.time > w.okAt + lease) stepDown(w)
      if (w.role === 'idle' && !w.asking && ctx.time >= w.nextAsk) call(ctx, Object.assign(w, { asking: true, nextAsk: ctx.time + 1 }), 'campaign')
      // The next renewal is planned when the answer to this one comes back.
      if (w.role !== 'idle' && ctx.time >= w.nextRenew) call(ctx, Object.assign(w, { nextRenew: Infinity }), 'renew')
      if (w.role === 'leader') every(w.acc, p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => write(w, ctx))
    }
  },
  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta as Meta
    const w = s.workers[m.w]
    if (dropped) return void (w.asking = false)
    const lease = p(ctx.params, 'lease', 5)
    if (m.kind === 'campaign') {
      // A new key with a new lease. A key the worker still had is deleted first.
      keep(s, (k) => k.worker !== w.id)
      const key = { worker: w.id, rev: ++s.rev, expires: ctx.time + lease }
      s.queue.push(key)
      Object.assign(m, { rev: key.rev, leads: s.queue[0] === key })
      if (m.leads) grant(s, ctx, w.id)
      else promote(s, ctx)
      trip.backColor = m.leads ? COLORS.hit : COLORS.dns
    } else if (m.kind === 'renew') {
      const key = s.queue.find((k) => k.worker === w.id)
      if (key) key.expires = ctx.time + lease
      if (key && s.holder === w.id) s.renewedAt = ctx.time
      m.ok = Boolean(key)
      trip.backColor = key ? COLORS.sync : COLORS.error
    } else if (m.kind === 'lead') {
      if (w.role === 'waiting' && w.token === m.rev) w.role = 'leader'
    } else if (m.kind === 'write') {
      const db = s.db
      const stale = m.token < db.maxToken
      const refuse = stale && p(ctx.params, 'fencing', true)
      trip.backColor = refuse ? COLORS.error : COLORS.hit
      if (refuse) return void db.refused++
      if (stale) Object.assign(db, { accepted: db.accepted + 1, lost: db.lost + db.stored - w.base })
      db.maxToken = Math.max(db.maxToken, m.token)
      w.base = ++db.stored
      db.rate.mark(ctx.time)
    }
  },
  onReturn(s, trip, ctx) {
    const m = trip.meta as Meta
    const w = s.workers[m.w]
    if (ctx.failed.has(w.id) || w.role === 'down' || m.kind === 'write') return
    const next = m.at + p(ctx.params, 'lease', 5) / 3
    if (m.kind === 'campaign') Object.assign(w, { asking: false, role: m.leads ? 'leader' : 'waiting', token: m.rev, okAt: m.at, nextRenew: next })
    else if (w.role !== 'idle' && !m.ok) stepDown(w) // the lease is gone: someone else may lead now
    else if (w.role !== 'idle') Object.assign(w, { okAt: m.at, nextRenew: next })
  },
  stats(s, ctx) {
    const { db, queue: [head] } = s
    const fencing = p(ctx.params, 'fencing', true)
    const left = head && s.holder ? Math.max(0, head.expires - ctx.time) : 0
    const stat = (node: string, label: string, n: number | undefined, value = String(n), tone: Stat['tone'] = 'neutral'): Stat => ({ node, label, value, num: n, tone })
    const bad = (node: string, label: string, n: number) => stat(node, label, n, String(n), n > 0 ? 'bad' : 'neutral')
    const seconds = (n: number | null) => (n === null ? '–' : `${num(n)} s`)
    return [
      ...WORKERS.flatMap((id): Stat[] => {
        const w = s.workers[id]
        const role = { down: 'down', idle: 'campaigning', waiting: 'waiting in line', leader: w.pausedUntil > ctx.time ? 'paused, thinks it leads' : 'leader' }[w.role]
        // A worker that acts as leader while another holds the lock is the danger this topic is about.
        const tone = w.role !== 'leader' ? 'neutral' : s.holder === id ? 'good' : 'bad'
        return [stat(id, 'Role', undefined, role, tone), stat(id, 'Fencing token', w.token || undefined, w.token ? String(w.token) : '–'), stat(id, 'Writes / s', w.sent.rate(ctx.time), num(w.sent.rate(ctx.time)))]
      }),
      stat('lock', 'Holder', undefined, s.holder ? `worker ${s.holder.slice(1)}` : 'nobody', s.holder ? 'neutral' : 'bad'),
      stat('lock', 'Fencing token', head?.rev, head ? String(head.rev) : '–'),
      stat('lock', 'Lease left', left, seconds(left)),
      stat('lock', 'Failovers', s.failovers),
      stat('lock', 'Last failover took', s.took ?? undefined, seconds(s.took)),
      stat('db', 'Writes stored / s', db.rate.rate(ctx.time), num(db.rate.rate(ctx.time))),
      stat('db', 'Highest token seen', fencing && db.maxToken ? db.maxToken : undefined, !fencing ? 'not checked' : db.maxToken ? String(db.maxToken) : '–'),
      stat('db', 'Stale writes refused', db.refused),
      bad('db', 'Stale writes accepted', db.accepted),
      bad('db', 'Updates lost', db.lost),
    ]
  },
}
