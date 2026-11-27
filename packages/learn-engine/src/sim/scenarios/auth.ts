import type { Scenario, SimContext, Trip } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Authentication and authorisation: customers read their own orders through an API gateway, and an attacker
 * tries two ways in.
 *
 * Every customer signed in once at the auth server and holds a signed access token (a JWT) that lives for
 * "Access token lifetime" seconds. Once it has expired, the app first gets a new one with its refresh token,
 * which only the auth server can hand out. The gateway checks each token's signature and expiry by itself, or,
 * with "Look up every token" on, asks the auth server about every request: only the auth server knows which
 * tokens were revoked. The order API reads the order from the database and, with "Order API checks the owner"
 * on, refuses (403) an order that belongs to someone else.
 *
 * The attacker is a signed-in customer too. With its own valid token it asks for other customers' order ids,
 * once a second. Every STEAL_EVERY seconds it also gets hold of another customer's token, which is reported and
 * revoked at the auth server the moment it is stolen. A stolen token has between half and all of its lifetime
 * left, and the attacker uses each one every two seconds until the gateway refuses it. A token keeps the expiry
 * it was signed with, so moving the lifetime slider changes only the tokens handed out after that. With the auth
 * server down, refreshes fail (the customer is signed out) and lookups fail (the gateway refuses with 503).
 */
const CUSTOMERS = 30
/** Seconds between two thefts, and attacker requests a second: with its own token, and with each stolen one. */
const [STEAL_EVERY, PROBES, PER_STOLEN] = [20, 1, 0.5]
const FAST = 2

type Who = 'app' | 'attacker'
interface Stolen { id: number; exp: number; acc: { t: number } }
const METERS = ['sent', 'answered', 'signedOut', 'tries', 'letIn', 'through', 'r401', 'r503', 'lookups', 'looked', 'refreshes', 'ok200', 'r403', 'leakId', 'leakStolen'] as const
type Meter = (typeof METERS)[number]
interface S {
  cust: { t: number }; probes: { t: number }
  /** When each customer's access token expires. */
  exp: number[]
  /** Stolen tokens the gateway has not refused yet, and when the next one is stolen. */
  stolen: Stolen[]; nextTheft: number
  leakedId: number; leakedStolen: number
  m: Record<Meter, RateMeter>
}

const reply = (ctx: SimContext, who: Who, ok: boolean) => ctx.emit({ hops: ['gateway', who], color: ok ? COLORS.hit : COLORS.error, speed: FAST, reply: true })

/** The gateway refuses: 401 for a token that is expired or revoked, 503 when it cannot reach the auth server. */
function refuse(s: S, ctx: SimContext, trip: Trip, code: 401 | 503) {
  s.m[code === 401 ? 'r401' : 'r503'].mark(ctx.time)
  // A 401 tells the attacker that this token is finished.
  if (code === 401) s.stolen = s.stolen.filter((t) => t.id !== trip.meta!.token)
  reply(ctx, trip.meta!.who as Who, false)
}

/** The token is accepted: the gateway passes the request on, and the order API reads the order. */
function forward(s: S, ctx: SimContext, trip: Trip) {
  s.m.through.mark(ctx.time)
  const forbidden = trip.meta!.use === 'probe' && p(ctx.params, 'owner', true)
  const color = trip.meta!.who === 'app' ? COLORS.request : COLORS.miss
  ctx.emit({ hops: ['gateway', 'orders', 'db'], color, speed: FAST, back: true, backColor: forbidden ? COLORS.error : COLORS.hit, meta: { ...trip.meta, kind: 'api', forbidden } })
}

export const auth: Scenario<S> = {
  init: () => ({ cust: { t: 0 }, probes: { t: 0 }, exp: [], stolen: [], nextTheft: 3, leakedId: 0, leakedStolen: 0, m: Object.fromEntries(METERS.map((k) => [k, new RateMeter()])) as Record<Meter, RateMeter> }),

  tick(s, ctx, dt) {
    const life = p(ctx.params, 'lifetime', 60)
    if (!s.exp.length) for (let i = 0; i < CUSTOMERS; i++) s.exp.push(ctx.rand() * life)
    if (ctx.time >= s.nextTheft) {
      s.nextTheft = ctx.time + STEAL_EVERY
      s.stolen.push({ id: ctx.time, exp: ctx.time + life * (0.5 + 0.5 * ctx.rand()), acc: { t: 1 / PER_STOLEN } })
    }
    every(s.cust, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => {
      const c = Math.floor(ctx.rand() * CUSTOMERS)
      s.m.sent.mark(ctx.time)
      const meta = { who: 'app', use: 'own', c }
      if (s.exp[c] > ctx.time) return ctx.emit({ hops: ['app', 'gateway'], color: COLORS.request, speed: FAST, meta: { ...meta, kind: 'req' } })
      // Expired: the app first trades its refresh token for a new access token.
      ctx.emit({ hops: ['app', 'auth'], color: COLORS.sync, speed: FAST, back: true, dropAt: ctx.failed.has('auth') ? 1 : undefined, meta: { ...meta, kind: 'refresh' } })
    })
    const attack = (use: string, token?: number) => {
      s.m.tries.mark(ctx.time)
      ctx.emit({ hops: ['attacker', 'gateway'], color: COLORS.miss, speed: FAST, meta: { kind: 'req', who: 'attacker', use, token } })
    }
    every(s.probes, PROBES * ctx.traffic, dt, () => attack('probe'))
    for (const t of s.stolen) every(t.acc, PER_STOLEN * ctx.traffic, dt, () => attack('stolen', t.id))
  },

  onArrive(s, trip, ctx, dropped) {
    const meta = trip.meta
    if (meta?.kind === 'refresh' && dropped) s.m.signedOut.mark(ctx.time)
    else if (meta?.kind === 'lookup' && dropped) refuse(s, ctx, trip, 503)
    else if (meta?.kind === 'req') {
      // Anyone can see that a token has expired: exp is written in the token itself.
      const stolen = s.stolen.find((t) => t.id === meta.token)
      if (meta.use === 'stolen' && (!stolen || ctx.time >= stolen.exp)) return refuse(s, ctx, trip, 401)
      if (!p(ctx.params, 'lookup', false)) return forward(s, ctx, trip)
      s.m.lookups.mark(ctx.time)
      ctx.emit({ hops: ['gateway', 'auth'], color: COLORS.sync, speed: FAST, back: true, dropAt: ctx.failed.has('auth') ? 1 : undefined, meta: { ...meta, kind: 'lookup' } })
    }
  },

  onReturn(s, trip, ctx) {
    const meta = trip.meta!
    if (meta.kind === 'refresh') {
      s.m.refreshes.mark(ctx.time)
      s.exp[meta.c as number] = ctx.time + p(ctx.params, 'lifetime', 60)
      ctx.emit({ hops: ['app', 'gateway'], color: COLORS.request, speed: FAST, meta: { ...meta, kind: 'req' } })
    } else if (meta.kind === 'lookup') {
      s.m.looked.mark(ctx.time)
      // Only the auth server knows that a stolen token was revoked: it answers {"active": false}.
      if (meta.use === 'stolen') return refuse(s, ctx, trip, 401)
      forward(s, ctx, trip)
    } else if (meta.kind === 'api') {
      const who = meta.who as Who
      if (meta.forbidden) {
        s.m.r403.mark(ctx.time)
        return reply(ctx, who, false)
      }
      s.m.ok200.mark(ctx.time)
      s.m[who === 'app' ? 'answered' : 'letIn'].mark(ctx.time)
      if (meta.use === 'probe') (s.leakedId++, s.m.leakId.mark(ctx.time))
      if (meta.use === 'stolen') (s.leakedStolen++, s.m.leakStolen.mark(ctx.time))
      reply(ctx, who, true)
    }
  },

  stats(s, ctx) {
    const r = (k: Meter) => s.m[k].rate(ctx.time)
    const rate = (node: string, label: string, k: Meter, tone?: 'good' | 'bad') => ({ node, label, value: num(r(k)), num: r(k), tone: r(k) > 0 ? tone : undefined })
    const count = (label: string, n: number, k: Meter) => ({ node: 'orders', label, value: String(n), num: n, tone: (r(k) > 0 ? 'bad' : 'neutral') as 'bad' | 'neutral' })
    const checked = r('through') + r('r401') + r('r503')
    const perRequest = checked ? Math.min(1, r('lookups') / checked) : 0
    const inUse = s.stolen.length
    return [
      rate('app', 'Requests / s', 'sent'),
      rate('app', 'Answered / s', 'answered', 'good'),
      rate('app', 'Signed out / s', 'signedOut', 'bad'),
      rate('attacker', 'Tries / s', 'tries'),
      { node: 'attacker', label: 'Stolen tokens in use', value: String(inUse), num: inUse, tone: inUse ? 'bad' : 'neutral' },
      rate('attacker', 'Let in / s', 'letIn', 'bad'),
      rate('gateway', 'Let through / s', 'through'),
      rate('gateway', 'Refused (401) / s', 'r401'),
      rate('gateway', 'Refused (503) / s', 'r503', 'bad'),
      { node: 'gateway', label: 'Lookups per request', value: num(perRequest), num: perRequest },
      rate('auth', 'Token lookups / s', 'looked'),
      rate('auth', 'Refreshes / s', 'refreshes'),
      rate('orders', 'Answered (200) / s', 'ok200'),
      rate('orders', 'Refused (403) / s', 'r403'),
      count('Leaked by changing id', s.leakedId, 'leakId'),
      count('Leaked to a stolen token', s.leakedStolen, 'leakStolen'),
      { node: 'db', label: 'Queries / s', value: num(ctx.flow('db')), num: ctx.flow('db') },
    ]
  },
}
