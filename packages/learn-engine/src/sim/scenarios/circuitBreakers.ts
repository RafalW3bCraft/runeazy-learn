import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Circuit breakers and bulkheads: a product page API (Spring Boot on Tomcat) builds every page from three
 * services: reviews, recommendations and prices. A page holds one of the API's WORKERS until all three of its
 * calls, made side by side, are over; a page that finds every worker busy is turned away. A call is given up
 * after TIMEOUT seconds. A slow reviews service takes SLOW seconds, so every call to it times out. A service
 * that is down refuses calls at once.
 *
 * A bulkhead lets at most BULKHEAD calls to one service be in progress and refuses one more at once. A breaker
 * per service keeps the last WINDOW results. When half or more are failures (refused, timed out, or turned back
 * by the bulkhead) it opens: for OPEN_FOR seconds calls fail at once and are not sent. Then it is half-open:
 * TRIALS calls go through and the rest fail at once. If half or more trials fail it opens again, else it closes.
 * A failed call gets a fallback (no reviews, or bestsellers). A price has none: that page fails with a 503.
 */
const DEPS = ['reviews', 'recs', 'prices'] as const
type Dep = (typeof DEPS)[number]
const NAME: Record<Dep, string> = { reviews: 'reviews', recs: 'recommendations', prices: 'prices' }
const [WORKERS, TIMEOUT, SLOW, BULKHEAD, WINDOW, OPEN_FOR, TRIALS] = [20, 10, 15, 10, 10, 5, 3]
const [PAGE_SPEED, CALL_SPEED] = [2.5, 10]
interface Page { start: number; pending: number; fallback: boolean; failed: boolean }
interface Call { id: number; page: Page; dep: Dep; deadline: number; answerAt: number; trial: boolean }
interface Breaker { state: 'closed' | 'open' | 'half-open'; until: number; window: boolean[]; trials: boolean[]; sent: number }
/** `times`: when recent pages were answered, and how long each took. */
interface S { acc: { t: number }; next: number; busy: number; calls: Map<number, Call>; inUse: Record<Dep, number>; breakers: Record<Dep, Breaker>; meters: Record<string, RateMeter>; times: [number, number][] }

const closed = (): Breaker => ({ state: 'closed', until: 0, window: [], trials: [], sent: 0 })
const mark = (s: S, ctx: SimContext, name: string) => (s.meters[name] ??= new RateMeter()).mark(ctx.time)
const upper = (state: Breaker['state']) => state.replace('-', '_').toUpperCase()

function move(s: S, ctx: SimContext, dep: Dep, to: Breaker['state']) {
  const b = s.breakers[dep]
  ctx.log('api', `${clock(ctx.time)} CircuitBreaker '${NAME[dep]}' changed state from ${upper(b.state)} to ${upper(to)}`, to === 'open' ? 'err' : to === 'closed' ? 'ok' : 'warn')
  Object.assign(b, { state: to, until: ctx.time + OPEN_FOR, window: [], trials: [], sent: 0 })
}

/** The breaker hears how a call went: in its window while closed, as a trial while half-open. */
function record(s: S, ctx: SimContext, dep: Dep, trial: boolean, ok: boolean) {
  if (!p(ctx.params, 'breaker', true)) return
  const b = s.breakers[dep]
  if (b.state === 'closed' && !trial) {
    b.window = [...b.window, ok].slice(-WINDOW)
    if (b.window.length >= WINDOW && b.window.filter((x) => !x).length * 2 >= WINDOW) move(s, ctx, dep, 'open')
  } else if (b.state === 'half-open' && trial) {
    b.trials.push(ok)
    if (b.trials.length >= TRIALS) move(s, ctx, dep, b.trials.filter((x) => !x).length * 2 >= TRIALS ? 'open' : 'closed')
  }
}

/** One call of a page is over. After the last one the worker is free and the page goes back. */
function settle(s: S, ctx: SimContext, page: Page, dep: Dep, ok: boolean) {
  if (!ok && dep === 'prices') page.failed = true
  else if (!ok) page.fallback = true
  if (--page.pending > 0) return
  s.busy--
  mark(s, ctx, page.failed ? 'failed' : page.fallback ? 'fallback' : 'full')
  s.times.push([ctx.time, ctx.time - page.start])
  ctx.emit({ hops: ['api', 'gateway', 'client'], color: page.failed ? COLORS.error : page.fallback ? COLORS.miss : COLORS.hit, speed: PAGE_SPEED, reply: true })
}

function finish(s: S, ctx: SimContext, call: Call, ok: boolean) {
  s.calls.delete(call.id)
  s.inUse[call.dep]--
  if (ok) mark(s, ctx, `${call.dep}:ok`)
  record(s, ctx, call.dep, call.trial, ok)
  settle(s, ctx, call.page, call.dep, ok)
}

function startCall(s: S, ctx: SimContext, page: Page, dep: Dep) {
  const b = s.breakers[dep]
  const breaker = p(ctx.params, 'breaker', true)
  if (breaker && b.state === 'open' && ctx.time >= b.until) move(s, ctx, dep, 'half-open')
  const trial = breaker && b.state === 'half-open' && b.sent < TRIALS
  const fast = () => (mark(s, ctx, `${dep}:fast`), settle(s, ctx, page, dep, false))
  // Open, or half-open with every trial already out: fail at once, and send nothing.
  if (breaker && b.state !== 'closed' && !trial) return fast()
  if (trial) b.sent++
  if (p(ctx.params, 'bulkhead', true) && s.inUse[dep] >= BULKHEAD) return record(s, ctx, dep, trial, false), fast()
  s.inUse[dep]++
  const call: Call = { id: s.next++, page, dep, deadline: ctx.time + TIMEOUT, answerAt: Infinity, trial }
  s.calls.set(call.id, call)
  ctx.emit({ hops: ['api', dep], color: COLORS.sync, speed: CALL_SPEED, dropAt: ctx.failed.has(dep) ? 1 : undefined, meta: { kind: 'call', id: call.id } })
}

export const circuitBreakers: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, next: 1, busy: 0, calls: new Map(), times: [], meters: {}, inUse: { reviews: 0, recs: 0, prices: 0 }, breakers: { reviews: closed(), recs: closed(), prices: closed() } }),

  tick(s, ctx, dt) {
    if (!p(ctx.params, 'breaker', true)) for (const dep of DEPS) s.breakers[dep] = closed()
    for (const call of [...s.calls.values()]) {
      if (ctx.failed.has(call.dep)) call.answerAt = Infinity // a service that is down never answers
      if (ctx.time >= call.deadline) finish(s, ctx, call, false) // timed out: the worker stops waiting
      else if (ctx.time >= call.answerAt) {
        call.answerAt = Infinity
        ctx.emit({ hops: [call.dep, 'api'], color: COLORS.hit, speed: CALL_SPEED, reply: true, meta: { kind: 'answer', id: call.id } })
      }
    }
    s.times = s.times.filter(([t]) => ctx.time - t <= 5)
    every(s.acc, p(ctx.params, 'rps', 6) * ctx.traffic, dt, () =>
      ctx.emit({ hops: ['client', 'gateway', 'api'], color: COLORS.request, speed: PAGE_SPEED, meta: { kind: 'page' } }),
    )
  },

  onArrive(s, trip, ctx, dropped) {
    const call = s.calls.get(trip.meta?.id as number)
    if (trip.meta?.kind === 'page') {
      if (s.busy >= WORKERS) {
        mark(s, ctx, 'away')
        return ctx.emit({ hops: ['api', 'gateway', 'client'], color: COLORS.error, speed: PAGE_SPEED, reply: true })
      }
      s.busy++
      const page: Page = { start: ctx.time, pending: DEPS.length, fallback: false, failed: false }
      for (const dep of DEPS) startCall(s, ctx, page, dep)
    } else if (trip.meta?.kind === 'call' && call) {
      if (dropped) return finish(s, ctx, call, false) // refused at once: the service is down
      const slow = call.dep === 'reviews' && p(ctx.params, 'slow', false)
      call.answerAt = ctx.time + (slow ? SLOW : 0.05 + 0.1 * ctx.rand())
    } else if (trip.meta?.kind === 'answer' && call) finish(s, ctx, call, true)
  },

  loads: (s) => ({ api: s.busy / WORKERS }),

  stats(s, ctx) {
    const rate = (name: string) => s.meters[name]?.rate(ctx.time) ?? 0
    const perSecond = (node: string, label: string, n: number, tone?: Stat['tone']): Stat => ({ node, label, value: num(n), num: n, tone: n > 0 ? tone : 'neutral' })
    const time = s.times.length ? s.times.reduce((a, [, d]) => a + d, 0) / s.times.length : 0
    const breaker = p(ctx.params, 'breaker', true)
    return [
      { node: 'api', label: 'Workers busy', value: `${s.busy} of ${WORKERS}`, num: s.busy, tone: s.busy >= WORKERS ? 'bad' : 'neutral' },
      perSecond('api', 'Turned away / s', rate('away'), 'bad'),
      { node: 'api', label: 'Page answer time', value: s.times.length ? `${num(time)} s` : '–', num: time, tone: time > 3 ? 'bad' : 'neutral' },
      perSecond('gateway', 'Full pages / s', rate('full'), 'good'),
      perSecond('gateway', 'Pages with fallback / s', rate('fallback')),
      perSecond('gateway', 'Failed pages / s', rate('failed') + rate('away'), 'bad'),
      ...DEPS.flatMap((dep): Stat[] => {
        const [b, inUse, bulkhead] = [s.breakers[dep], s.inUse[dep], p(ctx.params, 'bulkhead', true)]
        const state = !breaker ? 'off' : b.state === 'half-open' ? `half-open, ${b.sent} of ${TRIALS} trials` : b.state
        // As a number, for its graph: how open it is (closed or off 0, half-open 0.5, open 1).
        const open = !breaker ? 0 : b.state === 'open' ? 1 : b.state === 'half-open' ? 0.5 : 0
        return [
          { node: dep, label: 'Circuit breaker', value: state, num: open, tone: state === 'closed' ? 'good' : state === 'open' ? 'bad' : 'neutral' },
          { node: dep, label: 'Calls in progress', value: bulkhead ? `${inUse} of ${BULKHEAD}` : `${inUse}, no bulkhead`, num: inUse, tone: bulkhead && inUse >= BULKHEAD ? 'bad' : 'neutral' },
          perSecond(dep, 'Calls arriving / s', ctx.flow(dep)),
          perSecond(dep, 'Answered in time / s', rate(`${dep}:ok`), 'good'),
          perSecond(dep, 'Fast failures / s', rate(`${dep}:fast`)),
        ]
      }),
    ]
  },

}
