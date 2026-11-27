import type { Params } from '../../types'
import type { Scenario, Stat } from '../types'
import { COLORS, RateMeter, every, num, p, travelTime } from '../types'

/**
 * Publish and subscribe: every order is one "order placed" event, and three services each need to hear of it.
 *
 * With "Publish to a topic" on, the order service writes the event to the orders topic (Kafka) and answers the
 * customer at once. Each subscriber (email, inventory, analytics) has its own position in the topic. It fetches
 * one event at a time, as fast as it can work. The events it has not fetched yet are its lag. A subscriber that
 * is slow or down holds nobody up: its lag grows, and it works through it when it can. An event that was on
 * its way to a subscriber when it went down is delivered again later, so nothing is missed.
 *
 * With the control off, the order service calls the three services itself and waits for all three answers
 * before it answers the customer. A call to a service that is down, or that would take longer than TIMEOUT,
 * fails, and the order fails with it. Each service answers one call at a time. Its reading of the topic runs on
 * its own consumer thread, so events it still has to read never hold up a call. The topic keeps every event
 * here: retention is not modelled.
 */
const SUBS = ['email', 'inventory', 'analytics']
/** Milliseconds a service needs for one event or one call. The email service has a control for it. */
const WORK_MS: Record<string, number> = { inventory: 100, analytics: 80 }
/** Milliseconds the order service needs itself: save the order, and publish the event or start the calls. */
const ORDER_MS = 20
/** Seconds the order service waits for a direct call before it gives up. */
const TIMEOUT = 2
/** Packets move faster than normal, and direct calls faster still, so the long cables stay readable. */
const FAST = 2
const CALL = 3

interface Sub {
  /** Events in the topic that this subscriber has not fetched yet. */
  lag: number
  /** When its consumer finishes the event it is working on. */
  freeAt: number
  /** When it finishes the direct calls it already has. */
  callsFreeAt: number
  handled: RateMeter
}

interface S {
  acc: { t: number }
  subs: Record<string, Sub>
  /** Orders taken lately: when, and the milliseconds each took as the customer saw it. */
  times: { t: number; ms: number }[]
  taken: RateMeter
  failed: RateMeter
  published: RateMeter
  delivered: RateMeter
}

const workOf = (id: string, params: Params) => (id === 'email' ? p(params, 'emailMs', 200) : WORK_MS[id]) / 1000

export const pubSub: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    subs: Object.fromEntries(SUBS.map((id) => [id, { lag: 0, freeAt: 0, callsFreeAt: 0, handled: new RateMeter() }])),
    times: [],
    taken: new RateMeter(),
    failed: new RateMeter(),
    published: new RateMeter(),
    delivered: new RateMeter(),
  }),

  tick(s, ctx, dt) {
    // A subscriber that is up fetches its next event as soon as it has finished the one before.
    for (const id of SUBS) {
      const sub = s.subs[id]
      if (ctx.failed.has(id)) continue
      while (sub.lag > 0 && sub.freeAt <= ctx.time) {
        sub.lag--
        sub.freeAt = Math.max(sub.freeAt, ctx.time - dt) + workOf(id, ctx.params)
        s.delivered.mark(ctx.time)
        ctx.emit({ hops: ['topic', id], color: COLORS.sync, speed: FAST, meta: { kind: 'copy', id } })
      }
    }
    const pubsub = p(ctx.params, 'pubsub', true)
    every(s.acc, p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => {
      // Publishing: the answer goes back as soon as the order service has the order. Direct calls: it waits.
      if (pubsub) ctx.emit({ hops: ['client', 'orders'], color: COLORS.request, back: true, backColor: COLORS.hit, speed: FAST, meta: { kind: 'order' } })
      else ctx.emit({ hops: ['client', 'orders'], color: COLORS.request, speed: FAST, meta: { kind: 'direct' } })
    })
    s.times = s.times.filter((o) => ctx.time - o.t <= 4)
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    const sub = s.subs[trip.meta?.id as string]
    if (kind === 'order') {
      s.times.push({ t: ctx.time, ms: ORDER_MS + 10 * ctx.rand() })
      ctx.emit({ hops: ['orders', 'topic'], color: COLORS.write, speed: FAST, meta: { kind: 'event' } })
    } else if (kind === 'event') {
      // One event in the topic is one more event for every subscriber to read.
      s.published.mark(ctx.time)
      for (const id of SUBS) s.subs[id].lag++
    } else if (kind === 'copy') {
      // It went down before the event reached it: the event was not handled, so it is still to be read.
      if (ctx.failed.has(trip.meta!.id as string)) sub.lag++
      else sub.handled.mark(ctx.time)
    } else if (kind === 'direct') {
      let [ok, slowest, back] = [true, 0, 0]
      for (const id of SUBS) {
        const wait = Math.max(ctx.time, s.subs[id].callsFreeAt) + workOf(id, ctx.params) - ctx.time
        const answers = !ctx.failed.has(id) && wait <= TIMEOUT
        if (answers) s.subs[id].callsFreeAt = ctx.time + wait
        else ok = false
        slowest = Math.max(slowest, answers ? wait : 0)
        back = Math.max(back, travelTime(ctx.scene, ['orders', id, 'orders'], CALL))
        ctx.emit({ hops: ['orders', id], color: COLORS.miss, speed: CALL, back: answers, dropAt: answers ? undefined : 1, meta: { kind: 'call', id } })
      }
      // The customer hears back only when the last call is back.
      const ms = ORDER_MS + slowest * 1000
      ctx.emit({ hops: ['orders', 'client'], color: ok ? COLORS.hit : COLORS.error, speed: FAST, delay: back, reply: true, meta: { kind: ok ? 'ok' : 'failed', ms } })
    } else if (kind === 'call' && !dropped) {
      sub.handled.mark(ctx.time)
    } else if (kind === 'ok') {
      s.taken.mark(ctx.time)
      s.times.push({ t: ctx.time, ms: trip.meta!.ms as number })
    } else if (kind === 'failed') {
      s.failed.mark(ctx.time)
    }
  },

  onReturn(s, trip, ctx) {
    if (trip.meta?.kind === 'order') s.taken.mark(ctx.time)
  },

  loads: (s) => ({ topic: Math.min(1, Math.max(...SUBS.map((id) => s.subs[id].lag)) / 40) }),

  stats(s, ctx) {
    const taken = s.taken.rate(ctx.time)
    const failed = s.failed.rate(ctx.time)
    const ms = s.times.length ? Math.round(s.times.reduce((a, o) => a + o.ms, 0) / s.times.length) : 0
    const published = s.published.rate(ctx.time)
    const delivered = s.delivered.rate(ctx.time)
    return [
      { node: 'orders', label: 'Orders taken / s', value: num(taken), num: taken, tone: taken > 0 && !failed ? 'good' : 'neutral' },
      { node: 'orders', label: 'Order time', value: s.times.length ? `${ms} ms` : '–', num: ms, tone: ms > 1000 ? 'bad' : 'neutral' },
      { node: 'orders', label: 'Failed / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
      { node: 'topic', label: 'Published / s', value: num(published), num: published },
      { node: 'topic', label: 'Delivered / s', value: num(delivered), num: delivered },
      ...SUBS.flatMap((id): Stat[] => {
        const { lag, handled } = s.subs[id]
        const rate = handled.rate(ctx.time)
        return [
          { node: id, label: 'Lag (events behind)', value: String(lag), num: lag, tone: lag >= 10 || ctx.failed.has(id) ? 'bad' : 'neutral' },
          { node: id, label: 'Handled / s', value: num(rate), num: rate },
        ]
      }),
    ]
  },
}
