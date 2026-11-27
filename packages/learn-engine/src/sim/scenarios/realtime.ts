import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Real-time: two browsers each watch an order, and the order service changes a status now and then.
 *
 * Every change is published to Redis, which passes it to each app server that is up. How it then gets to the
 * browser depends on "How the browser gets updates":
 *  - Polling: the browser asks every "Polling interval" seconds. Any server answers: the update if one is
 *    waiting, otherwise "nothing new". An update waits on the servers until the next poll.
 *  - Long polling: the server holds the request until an update comes or HOLD seconds pass, then the browser
 *    asks again. An update waits only if it lands between one answer and the next request.
 *  - WebSocket: one handshake, then the connection stays open on one server, which pushes each update at once.
 * A held request or an open WebSocket lives on one server. When that server goes down it is gone, and the
 * browser connects again after a wait that doubles with every failed try and is partly random.
 */
const BROWSERS = ['client', 'client2']
const APPS = ['app1', 'app2']
/** Seconds a server holds a long poll before it answers "nothing new". Real servers wait 25 to 30. */
const HOLD = 10
/** Packets between browser and server move fast, so the stage shows the waiting and not the travelling. */
const QUICK = 2.5

interface Browser {
  /** When it last sent a request, and when it sends the next one (Infinity while it waits for an answer). */
  last: number
  next: number
  /** The app server that holds its long poll or its WebSocket, and when that server stops holding a long poll. */
  on: string | null
  until: number
  /** Failed tries to connect in a row. */
  tries: number
  /** When the servers learned of each update it does not have yet, and how long each recent update waited there. */
  waiting: number[]
  delays: number[]
  /** When the settings last changed: an update that began waiting before that says nothing about the new ones. */
  from: number
  sent: RateMeter
}
interface S {
  mode: string
  interval: number
  /** Goes up when the mode changes, so answers to requests of the old mode are ignored. */
  epoch: number
  turn: number
  acc: { t: number }
  browsers: Record<string, Browser>
  asked: Record<string, RateMeter>
  empty: Record<string, RateMeter>
  failed: RateMeter
}

const upApps = (ctx: SimContext) => APPS.filter((id) => !ctx.failed.has(id))
const held = (s: S, app: string) => BROWSERS.filter((id) => s.browsers[id].on === app).length
/** Wait before trying again: 1, 2, 4, then 8 seconds, each stretched or shortened at random (jitter). */
const backoff = (ctx: SimContext, tries: number) => Math.min(8, 2 ** (tries - 1)) * (0.5 + ctx.rand())

/** An app server sends something to a browser: the update, "nothing new", or the answer to a handshake. */
function answer(s: S, ctx: SimContext, id: string, app: string, kind: 'update' | 'empty' | 'open', delay = 0) {
  const b = s.browsers[id]
  if (kind === 'empty') s.empty[app].mark(ctx.time)
  if (kind === 'update') b.delays = [...b.delays, ...b.waiting.splice(0).filter((since) => since >= b.from).map((since) => ctx.time - since)].slice(-4)
  const color = kind === 'update' ? COLORS.hit : kind === 'empty' ? COLORS.miss : COLORS.write
  ctx.emit({ hops: [app, 'lb', id], color, reply: true, speed: QUICK, delay, meta: { kind, id, epoch: s.epoch } })
}

export const realtime: Scenario<S> = {
  init: () => ({
    mode: '',
    interval: 0,
    epoch: 0,
    turn: 0,
    acc: { t: 0 },
    browsers: Object.fromEntries(BROWSERS.map((id) => [id, { last: 0, next: 0, on: null, until: 0, tries: 0, waiting: [], delays: [], from: 0, sent: new RateMeter() }])),
    asked: Object.fromEntries(APPS.map((id) => [id, new RateMeter()])),
    empty: Object.fromEntries(APPS.map((id) => [id, new RateMeter()])),
    failed: new RateMeter(),
  }),

  tick(s, ctx, dt) {
    const now = ctx.time
    const mode = p(ctx.params, 'mode', 'poll')
    const interval = p(ctx.params, 'interval', 2)
    // Delays measured under the old settings say nothing about the new ones.
    if (mode !== s.mode || interval !== s.interval) BROWSERS.forEach((id) => Object.assign(s.browsers[id], { delays: [], from: now }))
    s.interval = interval
    if (mode !== s.mode) {
      // A new way of getting updates: every browser drops what it had and starts again.
      s.mode = mode
      s.epoch++
      BROWSERS.forEach((id, i) => Object.assign(s.browsers[id], { on: null, tries: 0, last: now, next: now + 0.3 + i * (mode === 'poll' ? interval / 2 : 0.6) }))
    }
    for (const id of BROWSERS) {
      const b = s.browsers[id]
      if (b.on && ctx.failed.has(b.on)) Object.assign(b, { on: null, tries: 1, next: now + backoff(ctx, 1) }) // its server is gone
      if (mode === 'long' && b.on && now >= b.until) {
        answer(s, ctx, id, b.on, 'empty') // waited long enough: "nothing new", and the browser asks again
        b.on = null
      }
      if (now < (mode === 'poll' ? Math.min(b.next, b.last + interval) : b.next)) continue
      b.last = now
      b.next = mode === 'poll' ? now + interval : Infinity
      b.sent.mark(now)
      // The load balancer picks the server that holds the fewest connections. Servers that are equal take turns.
      const up = upApps(ctx)
      const fewest = up.filter((app) => held(s, app) === Math.min(...up.map((a) => held(s, a))))
      const hops = up.length ? [id, 'lb', fewest[s.turn++ % fewest.length]] : [id, 'lb']
      ctx.emit({ hops, color: mode === 'ws' ? COLORS.write : COLORS.request, speed: QUICK, dropAt: up.length ? undefined : 1, meta: { kind: 'ask', id, epoch: s.epoch } })
    }
    every(s.acc, (p(ctx.params, 'updates', 12) / 60) * ctx.traffic, dt, () => {
      // Both copies of an update share this note, so the servers count it as one update.
      const meta = { kind: 'news', id: BROWSERS[Math.floor(ctx.rand() * BROWSERS.length)], known: false }
      const delay = ctx.rand() * 2
      const up = upApps(ctx)
      // Redis passes the update to every server that is subscribed. With none, the order service has still saved it.
      for (const hops of up.length ? up.map((app) => ['orders', 'bus', app]) : [['orders', 'bus']]) ctx.emit({ hops, color: COLORS.sync, speed: 1.5, delay, meta })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta as { kind: string; id: string; known: boolean; epoch: number }
    const b = s.browsers[m.id]
    const at = trip.hops[trip.hops.length - 1]
    if (m.kind === 'news') {
      if (ctx.failed.has(at)) return
      if (!m.known) b.waiting.push(ctx.time)
      m.known = true
      if (!b.waiting.length || b.on !== at || s.mode === 'poll') return // this server cannot reach the browser: it waits
      answer(s, ctx, m.id, at, 'update')
      if (s.mode === 'long') b.on = null // a long poll carries one answer
    } else if (m.epoch !== s.epoch) {
      // An answer to a request of the old mode: ignored.
    } else if (m.kind !== 'ask') {
      if (s.mode === 'long' && m.kind !== 'open') b.next = ctx.time // the answer is in: ask again at once
    } else if (dropped || ctx.failed.has(at)) {
      s.failed.mark(ctx.time)
      if (s.mode !== 'poll') b.next = ctx.time + backoff(ctx, ++b.tries)
    } else {
      s.asked[at].mark(ctx.time)
      b.tries = 0
      if (s.mode === 'ws') {
        b.on = at
        answer(s, ctx, m.id, at, 'open') // 101 Switching Protocols
        if (b.waiting.length) answer(s, ctx, m.id, at, 'update', 0.3)
      } else if (b.waiting.length) answer(s, ctx, m.id, at, 'update')
      else if (s.mode === 'poll') answer(s, ctx, m.id, at, 'empty')
      else Object.assign(b, { on: at, until: ctx.time + HOLD })
    }
  },

  stats(s, ctx) {
    const rate = (meter: RateMeter) => meter.rate(ctx.time, 10)
    const row = (node: string, label: string, n: number, more: Partial<Stat> = {}): Stat => ({ node, label, value: num(n), num: n, ...more })
    const subs = upApps(ctx).length
    return [
      ...BROWSERS.flatMap((id) => {
        const b = s.browsers[id]
        const wait = b.delays.length ? b.delays.reduce((x, y) => x + y, 0) / b.delays.length : 0
        const link = b.on
          ? `${s.mode === 'ws' ? 'WebSocket to' : 'waiting on'} ${b.on.replace('app', 'APP SERVER ')}`
          : b.tries ? `reconnecting, try ${b.tries}` : s.mode === 'poll' ? `asks every ${p(ctx.params, 'interval', 2)} s` : s.mode === 'ws' ? 'connecting' : 'asking again'
        return [
          row(id, 'Requests sent / s', rate(b.sent)),
          row(id, 'Update delay', wait, { value: b.delays.length ? `${num(wait)} s` : '–', tone: wait > 3 ? 'bad' : 'neutral' }),
          row(id, 'Connection', b.on ? 1 : 0, { value: link, tone: b.tries ? 'bad' : 'neutral' }),
        ]
      }),
      ...APPS.flatMap((id) => [
        row(id, 'Requests / s', ctx.failed.has(id) ? 0 : rate(s.asked[id])),
        row(id, 'Empty answers / s', ctx.failed.has(id) ? 0 : rate(s.empty[id])),
        row(id, 'Open connections', held(s, id), { tone: held(s, id) ? 'good' : 'neutral' }),
      ]),
      row('lb', 'Requests / s', BROWSERS.reduce((sum, id) => sum + rate(s.browsers[id].sent), 0)),
      row('lb', 'Failed / s', rate(s.failed), { tone: rate(s.failed) ? 'bad' : 'neutral' }),
      row('lb', 'Open connections', APPS.reduce((sum, id) => sum + held(s, id), 0)),
      row('bus', 'Subscribed servers', subs, { value: `${subs} of ${APPS.length}`, tone: subs ? 'neutral' : 'bad' }),
      row('orders', 'Updates published / min', p(ctx.params, 'updates', 12) * ctx.traffic),
    ]
  },
}
