import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Idempotency: customers pay 25 dollars each, and some answers are lost on the way back to the phone.
 *
 * A payment is one POST from the phone to the payment API. The API goes to the database first. With an
 * idempotency key it stores the key there, and the database lets a key be stored only once. Without a key it
 * only saves a new payment row. If the key was not there yet, the API charges the card at the payment provider
 * and answers. A chosen share of answers never reaches the phone. The phone cannot know whether the card was
 * charged, so it waits a moment and sends the same payment again: at most MAX_TRIES times in all, then the
 * app gives up and tells the customer to look at their orders.
 *
 * With a key, the database already holds the key of a repeat, so the API sends the stored answer and nothing
 * is charged again. Without a key every repeat looks like a new payment and is charged again. Keys are
 * deleted after KEEP seconds, which stands for the day or so a real API keeps them. With the API down a
 * payment never arrives, and with the database down the API cannot check or save anything, so it refuses the
 * payment with a 503: in both cases nothing is charged. Reading the stored answer is drawn as part of the
 * key check, and so is saving the payment.
 */
const PRICE = 25
const KEEP = 30
const MAX_TRIES = 5
/** Seconds the phone waits after a lost or refused answer before it sends the payment again. */
const RETRY_AFTER = 1
/** Packets move faster than normal, so the four trips of one payment stay easy to follow. */
const FAST = 2

/** One payment: how often the phone has sent it, and how often the card was charged for it (it should be once). */
interface Pay {
  id: number
  tries: number
  charges: number
}

type Meter = 'payments' | 'retries' | 'charges' | 'doubles' | 'stored' | 'refused'

interface S {
  acc: { t: number }
  next: number
  /** Idempotency keys in the database, with the time each was stored (oldest first). */
  keys: Map<number, number>
  owed: number
  taken: number
  /** Customers whose card was charged more than once. */
  twice: number
  rates: Record<Meter, RateMeter>
}

/** Phone → API: the payment. A retry is the same payment again, and with a key the same key. */
const send = (pay: Pay, ctx: SimContext, delay = 0) =>
  ctx.emit({ hops: ['phone', 'api'], color: pay.tries > 1 ? COLORS.miss : COLORS.request, speed: FAST, delay, dropAt: ctx.failed.has('api') ? 1 : undefined, meta: { kind: 'post', pay } })

/** The phone has no usable answer: it waits, then sends the same payment again. */
function retry(s: S, pay: Pay, ctx: SimContext) {
  if (pay.tries >= MAX_TRIES) return
  pay.tries++
  s.rates.retries.mark(ctx.time)
  send(pay, ctx, RETRY_AFTER)
}

/** API → phone: 201 with the payment, or 503. A 201 may be lost on the way: it then flashes red at the phone. */
function answer(s: S, pay: Pay, ctx: SimContext, ok: boolean) {
  if (!ok) s.rates.refused.mark(ctx.time)
  const lost = ok && ctx.rand() < p(ctx.params, 'lost', 20) / 100
  ctx.emit({ hops: ['api', 'phone'], color: ok ? COLORS.hit : COLORS.error, speed: FAST, reply: true, dropAt: lost ? 1 : undefined, meta: { kind: ok ? 'answer' : 'refusal', pay } })
}

export const idempotency: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    next: 1,
    keys: new Map(),
    owed: 0,
    taken: 0,
    twice: 0,
    rates: { payments: new RateMeter(), retries: new RateMeter(), charges: new RateMeter(), doubles: new RateMeter(), stored: new RateMeter(), refused: new RateMeter() },
  }),

  tick(s, ctx, dt) {
    // Old keys are deleted, as a nightly clean-up job would do.
    for (const [key, at] of s.keys) {
      if (ctx.time - at <= KEEP) break
      s.keys.delete(key)
    }
    every(s.acc, p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => {
      s.rates.payments.mark(ctx.time)
      send({ id: s.next++, tries: 1, charges: 0 }, ctx)
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const pay = trip.meta?.pay as Pay | undefined
    if (!pay) return
    const kind = trip.meta!.kind
    if (kind === 'post') {
      // The API is down: the payment never arrived, so nothing happened. To the phone it looks like a lost answer.
      if (dropped || ctx.failed.has('api')) return retry(s, pay, ctx)
      ctx.emit({ hops: ['api', 'db'], color: COLORS.sync, speed: FAST, back: true, dropAt: ctx.failed.has('db') ? 1 : undefined, meta: { kind: 'key', pay } })
    } else if (kind === 'key') {
      // The database is down: the API cannot tell a repeat from a new payment, so it charges nothing.
      if (dropped) return answer(s, pay, ctx, false)
      const keyed = p(ctx.params, 'keys', true)
      trip.meta!.seen = keyed && s.keys.has(pay.id)
      // INSERT ... ON CONFLICT DO NOTHING: the first copy stores the key, every later copy finds it there.
      if (keyed && !trip.meta!.seen) s.keys.set(pay.id, ctx.time)
    } else if (kind === 'charge') {
      pay.charges++
      s.rates.charges.mark(ctx.time)
      s.taken += PRICE
      if (pay.charges === 1) s.owed += PRICE
      else s.rates.doubles.mark(ctx.time)
      if (pay.charges === 2) s.twice++
    } else if (dropped || kind === 'refusal') {
      retry(s, pay, ctx)
    }
  },

  onReturn(s, trip, ctx) {
    const pay = trip.meta?.pay as Pay
    if (trip.meta?.kind === 'charge') return answer(s, pay, ctx, true)
    if (!trip.meta?.seen) return ctx.emit({ hops: ['api', 'bank'], color: COLORS.write, speed: FAST, back: true, meta: { kind: 'charge', pay } })
    // A repeat: the stored answer goes back, and the payment provider is not asked again.
    s.rates.stored.mark(ctx.time)
    answer(s, pay, ctx, true)
  },

  stats(s, ctx) {
    const rate = (m: Meter) => s.rates[m].rate(ctx.time)
    const perSecond = (node: string, label: string, n: number, tone?: 'good' | 'bad') => ({ node, label, value: num(n), num: n, tone: n > 0 ? tone : undefined })
    const money = (n: number) => `$${n.toLocaleString('en-US')}`
    const doubles = rate('doubles') > 0 ? 'bad' : 'neutral'
    return [
      perSecond('phone', 'Payments / s', rate('payments')),
      perSecond('phone', 'Retries / s', rate('retries')),
      perSecond('api', 'Requests / s', ctx.flow('api')),
      perSecond('api', 'Stored answers sent / s', rate('stored'), 'good'),
      perSecond('api', 'Refused (503) / s', rate('refused'), 'bad'),
      perSecond('db', 'Queries / s', ctx.flow('db')),
      { node: 'db', label: 'Keys stored', value: String(s.keys.size), num: s.keys.size },
      perSecond('bank', 'Charges / s', rate('charges')),
      { node: 'bank', label: 'Customers charged twice', value: String(s.twice), num: s.twice, tone: doubles },
      { node: 'bank', label: 'Money owed', value: money(s.owed), num: s.owed },
      { node: 'bank', label: 'Money taken', value: money(s.taken), num: s.taken, tone: doubles },
    ]
  },
}
