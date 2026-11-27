import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Design a payment system: customers pay 25 dollars each. The payment service saves the payment ("created"),
 * asks the PSP to charge the card, and books it in a double-entry ledger: a debit and an equal credit.
 *
 * A chosen share of PSP answers come after the service stopped waiting: the charge WAS made, only the answer is
 * late. With idempotency keys the payment becomes "unknown" and the service asks again with the same key (up to
 * MAX_TRIES times): the PSP repeats its first answer and charges nothing. Without keys a second call would be a
 * second charge, so the service calls the timeout a failure, and the customer, told so, pays again.
 *
 * Each charge also sends a webhook through the queue to the worker, which skips event ids it has seen, refuses to
 * move a failed payment, and books one still created or unknown. Every RECON_EVERY seconds the reconciliation job
 * compares the PSP's settlement file with the ledger, and refunds a final payment charged but never booked.
 */
const [PRICE, MAX_TRIES, RECON_EVERY, CUTOFF, DUPLICATES] = [25, 3, 10, 5, 0.4]
/** Webhooks the worker handles at once. Packets move fast, the worker's faster still, to keep the stage readable. */
const [AT_ONCE, FAST, WORKER] = [16, 2.5, 3.5]

type State = 'created' | 'unknown' | 'captured' | 'failed'
interface Pay { id: number; state: State; tries: number; charged: number; booked: number; at: number; answered: boolean; again: number }
interface Hook { pay: Pay; evt: number; at: number }
const METERS = ['payments', 'again', 'paid', 'unknown', 'failed', 'refused', 'charges', 'late', 'entries', 'hooks', 'dupes', 'booked'] as const
type Meter = (typeof METERS)[number]
interface S {
  acc: { t: number }; recon: { t: number }; next: number; nextEvt: number; busy: number; pays: Map<number, Pay>
  /** Webhooks the PSP will send, each at its own time, and webhooks waiting in the queue. */
  outbox: Hook[]; queue: Hook[]; seen: Set<number>
  n: { twice: number; refusedFailed: number; charged: number; booked: number; lastRun: number; found: number }
  rates: Record<Meter, RateMeter>
}
const go = (ctx: SimContext, hops: string[], color: string, meta: Record<string, unknown>, extra: object = {}) => ctx.emit({ hops, color, speed: FAST, meta, ...extra })
const toLedger = (ctx: SimContext, from: string, meta: Record<string, unknown>) =>
  go(ctx, [from, 'ledger'], COLORS.sync, meta, { back: true, dropAt: ctx.failed.has('ledger') ? 1 : undefined, speed: from === 'worker' ? WORKER : FAST })
const final = (pay: Pay) => pay.state === 'captured' || pay.state === 'failed'
function newPayment(s: S, ctx: SimContext, again = 0, delay = 0) {
  const pay: Pay = { id: s.next++, state: 'created', tries: 0, charged: 0, booked: 0, at: ctx.time + delay, answered: false, again }
  s.pays.set(pay.id, pay)
  s.rates[again ? 'again' : 'payments'].mark(ctx.time)
  go(ctx, ['app', 'pay'], again ? COLORS.miss : COLORS.request, { kind: 'post', pay }, { delay })
}
const charge = (ctx: SimContext, pay: Pay, delay = 0) => go(ctx, ['pay', 'psp'], ++pay.tries > 1 ? COLORS.miss : COLORS.write, { kind: 'charge', pay }, { delay })
function answer(s: S, ctx: SimContext, pay: Pay, ok: boolean) {
  if (pay.answered) return
  pay.answered = true
  if (ok) s.rates.paid.mark(ctx.time)
  go(ctx, ['pay', 'app'], ok ? COLORS.hit : COLORS.error, { kind: 'reply' }, { reply: true })
}
/** Move a payment to captured and write its two entries. Only the first writer books it. */
function book(s: S, ctx: SimContext, pay: Pay) {
  if (final(pay)) return false
  Object.assign(pay, { state: 'captured', booked: pay.booked + PRICE })
  s.n.booked += PRICE
  s.rates.entries.mark(ctx.time), s.rates.entries.mark(ctx.time)
  return true
}
export const paymentSystem: Scenario<S> = {
  init: () => ({
    acc: { t: 0 }, recon: { t: 0 }, next: 1, nextEvt: 1, busy: 0, pays: new Map(), outbox: [], queue: [], seen: new Set(),
    n: { twice: 0, refusedFailed: 0, charged: 0, booked: 0, lastRun: 0, found: 0 },
    rates: Object.fromEntries(METERS.map((m) => [m, new RateMeter()])) as Record<Meter, RateMeter>,
  }),
  tick(s, ctx, dt) {
    for (const [id, pay] of s.pays) if (ctx.time - pay.at > 60) s.pays.delete(id)
    every(s.acc, p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => newPayment(s, ctx))
    for (const hook of s.outbox.filter((h) => h.at <= ctx.time)) go(ctx, ['psp', 'queue'], COLORS.write, { kind: 'hook', hook })
    s.outbox = s.outbox.filter((h) => h.at > ctx.time)
    // The worker takes webhooks while it is up and can reach the ledger.
    while (!ctx.failed.has('worker') && !ctx.failed.has('ledger') && s.busy < AT_ONCE && s.queue[0]?.at <= ctx.time)
      s.busy++, go(ctx, ['queue', 'worker'], COLORS.sync, { kind: 'deliver', hook: s.queue.shift() }, { speed: WORKER })
    every(s.recon, 1 / RECON_EVERY, dt, () => go(ctx, ['recon', 'psp'], COLORS.sync, { kind: 'file' }, { back: true }))
  },
  onArrive(s, trip, ctx, dropped) {
    const { kind, pay, hook } = (trip.meta ?? {}) as { kind?: string; pay: Pay; hook: Hook }
    const keys = p(ctx.params, 'keys', true)
    if (kind === 'post') toLedger(ctx, 'pay', { kind: 'create', pay })
    else if ((kind === 'create' || kind === 'fail') && dropped) {
      if (kind === 'create') s.rates.refused.mark(ctx.time) // it cannot be saved, so it is not charged: 503
      answer(s, ctx, pay, false)
    } else if (kind === 'charge') {
      // With a key the PSP knows this payment: it sends the first result again and charges nothing.
      if (!keys || pay.charged === 0) {
        pay.charged += PRICE
        s.n.charged += PRICE, s.rates.charges.mark(ctx.time)
        if (pay.again === 1) s.n.twice++ // the payment marked failed was charged too
        const first = { pay, evt: s.nextEvt++, at: ctx.time + 1.5 + 1.5 * ctx.rand() }
        s.outbox.push(first)
        if (p(ctx.params, 'dupes', false) && ctx.rand() < DUPLICATES) s.outbox.push({ ...first, at: first.at + 1 + 2 * ctx.rand() })
      }
      go(ctx, ['psp', 'pay'], COLORS.hit, { kind: 'answer', pay }, { reply: true, dropAt: ctx.rand() < p(ctx.params, 'late', 10) / 100 ? 1 : undefined })
    } else if (kind === 'answer' && !final(pay)) {
      if (!dropped) return toLedger(ctx, 'pay', { kind: 'book', pay })
      s.rates.late.mark(ctx.time)
      pay.state = keys ? 'unknown' : 'failed' // without a key there is no safe way to ask again: the old design gives up
      if (!keys) return s.rates.failed.mark(ctx.time), toLedger(ctx, 'pay', { kind: 'fail', pay })
      if (pay.tries < MAX_TRIES) s.rates.unknown.mark(ctx.time), charge(ctx, pay, 1)
    } else if (kind === 'book' && !dropped) book(s, ctx, pay)
    else if (kind === 'hook') s.rates.hooks.mark(ctx.time), s.queue.push({ ...hook, at: ctx.time })
    else if (kind === 'deliver') {
      if (ctx.failed.has('worker')) return void (s.busy--, s.queue.unshift(hook))
      toLedger(ctx, 'worker', { kind: 'apply', hook })
    } else if (kind === 'apply') {
      s.busy--
      if (dropped) return void s.queue.unshift({ ...hook, at: ctx.time + 3 }) // not acknowledged: delivered again later
      if (s.seen.has(hook.evt)) return s.rates.dupes.mark(ctx.time)
      s.seen.add(hook.evt)
      if (hook.pay.state === 'failed') s.n.refusedFailed++
      else if (book(s, ctx, hook.pay)) s.rates.booked.mark(ctx.time), answer(s, ctx, hook.pay, true)
    } else if (kind === 'compare' && !dropped) {
      let found = 0
      for (const pay of s.pays.values()) {
        if (ctx.time - pay.at < CUTOFF || pay.charged <= pay.booked || !final(pay)) continue
        if (++found <= 3) go(ctx, ['recon', 'psp'], COLORS.write, { kind: 'refund' }, { delay: 0.3 * found }) // charged, not booked: refund
        s.n.charged -= pay.charged - pay.booked
        pay.charged = pay.booked
      }
      Object.assign(s.n, { lastRun: found, found: s.n.found + found })
    }
  },
  onReturn(s, trip, ctx) {
    const { kind, pay } = (trip.meta ?? {}) as { kind?: string; pay: Pay }
    if (kind === 'create') charge(ctx, pay)
    else if (kind === 'book') answer(s, ctx, pay, true)
    else if (kind === 'file') toLedger(ctx, 'recon', { kind: 'compare' })
    else if (kind === 'fail') {
      answer(s, ctx, pay, false)
      if (pay.again < 2) newPayment(s, ctx, pay.again + 1, 1) // told "payment failed", the customer pays again
    }
  },
  stats(s, ctx) {
    const rate = (node: string, label: string, m: Meter, tone?: 'good' | 'bad', n = s.rates[m].rate(ctx.time)) => ({ node, label, value: num(n), num: n, tone: n > 0 ? tone : undefined })
    const count = (node: string, label: string, n: number, bad = n > 0) => ({ node, label, value: String(n), num: n, tone: bad ? ('bad' as const) : undefined })
    const money = (node: string, label: string, n: number) => ({ node, label, value: `$${n.toLocaleString('en-US')}`, num: n })
    return [
      rate('app', 'Payments / s', 'payments'), rate('app', 'Paid again by hand / s', 'again', 'bad'),
      rate('pay', 'Paid / s', 'paid', 'good'), rate('pay', 'Unknown, asked again / s', 'unknown'),
      rate('pay', 'Marked failed / s', 'failed', 'bad'), rate('pay', 'Refused (503) / s', 'refused', 'bad'),
      rate('psp', 'Charges / s', 'charges'), rate('psp', 'Answers too late / s', 'late'),
      count('psp', 'Customers charged twice', s.n.twice), money('psp', 'Money charged', s.n.charged),
      rate('ledger', 'Entries / s', 'entries'), money('ledger', 'Money booked', s.n.booked),
      { node: 'ledger', label: 'Debits − credits', value: '$0', num: 0, tone: 'good' as const },
      count('queue', 'Webhooks waiting', s.queue.length, s.queue.length > 10), rate('queue', 'Webhooks in / s', 'hooks'),
      rate('worker', 'Booked from webhook / s', 'booked'), rate('worker', 'Duplicates skipped / s', 'dupes'), count('worker', 'Refused: failed is final', s.n.refusedFailed),
      count('recon', 'Mismatches, last run', s.n.lastRun), count('recon', 'Mismatches found, total', s.n.found),
    ]
  },
}
