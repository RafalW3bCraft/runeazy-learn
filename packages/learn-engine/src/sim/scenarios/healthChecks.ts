import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Health checks and failover: customers reach three app servers through a load balancer (HAProxy).
 *
 * The load balancer sends every server a health check each "Check interval". A server that fails "Failures
 * before down" checks in a row is taken out of rotation, and it comes back after RISE passed checks in a row.
 * Requests go in turn to the servers the load balancer BELIEVES are up. So a server that has just died keeps
 * getting requests, and losing them, until enough checks have failed.
 *
 * A plain check only asks the app server. A deep check also makes the app server ask the shared database, so
 * with the database down every server fails its check at once. One request in three needs the database; the
 * others are answered from what the app server keeps in memory. Each server has room for CAP requests a
 * second and turns the rest away, so the survivors of a failure may not have room for the traffic that moves.
 */
const APPS = ['app1', 'app2', 'app3']
/** Passed checks in a row before a server that was down gets traffic again (HAProxy's default "rise"). */
const RISE = 2
/** Requests a second one app server has room for, and the share of requests that need the database. */
const CAP = 5
const DB_SHARE = 1 / 3
/** Requests travel a little faster than normal, and health checks faster still: a check is a tiny request. */
const [FAST, CHECK_SPEED] = [1.5, 2.5]

interface Server {
  /** What the load balancer believes. Requests only go to servers it believes are up. */
  up: boolean
  /** Checks in a row that disagree with that belief: failed while up, or passed while down. */
  streak: number
  /** When the next health check is sent. */
  next: number
  /** Since when its health check cannot pass, or null while it can. */
  badSince: number | null
  /** Requests it can take right now: room comes back at CAP a second. And when it was last handed one. */
  room: number
  took: number
  sent: RateMeter
}

interface S {
  acc: { t: number }
  turn: number
  servers: Record<string, Server>
  answered: RateMeter
  failed: RateMeter
  /** Seconds the latest failure went unnoticed, or null if nothing has failed yet. */
  noticed: number | null
  /** Requests handed to a dead server since the latest server died. */
  lost: number
}

/** One health check came back (ok) or failed. Enough of them in a row change what the load balancer believes. */
function result(s: S, ctx: SimContext, id: string, ok: boolean) {
  const srv = s.servers[id]
  if (ok === srv.up) return void (srv.streak = 0)
  if (++srv.streak < (ok ? RISE : p(ctx.params, 'fall', 3))) return
  srv.up = ok
  srv.streak = 0
  if (!ok && srv.badSince !== null) s.noticed = ctx.time - srv.badSince
}

export const healthChecks: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    turn: 0,
    servers: Object.fromEntries(APPS.map((id, i) => [id, { up: true, streak: 0, next: 0.6 + i * 0.5, badSince: null, room: 2, took: 0, sent: new RateMeter() }])),
    answered: new RateMeter(),
    failed: new RateMeter(),
    noticed: null,
    lost: 0,
  }),

  tick(s, ctx, dt) {
    const interval = p(ctx.params, 'interval', 2)
    const deep = p(ctx.params, 'deep', false)
    const dbDown = ctx.failed.has('db')
    for (const id of APPS) {
      const srv = s.servers[id]
      const dead = ctx.failed.has(id)
      if (!dead && !(deep && dbDown)) srv.badSince = null
      else if (srv.badSince === null) {
        srv.badSince = ctx.time
        if (dead) s.lost = 0
      }
      srv.next = Math.min(srv.next, ctx.time + interval)
      if (ctx.time < srv.next) continue
      srv.next = ctx.time + interval
      // The check fails at a dead server, and a deep check fails at a dead database.
      const dropAt = dead ? 1 : deep && dbDown ? 2 : undefined
      ctx.emit({ hops: deep ? ['lb', id, 'db'] : ['lb', id], color: COLORS.sync, back: true, dropAt, speed: CHECK_SPEED, meta: { check: id } })
    }

    every(s.acc, p(ctx.params, 'rps', 6) * ctx.traffic, dt, () => {
      const pool = APPS.filter((id) => s.servers[id].up)
      // No server is believed to be up: the load balancer answers 503 itself.
      if (!pool.length) return ctx.emit({ hops: ['client', 'lb'], color: COLORS.request, dropAt: 1, speed: FAST })
      const id = pool[s.turn++ % pool.length]
      const srv = s.servers[id]
      const dead = ctx.failed.has(id)
      srv.sent.mark(ctx.time)
      srv.room = Math.min(2, srv.room + (ctx.time - srv.took) * CAP)
      srv.took = ctx.time
      const full = srv.room < 1
      if (dead) s.lost++
      else if (!full) srv.room--
      const needsDb = ctx.rand() < DB_SHARE
      const dropAt = dead || full ? 2 : needsDb && dbDown ? 3 : undefined
      ctx.emit({ hops: needsDb ? ['client', 'lb', id, 'db'] : ['client', 'lb', id], color: COLORS.request, back: true, backColor: COLORS.hit, dropAt, speed: FAST })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const check = trip.meta?.check as string | undefined
    if (check) return dropped ? result(s, ctx, check, false) : undefined
    if (dropped) s.failed.mark(ctx.time)
  },

  onReturn(s, trip, ctx) {
    const check = trip.meta?.check as string | undefined
    if (check) result(s, ctx, check, true)
    else s.answered.mark(ctx.time)
  },

  stats(s, ctx) {
    const fall = p(ctx.params, 'fall', 3)
    const inRotation = APPS.filter((id) => s.servers[id].up).length
    const answered = s.answered.rate(ctx.time)
    const failed = s.failed.rate(ctx.time)
    // The longest a server has been failing its checks while the load balancer still sends it requests.
    const blind = Math.max(0, ...APPS.map((id) => (s.servers[id].up && s.servers[id].badSince !== null ? ctx.time - s.servers[id].badSince! : 0)))
    const noticed = blind ? `${num(blind)} s so far` : s.noticed === null ? '–' : `${num(s.noticed)} s`
    return [
      { node: 'lb', label: 'Servers in rotation', value: `${inRotation} of ${APPS.length}`, num: inRotation, tone: inRotation === APPS.length ? 'good' : inRotation ? 'neutral' : 'bad' },
      { node: 'lb', label: 'Answered / s', value: num(answered), num: answered, tone: answered > 0 && !failed ? 'good' : 'neutral' },
      { node: 'lb', label: 'Failed / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
      { node: 'lb', label: 'Time to notice', value: noticed, num: blind || (s.noticed ?? 0), tone: blind ? 'bad' : 'neutral' },
      { node: 'lb', label: 'Sent to a dead server', value: String(s.lost), num: s.lost, tone: blind && s.lost ? 'bad' : 'neutral' },
      ...APPS.flatMap((id): Stat[] => {
        const srv = s.servers[id]
        const rate = srv.sent.rate(ctx.time)
        const checks = srv.streak ? `, ${srv.streak} of ${srv.up ? `${fall} checks failed` : `${RISE} checks passed`}` : ''
        return [
          { node: id, label: 'Load balancer sees', value: (srv.up ? 'up' : 'down') + checks, num: srv.up ? 1 : 0, tone: srv.up && !srv.streak ? 'good' : 'bad' },
          { node: id, label: `Requests / s (room for ${CAP})`, value: num(rate), num: rate, tone: rate > CAP + 0.4 || (rate > 0 && ctx.failed.has(id)) ? 'bad' : 'neutral' },
        ]
      }),
    ]
  },
}
