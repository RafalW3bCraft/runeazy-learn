import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Timeouts, retries and backoff: the checkout service (the caller) depends on the payment service.
 *
 * Customers send 2 cart views and 3 orders a second. The checkout service has SLOTS workers. A cart view needs
 * a free worker for a moment. An order keeps its worker until the payment service has answered or every try has
 * failed. When every worker is waiting, the checkout service turns everything away, cart views too.
 *
 * The payment service works on WORKERS calls at once and lets LINE more wait. A call takes between half and one
 * and a half times "Payment answer time". It works through every call it accepted, also those whose caller has
 * stopped waiting. Every GLITCH_EVERY seconds it has a brief glitch and refuses new calls for GLITCH seconds.
 * Taken down, it answers nothing at all.
 *
 * A try fails when it is refused, or when no answer has come "Timeout" seconds after the call arrived. The
 * checkout service then tries again, up to "Retries" times: at once, or after a backoff of 1 s, 2 s, then 4 s,
 * of which a random part, up to half, is cut off (the jitter).
 */
const ORDERS = 3
const CARTS = 2
const SLOTS = 30
const WORKERS = 10
const LINE = 15
const GLITCH_EVERY = 6
const GLITCH = 1.2
/** Packets from the customers, and calls between the two services, move faster than normal. */
const FAST = 1.6
const CALL = 6

/**
 * An order that holds a worker of the checkout service. `tries`: tries sent so far. `deadline`: when the try
 * that is out now times out. `retryAt`: when the next try is due. Both are Infinity while there is none.
 */
type Order = { id: number; tries: number; deadline: number; retryAt: number }
/** A call at the payment service: which order, which try of it, and when the work on it is done. */
type Call = { order: number; n: number; finish: number }
const COUNTED = ['arriving', 'done', 'failed', 'away', 'late'] as const
type Counted = (typeof COUNTED)[number]
interface S {
  orders: { t: number }
  carts: { t: number }
  nextId: number
  open: Map<number, Order>
  working: Call[]
  line: Call[]
  meter: Record<Counted, RateMeter>
}

const glitch = (t: number) => t % GLITCH_EVERY > GLITCH_EVERY - GLITCH
const answer = (ctx: SimContext, ok: boolean) => ctx.emit({ hops: ['checkout', 'gateway', 'client'], color: ok ? COLORS.hit : COLORS.error, speed: FAST, reply: true })

/** Send the next try of an order to the payment service. */
function call(o: Order, ctx: SimContext) {
  o.tries++
  o.deadline = o.retryAt = Infinity
  const color = o.tries > 1 ? COLORS.miss : COLORS.write
  ctx.emit({ hops: ['checkout', 'payment'], color, speed: CALL, dropAt: ctx.failed.has('payment') ? 1 : undefined, meta: { kind: 'call', id: o.id } })
}

/** A try failed: plan the next one, or give up and tell the customer. */
function tryFailed(s: S, o: Order, ctx: SimContext) {
  o.deadline = Infinity
  if (o.tries > p(ctx.params, 'retries', 2)) {
    s.open.delete(o.id)
    s.meter.failed.mark(ctx.time)
    return answer(ctx, false)
  }
  const backoff = Math.min(4, 2 ** (o.tries - 1)) * (0.5 + 0.5 * ctx.rand())
  o.retryAt = ctx.time + (p(ctx.params, 'backoff', true) ? backoff : 0)
}

export const timeoutsRetries: Scenario<S> = {
  init: () => {
    const meter = Object.fromEntries(COUNTED.map((name) => [name, new RateMeter()])) as Record<Counted, RateMeter>
    return { orders: { t: 0 }, carts: { t: 0 }, nextId: 1, open: new Map(), working: [], line: [], meter }
  },

  tick(s, ctx, dt) {
    if (ctx.failed.has('payment')) s.working = s.line = [] // whatever it held is lost with it
    for (const c of s.working.filter((c) => c.finish <= ctx.time)) {
      const o = s.open.get(c.order)
      // Work that is finished after its caller has stopped waiting is thrown away.
      if (!o || o.tries !== c.n || o.deadline === Infinity) s.meter.late.mark(ctx.time)
      else {
        o.deadline = Infinity
        ctx.emit({ hops: ['payment', 'checkout'], color: COLORS.hit, speed: CALL, reply: true, meta: { kind: 'ok', id: o.id } })
      }
    }
    s.working = s.working.filter((c) => c.finish > ctx.time)
    const work = p(ctx.params, 'slow', 0.2)
    while (s.line.length && s.working.length < WORKERS) s.working.push({ ...s.line.shift()!, finish: ctx.time + work * (0.5 + ctx.rand()) })

    for (const o of [...s.open.values()]) {
      if (o.deadline <= ctx.time) tryFailed(s, o, ctx) // timed out
      else if (o.retryAt <= ctx.time) call(o, ctx)
    }
    const send = (kind: string, color: string) => ctx.emit({ hops: ['client', 'gateway', 'checkout'], color, speed: FAST, meta: { kind } })
    every(s.orders, ORDERS * ctx.traffic, dt, () => send('order', COLORS.write))
    every(s.carts, CARTS * ctx.traffic, dt, () => send('cart', COLORS.request))
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    const o = s.open.get(trip.meta?.id as number)
    if (kind === 'order' || kind === 'cart') {
      // Every worker is waiting for the payment service: nothing else gets done.
      if (s.open.size >= SLOTS) {
        s.meter.away.mark(ctx.time)
        return answer(ctx, false)
      }
      if (kind === 'cart') return answer(ctx, true)
      const order: Order = { id: s.nextId++, tries: 0, deadline: Infinity, retryAt: Infinity }
      s.open.set(order.id, order)
      call(order, ctx)
    } else if (kind === 'call' && o) {
      s.meter.arriving.mark(ctx.time)
      o.deadline = ctx.time + p(ctx.params, 'timeout', 1)
      if (dropped) return // it is down: no answer will ever come, and only the timeout ends the wait
      if (glitch(ctx.time) || s.line.length >= LINE) {
        // Refused: the caller knows at once and need not wait for the timeout.
        ctx.emit({ hops: ['payment', 'checkout'], color: COLORS.error, speed: CALL, reply: true })
        return tryFailed(s, o, ctx)
      }
      s.line.push({ order: o.id, n: o.tries, finish: 0 })
    } else if (kind === 'ok' && o) {
      s.open.delete(o.id)
      s.meter.done.mark(ctx.time)
      answer(ctx, true)
    }
  },

  loads: (s) => ({ payment: s.line.length / LINE, checkout: s.open.size / SLOTS }),

  stats(s, ctx) {
    const down = ctx.failed.has('payment')
    const [arriving, done, failed, away, late] = COUNTED.map((name) => s.meter[name].rate(ctx.time))
    const can = down ? 0 : WORKERS / p(ctx.params, 'slow', 0.2)
    return [
      { node: 'checkout', label: 'Workers waiting', value: `${s.open.size} of ${SLOTS}`, num: s.open.size, tone: s.open.size >= SLOTS ? 'bad' : 'neutral' },
      { node: 'checkout', label: 'Orders completed / s', value: num(done), num: done, tone: done > 0 && !failed && !away ? 'good' : 'neutral' },
      { node: 'checkout', label: 'Orders failed / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
      { node: 'checkout', label: 'Turned away / s', value: num(away), num: away, tone: away ? 'bad' : 'neutral' },
      { node: 'payment', label: 'Calls arriving / s', value: num(arriving), num: arriving, tone: arriving > can ? 'bad' : 'neutral' },
      { node: 'payment', label: 'Can serve / s', value: down ? '0 (down)' : num(can), num: can, tone: down ? 'bad' : 'neutral' },
      { node: 'payment', label: 'Waiting in line', value: `${s.line.length} of ${LINE}`, num: s.line.length, tone: s.line.length >= LINE ? 'bad' : 'neutral' },
      { node: 'payment', label: 'Answered too late / s', value: num(late), num: late, tone: late ? 'bad' : 'neutral' },
    ]
  },
}
