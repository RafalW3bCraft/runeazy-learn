import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p, travelTime } from '../types'

/**
 * Design a chat system: two groups of users send each other messages over WebSockets. Each phone stands for
 * 500 users. Ana's group normally connects to chat server 1 and Ben's to chat server 2. A message goes from
 * the sender's phone to the chat server that holds its connection. With "Store before delivering" on, that
 * server writes it to the message store and only then publishes it to Redis, which hands it to the recipient's
 * chat server, which pushes it down the recipient's WebSocket. With it off, the server publishes straight away
 * and keeps no copy. A chosen share of recipients is offline: a stored message waits for them in the store
 * until they come back a few seconds later and fetch it, and any other message is lost.
 *
 * When a chat server fails, its phones take RECONNECT seconds to connect to the other one, then fetch what
 * they missed. When it comes back it starts empty, and gets its group back after REBALANCE seconds, as phones
 * reconnect and the load balancer gives new connections to the emptier server (here: all at once).
 */
const HOME: Record<string, string> = { ana: 'chat1', ben: 'chat2' }
const USERS_PER_PHONE = 500
const RECONNECT = 2
const REBALANCE = 5
/** Packets move faster than normal, so the long path of a message stays readable. */
const FAST = 2

/** Half of the users. `server`: the chat server holding their connections (null: none is up). `readyAt`: when they are open again after a reconnect. */
interface Group { server: string | null; readyAt: number; homeAt: number | null; nextFetch: number }
/** One message on its way. `via`: the chat server it is at or going to. `n`: how many missed messages a fetch brings. */
type Msg = { kind: 'in' | 'store' | 'cross' | 'done' | 'nobody' | 'fetch'; from: string; to: string; via: string; offline?: boolean; stored?: boolean; n?: number }
interface S {
  acc: { t: number }
  groups: Record<string, Group>
  /** Stored messages whose recipient has no connection: who each is for, and when that phone asks for it. */
  waiting: { to: string; at: number }[]
  lost: number
  rate: Record<(typeof METERS)[number], RateMeter>
}
const METERS = ['delivered', 'notSent', 'lost', 'stored', 'published'] as const
function lose(s: S, ctx: SimContext) {
  s.lost++
  s.rate.lost.mark(ctx.time)
}

/** The sender's chat server has the message (and so has the store, if it was stored). Send it on to the recipient. */
function deliver(s: S, ctx: SimContext, m: Msg, from: string[]) {
  const g = s.groups[m.to]
  const away = m.offline || ctx.time < g.readyAt
  if (m.stored && (away || !g.server)) return void s.waiting.push({ to: m.to, at: m.offline ? ctx.time + 3 + 4 * ctx.rand() : g.readyAt })
  // Published to a channel that no chat server is subscribed to. Redis keeps no copy, so the message is gone.
  if (away || !g.server) return ctx.emit({ hops: [...from, 'redis'], color: COLORS.hit, dropAt: from.length, speed: FAST, meta: { ...m, kind: 'nobody' } })
  s.rate.published.mark(ctx.time)
  ctx.emit({ hops: [...from, 'redis', g.server], color: COLORS.hit, speed: FAST, reply: true, meta: { ...m, kind: 'cross', via: g.server } })
}

export const chatSystem: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    lost: 0,
    groups: Object.fromEntries(Object.keys(HOME).map((id) => [id, { server: HOME[id], readyAt: 0, homeAt: null, nextFetch: 0 }])),
    waiting: [],
    rate: Object.fromEntries(METERS.map((key) => [key, new RateMeter()])) as S['rate'],
  }),

  tick(s, ctx, dt) {
    const up = (id: string | null): id is string => id !== null && !ctx.failed.has(id)
    for (const [id, g] of Object.entries(s.groups)) {
      const home = HOME[id]
      const connect = (server: string, gap: number) => {
        const hops = [id, 'lb', server]
        g.server = server
        g.readyAt = ctx.time + gap
        ctx.emit({ hops, color: COLORS.sync, back: true, reply: true, speed: (2 * travelTime(ctx.scene, hops)) / RECONNECT })
      }
      if (!up(g.server)) {
        // Its chat server is gone, and every WebSocket with it. The phones connect again, to a server that is up.
        const next = [home, ...Object.values(HOME)].find(up)
        if (next) connect(next, RECONNECT)
        else g.server = null
      } else if (g.server !== home && up(home)) {
        g.homeAt ??= ctx.time + REBALANCE
        if (ctx.time >= g.homeAt) connect(home, 0)
      }
      if (g.server === home || !up(home)) g.homeAt = null

      // A phone that is connected asks the store for everything it missed, at most once a second.
      const due = s.waiting.filter((w) => w.to === id && w.at <= ctx.time).length
      if (due && g.server && ctx.time >= g.readyAt && ctx.time >= g.nextFetch && !ctx.failed.has('db')) {
        s.waiting = s.waiting.filter((w) => !(w.to === id && w.at <= ctx.time))
        g.nextFetch = ctx.time + 1
        const m: Msg = { kind: 'fetch', from: id, to: id, via: g.server, n: due }
        ctx.emit({ hops: [id, 'lb', g.server, 'db'], color: COLORS.sync, back: true, backColor: COLORS.hit, reply: true, speed: FAST, meta: m })
      }
    }

    every(s.acc, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => {
      const from = ctx.rand() < 0.5 ? 'ana' : 'ben'
      const g = s.groups[from]
      const m: Msg = { kind: 'in', from, to: from === 'ana' ? 'ben' : 'ana', via: g.server ?? '', offline: ctx.rand() < p(ctx.params, 'offline', 20) / 100 }
      // With no chat server up the phone cannot connect at all: the message stays on the phone, marked "not sent".
      if (!g.server) ctx.emit({ hops: [from, 'lb'], color: COLORS.request, dropAt: 1, speed: FAST, meta: m })
      else ctx.emit({ hops: [from, 'lb', g.server], color: COLORS.request, speed: FAST, delay: Math.max(0, g.readyAt - ctx.time), meta: m })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta as Msg | undefined
    if (m?.kind === 'done') return s.rate.delivered.mark(ctx.time)
    if (m?.kind === 'nobody') return lose(s, ctx)
    if (m?.kind === 'cross') {
      if (!ctx.failed.has(m.via)) return ctx.emit({ hops: [m.via, 'lb', m.to], color: COLORS.hit, speed: FAST, reply: true, meta: { ...m, kind: 'done' } })
      // The recipient's chat server died while the message was on its way. Only a stored message survives that.
      if (!m.stored) return lose(s, ctx)
      return void s.waiting.push({ to: m.to, at: Math.max(ctx.time, s.groups[m.to].readyAt) })
    }
    if (m?.kind === 'store') {
      // The store is down: the server cannot keep the message, so it refuses it and the sender sees "not sent".
      if (dropped || ctx.failed.has('db')) return s.rate.notSent.mark(ctx.time)
      s.rate.stored.mark(ctx.time)
      return deliver(s, ctx, { ...m, stored: true }, ['db', m.via])
    }
    if (m?.kind !== 'in') return
    const next = s.groups[m.from].server
    if (dropped || (ctx.failed.has(m.via) && !next)) return s.rate.notSent.mark(ctx.time)
    // The chat server died before it could acknowledge: the phone sends the message again once it has reconnected.
    if (ctx.failed.has(m.via)) return ctx.emit({ hops: [m.from, 'lb', next!], color: COLORS.miss, speed: FAST, delay: RECONNECT, meta: { ...m, via: next! } })
    if (!p(ctx.params, 'storeFirst', true)) return deliver(s, ctx, m, [m.via])
    ctx.emit({ hops: [m.via, 'db'], color: COLORS.write, dropAt: ctx.failed.has('db') ? 1 : undefined, speed: FAST, meta: { ...m, kind: 'store' } })
  },

  onReturn(s, trip, ctx) {
    const m = trip.meta as Msg | undefined
    for (let i = 0; m?.kind === 'fetch' && i < (m.n ?? 0); i++) s.rate.delivered.mark(ctx.time)
  },

  stats(s, ctx) {
    const [delivered, notSent, losing, stored, published] = METERS.map((key) => s.rate[key].rate(ctx.time))
    return [
      { node: 'lb', label: 'Delivered / s', value: num(delivered), num: delivered, tone: delivered > 0 && !losing && !notSent ? 'good' : 'neutral' },
      { node: 'lb', label: 'Lost so far', value: String(s.lost), num: s.lost, tone: losing ? 'bad' : 'neutral' },
      { node: 'lb', label: 'Not sent / s', value: num(notSent), num: notSent, tone: notSent ? 'bad' : 'neutral' },
      ...Object.values(HOME).map((id) => {
        const held = Object.values(s.groups).filter((g) => g.server === id && ctx.time >= g.readyAt).length
        const n = ctx.failed.has(id) ? 0 : Math.round(held * USERS_PER_PHONE * (1 - p(ctx.params, 'offline', 20) / 100))
        return { node: id, label: 'Connections', value: n.toLocaleString('en-US'), num: n }
      }),
      { node: 'redis', label: 'Published / s', value: num(published), num: published },
      { node: 'db', label: 'Stored / s', value: num(stored), num: stored },
      { node: 'db', label: 'Waiting for offline users', value: String(s.waiting.length), num: s.waiting.length },
    ]
  },
}
