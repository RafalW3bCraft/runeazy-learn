import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Sagas: one order runs as three local transactions in three services, driven by a saga orchestrator.
 *
 * The customer's order reaches the order service, which saves it as PENDING and hands it to the orchestrator.
 * The orchestrator runs the steps one after another: reserve the mug (stock service), charge the card
 * (payment service), book a courier (shipping service). Each step commits in its own service's database.
 * When all three are done, the orchestrator tells the order service, which confirms the order.
 *
 * "Step that fails" makes 1 order in 3 fail at that step: the service refuses it (out of stock, card
 * declined, no courier), as the call arrives. A service that is down does not answer: the orchestrator tries the step again after
 * RETRY_AFTER seconds, MAX_TRIES times in all, and then treats it as failed. When a step fails and
 * "Compensate on failure" is on, the orchestrator runs the undo of every step that succeeded, newest first
 * (refund, release the mug), retrying each undo until it is done, and only then cancels the order. With it
 * off, the order is cancelled at once and whatever the earlier steps did stays done: money taken and mugs
 * held for orders that failed.
 */
const STEPS = ['stock', 'payment', 'shipping'] as const
type Step = (typeof STEPS)[number]
const PRICE = 25
const FAIL_SHARE = 1 / 3
const MAX_TRIES = 3
const RETRY_AFTER = 1
const FAST = 2 // packets move faster than normal, so one order's seven trips stay easy to follow

/**
 * One order's saga. `step`: index in STEPS of the step being run. `refused`: the service said no to this try (a
 * business failure, not an outage). `done`: steps committed and not undone. `undo`: undos to run, newest first.
 */
type Order = { step: number; tries: number; refused: boolean; done: Step[]; undo: Step[]; undoing: boolean }

const METERS = ['completed', 'cancelled', 'retries', 'undos', 'reserved', 'released', 'charges', 'refunds', 'booked', 'noStock', 'declined', 'noCourier'] as const
type Meter = (typeof METERS)[number]
/**
 * Failures and what follows them come about 0.7 a second, and counted over the usual 3 s that reads anything
 * from 0 to 1.7. They are counted over 6 s, as a dashboard counts rare events over a longer window.
 */
const RARE: readonly Meter[] = ['cancelled', 'undos', 'released', 'refunds', 'noStock', 'declined', 'noCourier']

/** `waiting`: calls to send again after a service did not answer. `kept` and `held`: dollars and mugs. */
interface S {
  acc: { t: number }
  waiting: { at: number; o: Order }[]
  m: Record<Meter, RateMeter>
  pending: number
  running: number
  halfDone: number
  kept: number
  held: number
}

/** Send the orchestrator's next call for this order: the current step, or the next undo. */
function call(o: Order, ctx: SimContext) {
  const svc = o.undoing ? o.undo[0] : STEPS[o.step]
  const down = ctx.failed.has(svc)
  o.refused = false // the service decides when the call arrives: see onArrive
  const color = o.undoing ? COLORS.miss : COLORS.write
  ctx.emit({ hops: ['orch', svc], color, back: true, backColor: COLORS.hit, speed: FAST, dropAt: down ? 1 : undefined, meta: { kind: o.undoing ? 'undo' : 'step', o } })
}

/** A step failed for good: undo what was done, newest first, or (compensation off) leave it as it is. */
function fail(s: S, o: Order, ctx: SimContext) {
  if (p(ctx.params, 'undo', true) && o.done.length) {
    o.undoing = true
    o.undo = [...o.done].reverse()
    return call(o, ctx)
  }
  finish(s, o, ctx, false)
}

/** The saga is over: tell the order service to confirm or cancel the order. */
function finish(s: S, o: Order, ctx: SimContext, ok: boolean) {
  s.running--
  if (!ok && o.done.length) {
    s.halfDone++
    if (o.done.includes('payment')) s.kept += PRICE
    if (o.done.includes('stock')) s.held++
  }
  ctx.emit({ hops: ['orch', 'order'], color: COLORS.sync, speed: FAST, reply: true, meta: { kind: ok ? 'confirm' : 'cancel' } })
}

export const sagas: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, pending: 0, running: 0, waiting: [], halfDone: 0, kept: 0, held: 0, m: Object.fromEntries(METERS.map((k) => [k, new RateMeter()])) as Record<Meter, RateMeter> }),

  tick(s, ctx, dt) {
    const due = s.waiting.filter((w) => w.at <= ctx.time)
    s.waiting = s.waiting.filter((w) => w.at > ctx.time)
    for (const w of due) call(w.o, ctx)
    every(s.acc, p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => ctx.emit({ hops: ['customer', 'order'], color: COLORS.request, speed: FAST, meta: { kind: 'order' } }))
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    const o = trip.meta?.o as Order | undefined
    if (kind === 'order') {
      s.pending++ // saved as PENDING: the customer sees "Processing"
      ctx.emit({ hops: ['order', 'orch'], color: COLORS.request, speed: FAST, meta: { kind: 'start' } })
    } else if (kind === 'start') {
      s.running++
      call({ step: 0, tries: 0, refused: false, done: [], undo: [], undoing: false }, ctx)
    } else if (kind === 'confirm' || kind === 'cancel') {
      s.pending--
      s.m[kind === 'confirm' ? 'completed' : 'cancelled'].mark(ctx.time)
      ctx.emit({ hops: ['order', 'customer'], color: kind === 'confirm' ? COLORS.hit : COLORS.error, speed: FAST, reply: true })
    } else if (o && dropped) {
      // The service is down. An undo is retried until it is done; a step gives up after MAX_TRIES.
      if (kind === 'step' && ++o.tries >= MAX_TRIES) return fail(s, o, ctx)
      s.m.retries.mark(ctx.time)
      s.waiting.push({ at: ctx.time + RETRY_AFTER, o })
    } else if (o && kind === 'step') {
      const svc = STEPS[o.step]
      // The service refuses (or not) as it is when the call arrives, so a call already on its way when "Step that
      // fails" changes is judged by the new setting.
      o.refused = p(ctx.params, 'fail', 'none') === svc && ctx.rand() < FAIL_SHARE
      if (o.refused) {
        trip.backColor = COLORS.error
        return s.m[svc === 'stock' ? 'noStock' : svc === 'payment' ? 'declined' : 'noCourier'].mark(ctx.time)
      }
      o.done.push(svc) // the service's own local transaction commits here
      s.m[svc === 'stock' ? 'reserved' : svc === 'payment' ? 'charges' : 'booked'].mark(ctx.time)
    } else if (o && kind === 'undo') {
      const svc = o.undo.shift()!
      o.done = o.done.filter((d) => d !== svc)
      s.m.undos.mark(ctx.time)
      s.m[svc === 'payment' ? 'refunds' : 'released'].mark(ctx.time)
    }
  },

  onReturn(s, trip, ctx) {
    const o = trip.meta?.o as Order
    if (trip.meta?.kind === 'undo') return o.undo.length ? call(o, ctx) : finish(s, o, ctx, false)
    if (o.refused) return fail(s, o, ctx)
    o.step++
    o.tries = 0
    if (o.step < STEPS.length) call(o, ctx)
    else finish(s, o, ctx, true)
  },

  stats(s, ctx) {
    const perSecond = (node: string, label: string, m: Meter, tone?: 'good' | 'bad', n = s.m[m].rate(ctx.time, RARE.includes(m) ? 6 : 3)) => ({ node, label, value: num(n), num: n, tone: n > 0 ? tone : undefined })
    const lost = (node: string, label: string, n: number, value = String(n)) => ({ node, label, value, num: n, tone: n > 0 ? ('bad' as const) : undefined })
    return [
      perSecond('order', 'Orders completed / s', 'completed', 'good'),
      perSecond('order', 'Orders cancelled / s', 'cancelled'),
      { node: 'order', label: 'Orders pending', value: String(s.pending), num: s.pending },
      { node: 'orch', label: 'Sagas running', value: String(s.running), num: s.running },
      perSecond('orch', 'Retries / s', 'retries'),
      perSecond('orch', 'Undo steps / s', 'undos'),
      lost('orch', 'Orders left half-done', s.halfDone),
      perSecond('stock', 'Reserved / s', 'reserved'),
      perSecond('stock', 'Released / s', 'released'),
      perSecond('stock', 'Out of stock / s', 'noStock', 'bad'),
      lost('stock', 'Held for failed orders', s.held),
      perSecond('payment', 'Charges / s', 'charges'),
      perSecond('payment', 'Refunds / s', 'refunds'),
      perSecond('payment', 'Declined / s', 'declined', 'bad'),
      lost('payment', 'Taken for failed orders', s.kept, `$${s.kept.toLocaleString('en-US')}`),
      perSecond('shipping', 'Booked / s', 'booked'),
      perSecond('shipping', 'No courier / s', 'noCourier', 'bad'),
    ]
  },
}
