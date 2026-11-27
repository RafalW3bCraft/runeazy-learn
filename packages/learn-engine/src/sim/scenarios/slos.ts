import type { Scenario, SimContext } from '../types'
import { COLORS, every, num, p } from '../types'

/**
 * SLOs and error budgets: customers check out through a load balancer (Envoy) to the checkout API and its
 * database. Prometheus reads the load balancer's counts of answers and of 5xx errors, and the API's CPU.
 *
 * The clock runs fast: one second here is one HOUR of the shop's time, so the 30-day SLO window is 720 s.
 * The packets are a sample of the traffic; the numbers are worked out from the whole of it. A request fails
 * with probability "error rate": a steady BASE, plus "Errors in the new release", plus about once a day a
 * BLIP (20 minutes at 1.2%, a restart or a slow disk). With the API or the database down, every request fails.
 *
 * SLI = good / valid requests over 30 days. Error budget = 1 - SLO. Burn rate = error rate / (1 - SLO).
 * The 30 days before the simulation started are taken as ordinary days (CALM: the base plus the blips).
 * The alert rule pages:
 * - burn: the SRE workbook's multiwindow, multi-burn-rate rule: 1 h and 5 min above 14.4, or 6 h and 30 min
 *   above 6. A ticket, not a page, when 3 days and 6 h are above 1.
 * - static: the 5-minute error rate is above 1%.   - cpu: the API's CPU is above 80%.
 * The release pipeline ships a release every RELEASE_EVERY seconds while budget is left, and freezes when it
 * is spent: the error budget policy.
 */
const BASE = 0.0002
const BLIP = { rate: 0.012, length: 1 / 3, every: [20, 30] }
const CALM = BASE + (BLIP.rate * BLIP.length) / 25
/** Buckets of 5 minutes: 12 a second. Windows are counted in buckets. */
const PER_S = 12
const W = { m5: 1, m30: 6, h1: 12, h6: 72, d3: 864, d30: 8640 }
const DEFAULT_RPS = 8
const RELEASE_EVERY = 8
const FAST = 1.6
type Window = keyof typeof W
interface S {
  acc: { t: number }
  /** Running totals of requests and of failed requests, one entry per 5-minute bucket. */
  req: number[]
  bad: number[]
  /** When the current blip ends, and when the next blip, scrape and release are due. */
  blipUntil: number
  nextBlip: number
  scrape: number
  nextRelease: number
  /** Releases shipped, the API's CPU (%), what the alert says, whether it pages, and pages so far. */
  shipped: number
  cpu: number
  alert: string
  paging: boolean
  pages: number
}
const slo = (ctx: SimContext) => Number(p(ctx.params, 'slo', '99.9'))
const budget = (ctx: SimContext) => 1 - slo(ctx) / 100
function errorRate(s: S, ctx: SimContext) {
  if (ctx.failed.has('api') || ctx.failed.has('db')) return 1
  return BASE + p(ctx.params, 'release', 0) / 100 + (ctx.time < s.blipUntil ? BLIP.rate : 0)
}
/** Requests and failed requests in the last `w`, counting the ordinary days before the simulation started. */
function sum(s: S, w: Window) {
  const i = s.req.length - 1
  const k = W[w]
  const before = (Math.max(0, k - i - 1) * DEFAULT_RPS) / PER_S
  const at = (a: number[]) => a[i] - (i - k >= 0 ? a[i - k] : 0)
  return { req: at(s.req) + before, bad: at(s.bad) + before * CALM }
}
const rate = (s: S, w: Window) => ((t) => (t.req ? t.bad / t.req : 0))(sum(s, w))
const burn = (s: S, ctx: SimContext, w: Window) => rate(s, w) / budget(ctx)
const budgetLeft = (s: S, ctx: SimContext) => 1 - burn(s, ctx, 'd30')
/** What the chosen alert rule says right now, and whether it pages. */
function evaluate(s: S, ctx: SimContext): [alert: string, page: boolean] {
  const rule = p(ctx.params, 'rule', 'burn')
  if (rule === 'cpu') return s.cpu > 80 ? ['page: CPU above 80%', true] : ['quiet', false]
  if (rule === 'static') return rate(s, 'm5') > 0.01 ? ['page: errors above 1%', true] : ['quiet', false]
  const b = (w: Window) => burn(s, ctx, w)
  if ((b('h1') > 14.4 && b('m5') > 14.4) || (b('h6') > 6 && b('m30') > 6)) return ['page: fast burn', true]
  if (b('d3') > 1 && b('h6') > 1) return ['ticket: slow burn', false]
  return ['quiet', false]
}

export const slos: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, req: [0], bad: [0], blipUntil: 0, nextBlip: 6, scrape: 0.5, nextRelease: 3, shipped: 0, cpu: 0, alert: 'quiet', paging: false, pages: 0 }),

  tick(s, ctx, dt) {
    const apiDown = ctx.failed.has('api')
    if (ctx.time >= s.nextBlip) {
      s.blipUntil = ctx.time + BLIP.length
      s.nextBlip = ctx.time + BLIP.every[0] + (BLIP.every[1] - BLIP.every[0]) * ctx.rand()
    }
    // Count the whole of the traffic, in 5-minute buckets.
    while (s.req.length <= Math.floor(ctx.time * PER_S)) {
      s.req.push(s.req[s.req.length - 1])
      s.bad.push(s.bad[s.bad.length - 1])
    }
    const rps = p(ctx.params, 'rps', DEFAULT_RPS) * ctx.traffic
    const err = errorRate(s, ctx)
    s.req[s.req.length - 1] += rps * dt
    s.bad[s.bad.length - 1] += rps * dt * err
    s.cpu = apiDown ? 0 : Math.min(100, 5.2 * rps + 8 * ctx.rand())

    // The packets: a sample of the customers' requests. A 5xx flashes red where it is made.
    every(s.acc, rps, dt, () => {
      const fails = ctx.rand() < err
      const dropAt = apiDown || (fails && !ctx.failed.has('db')) ? 2 : fails ? 3 : undefined
      ctx.emit({ hops: ['client', 'lb', 'api', 'db'], color: COLORS.request, back: true, backColor: COLORS.hit, dropAt, speed: FAST })
    })
    // Prometheus reads the load balancer's counters and the API's CPU.
    if (ctx.time >= s.scrape) {
      s.scrape = ctx.time + 1
      ctx.emit({ hops: ['prom', 'lb'], color: COLORS.sync, back: true, speed: 2.5 })
      ctx.emit({ hops: ['prom', 'api'], color: COLORS.sync, back: true, speed: 2.5, dropAt: apiDown ? 1 : undefined })
    }
    // The error budget policy: release while budget is left, freeze when it is spent.
    if (ctx.time >= s.nextRelease) {
      s.nextRelease = ctx.time + RELEASE_EVERY
      if (budgetLeft(s, ctx) > 0) ctx.emit({ hops: ['deploy', 'api'], color: COLORS.write, dropAt: apiDown ? 1 : undefined, meta: { release: true } })
    }
    const [alert, page] = evaluate(s, ctx)
    if (page && !s.paging) s.pages++
    s.alert = alert
    s.paging = page
  },

  onArrive(s, trip, _ctx, dropped) {
    if (trip.meta?.release && !dropped) s.shipped++
  },
  stats(s, ctx) {
    const left = budgetLeft(s, ctx)
    const frozen = left <= 0
    const sli = 1 - rate(s, 'd30')
    const [hour, now] = [rate(s, 'h1'), errorRate(s, ctx)]
    const [b1, b6] = [burn(s, ctx, 'h1'), burn(s, ctx, 'h6')]
    const times = (b: number) => `${b < 10 ? Number(b.toPrecision(2)) : Math.round(b)}x`
    const share = (n: number) => `${num(n * 100, 2)}%`
    const hours = Math.floor(ctx.time)
    return [
      { node: 'lb', label: 'Requests / s', value: num(ctx.flow('lb')), num: ctx.flow('lb') },
      { node: 'lb', label: 'Error rate, last hour', value: share(hour), num: hour * 100, tone: hour > budget(ctx) ? 'bad' : 'neutral' },
      { node: 'lb', label: 'SLI, 30 days', value: `${(sli * 100).toFixed(3)}%`, num: sli * 100, tone: sli * 100 < slo(ctx) ? 'bad' : 'good' },
      { node: 'api', label: 'Requests / s', value: num(ctx.flow('api')), num: ctx.flow('api') },
      { node: 'api', label: 'Error rate now', value: share(now), num: now * 100, tone: now > budget(ctx) ? 'bad' : 'neutral' },
      { node: 'api', label: 'CPU', value: `${Math.round(s.cpu)}%`, num: s.cpu, tone: s.cpu > 80 ? 'bad' : 'neutral' },
      { node: 'db', label: 'Queries / s', value: num(ctx.flow('db')), num: ctx.flow('db') },
      { node: 'prom', label: 'Error budget left', value: frozen ? `spent, ${Math.round(-left * 100)}% over` : `${Math.round(left * 100)}%`, num: left * 100, tone: frozen ? 'bad' : 'good' },
      { node: 'prom', label: 'Burn rate, 1 h', value: times(b1), num: b1, tone: b1 > 14.4 ? 'bad' : 'neutral' },
      { node: 'prom', label: 'Burn rate, 6 h', value: times(b6), num: b6, tone: b6 > 6 ? 'bad' : 'neutral' },
      // As a number: 0 quiet, 1 a ticket, 2 a page.
      { node: 'prom', label: 'Alert', value: s.alert, num: s.paging ? 2 : s.alert === 'quiet' ? 0 : 1, tone: s.alert === 'quiet' ? 'good' : 'bad' },
      { node: 'prom', label: 'Pages so far', value: String(s.pages), num: s.pages },
      { node: 'deploy', label: 'Releases', value: frozen ? 'frozen: budget spent' : 'allowed', num: frozen ? 0 : 1, tone: frozen ? 'bad' : 'good' },
      { node: 'deploy', label: 'Releases shipped', value: String(s.shipped), num: s.shipped },
      { node: 'deploy', label: 'Shop time', value: `day ${Math.floor(hours / 24) + 1}, ${String(hours % 24).padStart(2, '0')}:00` },
    ]
  },
}
