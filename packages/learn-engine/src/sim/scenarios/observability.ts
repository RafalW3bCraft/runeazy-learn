import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Metrics, logs and traces: customers open their cart (GET /cart) at shop.example.com. The request goes through
 * the API gateway to the cart service, which asks the pricing and stock services at once and answers when both
 * have. Each part shows the average, p50 and p99 of its own span time over the last WINDOW seconds, as a
 * histogram metric would. "Slow hop" makes SLOW_SHARE of one service's calls take 1.2 to 1.8 s (a cache miss
 * that runs a slow query): one call in every 13 to 37, so 4 in 100 over any stretch of a few seconds, as the
 * lesson says, and not by luck a run of fast ones. A service that is down fails its call at once, and the caller
 * answers 503.
 *
 * Traces: the gateway decides at the start whether a request is recorded ("Sampling rate"), and the decision
 * travels with it (traceparent flag 01 or 00). Each part sends its spans to the collector in one batch a second.
 * With tail sampling every request is recorded and every span sent; when a trace's root span arrives, the
 * collector keeps it if it is slow (over SLOW_MS) or failed, and the "Sampling rate" share of the rest.
 */
const PARTS = ['gateway', 'cart', 'pricing', 'stock'] as const
type Part = (typeof PARTS)[number]
type Call = 'pricing' | 'stock'
const NAMES: Record<Part, string> = { gateway: 'API gateway', cart: 'Cart service', pricing: 'Pricing service', stock: 'Stock service' }
const [SLOW_SHARE, SLOW_MS, WINDOW, FAST] = [0.04, 500, 15, 2.2]

/** One GET /cart. `calls`: ms each call took, null if it failed, missing while it is out. */
type Req = { id: number; traced: boolean; own: number; calls: Partial<Record<Call, number | null>> }
/** A finished trace as the collector sees it: total ms, failed or not, and the hop with the most own time. */
type Trace = { ms: number; error: boolean; hop: Part; hopMs: number; t?: number }
/** `outbox`: spans not sent yet (the gateway's `roots` carry whole traces). `recent`: traces kept in the last minute. */
interface S {
  acc: { t: number }; batch: { t: number }; next: number; open: Map<number, Req>
  times: Record<Part, [at: number, ms: number][]>; outbox: Record<Part, number>; roots: Trace[]; recent: Trace[]
  m: Record<'errors' | 'spans' | 'kept' | 'slow', RateMeter>
  /** Calls to each service until its next slow one, while it is the slow hop (0: not drawn yet). */
  slowIn: Record<Call, number>
}

const rnd = (lo: number, hi: number, ctx: SimContext) => lo + ctx.rand() * (hi - lo)
const record = (s: S, part: Part, t: number, ctx: SimContext) => (s.times[part] = [...s.times[part].filter(([at]) => ctx.time - at <= WINDOW), [ctx.time, t]])
const quantile = (list: number[], q: number) => [...list].sort((a, b) => a - b)[Math.max(0, Math.ceil(q * list.length) - 1)]
const fmt = (t: number) => (t >= 1000 ? `${num(t / 1000, 2)} s` : `${Math.round(t)} ms`)
const sampling = (ctx: SimContext) => ({ tail: p(ctx.params, 'tail', false), rate: Number(p(ctx.params, 'sample', '1')) / 100 })
/** Is this call to the slow hop a slow one? One in every 13 to 37 calls, 1 / SLOW_SHARE on average. */
function slowCall(s: S, part: Call, ctx: SimContext) {
  if (!s.slowIn[part]) s.slowIn[part] = 1 + Math.floor(ctx.rand() / SLOW_SHARE)
  if (--s.slowIn[part] > 0) return false
  s.slowIn[part] = Math.round((0.5 + ctx.rand()) / SLOW_SHARE)
  return true
}

/** Both calls are back or failed: the cart answers, and every part's span of the request is finished. */
function finish(s: S, r: Req, ctx: SimContext) {
  s.open.delete(r.id)
  const done = Object.entries(r.calls) as [Call, number | null][]
  const error = done.some(([, t]) => t === null)
  const cart = r.own + Math.max(0, ...done.map(([, t]) => t ?? 0))
  record(s, 'cart', cart, ctx)
  record(s, 'gateway', cart + 2, ctx)
  if (cart + 2 > SLOW_MS) s.m.slow.mark(ctx.time)
  if (error) s.m.errors.mark(ctx.time)
  ctx.emit({ hops: ['cart', 'gateway', 'client'], color: error ? COLORS.error : COLORS.hit, speed: FAST, reply: true })
  if (cart > SLOW_MS) ctx.log('cart', `{"level":"warn","route":"GET /cart","status":200,"duration_ms":${Math.round(cart)},"sampled":${r.traced}}`, 'warn')
  if (!r.traced) return
  const [hop, hopMs] = done.reduce<[Part, number]>((a, [part, t]) => ((t ?? 0) > a[1] ? [part, t!] : a), ['cart', r.own])
  for (const part of ['gateway', 'cart', ...done.filter(([, t]) => t !== null).map(([x]) => x)] as Part[]) s.outbox[part]++
  s.roots.push({ ms: cart + 2, error, hop, hopMs })
}

export const observability: Scenario<S> = {
  init: () => ({
    ...{ acc: { t: 0 }, batch: { t: 0 }, next: 1, open: new Map(), roots: [], recent: [] },
    ...{ times: { gateway: [], cart: [], pricing: [], stock: [] }, outbox: { gateway: 0, cart: 0, pricing: 0, stock: 0 } },
    m: { errors: new RateMeter(), spans: new RateMeter(), kept: new RateMeter(), slow: new RateMeter() },
    slowIn: { pricing: 0, stock: 0 },
  }),

  tick(s, ctx, dt) {
    const { tail, rate } = sampling(ctx)
    every(s.acc, p(ctx.params, 'rps', 8) * ctx.traffic, dt, () => {
      // The gateway makes the trace id and the sampling decision. Tail sampling needs every request recorded.
      const r: Req = { id: s.next++, traced: tail || ctx.rand() < rate, own: rnd(6, 16, ctx), calls: {} }
      s.open.set(r.id, r)
      ctx.emit({ hops: ['client', 'gateway', 'cart'], color: r.traced ? COLORS.dns : COLORS.request, speed: FAST, dropAt: ctx.failed.has('cart') ? 2 : undefined, meta: { kind: 'get', id: r.id } })
    })
    every(s.batch, 1, dt, () => {
      for (const part of PARTS.filter((x) => s.outbox[x])) {
        ctx.emit({ hops: [part, 'collector'], color: COLORS.sync, speed: FAST, meta: { kind: 'spans', n: s.outbox[part], roots: part === 'gateway' ? s.roots : [] } })
        s.outbox[part] = 0
      }
      s.roots = []
    })
    s.recent = s.recent.filter((x) => ctx.time - x.t! <= 60)
  },

  onArrive(s, trip, ctx, dropped) {
    const { kind, id, part } = (trip.meta ?? {}) as { kind?: string; id?: number; part: Call }
    const r = s.open.get(id!)
    if (kind === 'get' && r && dropped) {
      // The cart service is down: the gateway's connection is refused, and it answers 503 itself.
      s.open.delete(r.id)
      s.m.errors.mark(ctx.time)
      record(s, 'gateway', 3, ctx)
      ctx.emit({ hops: ['gateway', 'client'], color: COLORS.error, speed: FAST, reply: true })
    } else if (kind === 'get' && r) {
      for (const call of ['pricing', 'stock'] as const) ctx.emit({ hops: ['cart', call], color: trip.color, speed: FAST, dropAt: ctx.failed.has(call) ? 1 : undefined, meta: { kind: 'call', id: r.id, part: call } })
    } else if (kind === 'call' && r && !dropped) {
      const slow = p(ctx.params, 'slow', 'none') === part && slowCall(s, part, ctx)
      const t = slow ? rnd(1200, 1800, ctx) : part === 'pricing' ? rnd(10, 30, ctx) : rnd(8, 22, ctx)
      record(s, part, t, ctx)
      if (slow && part === 'stock') ctx.log('stock', `cache miss sku=mug-042: SELECT on stock_levels took ${Math.round(t - 4)} ms`, 'warn')
      ctx.emit({ hops: [part, 'cart'], color: slow ? COLORS.miss : COLORS.hit, speed: FAST, delay: t / 1000, reply: true, meta: { kind: 'answer', id: r.id, part, t } })
    } else if ((kind === 'call' || kind === 'answer') && r) {
      r.calls[part] = dropped ? null : (trip.meta!.t as number)
      if (Object.keys(r.calls).length === 2) finish(s, r, ctx)
    } else if (kind === 'spans') {
      for (let i = 0; i < (trip.meta!.n as number); i++) s.m.spans.mark(ctx.time)
      const { tail, rate } = sampling(ctx)
      for (const trace of trip.meta!.roots as Trace[]) {
        // Head sampling keeps every trace that was recorded. Tail keeps the slow and failed ones, and a share of the rest.
        if (tail && trace.ms <= SLOW_MS && !trace.error && ctx.rand() >= rate) continue
        s.m.kept.mark(ctx.time)
        s.recent.push({ ...trace, t: ctx.time })
        if (trace.ms > SLOW_MS) ctx.log('collector', `kept trace GET /cart ${fmt(trace.ms)}: slowest span ${NAMES[trace.hop]} ${fmt(trace.hopMs)}`, 'info')
      }
    }
  },

  config(_s, ctx) {
    const { tail, rate } = sampling(ctx)
    const policies = `\n    policies:\n      - {name: slow, type: latency, latency: {threshold_ms: ${SLOW_MS}}}\n      - {name: errors, type: status_code, status_code: {status_codes: [ERROR]}}\n      - {name: rest, type: probabilistic, probabilistic: {sampling_percentage: ${rate * 100}}}`
    const head = `# Head sampling: the gateway decides (OTEL_TRACES_SAMPLER=parentbased_traceidratio,\n# OTEL_TRACES_SAMPLER_ARG=${rate}) and the collector keeps every span it gets.\nprocessors:\n  batch: {}`
    return [{ node: 'collector', path: '/etc/otelcol/config.yaml', text: tail ? `processors:\n  tail_sampling:\n    decision_wait: 10s${policies}` : head }]
  },

  stats(s, ctx) {
    const latency = (part: Part, label: string, q: number | 'avg'): Stat => {
      const list = s.times[part].filter(([at]) => ctx.time - at <= WINDOW).map(([, t]) => t)
      if (!list.length) return { node: part, label, value: '–' }
      const t = q === 'avg' ? list.reduce((a, b) => a + b, 0) / list.length : quantile(list, q)
      return { node: part, label, value: fmt(t), num: Math.round(t), tone: q === 0.99 && t > SLOW_MS ? 'bad' : 'neutral' }
    }
    const perSecond = (node: string, label: string, n: number, digits = 1): Stat => ({ node, label, value: num(n, digits), num: n })
    const service = (part: Part) => [latency(part, 'p99 latency', 0.99), latency(part, 'p50 latency', 0.5), perSecond(part, 'Calls / s', ctx.flow(part))]
    const slowKept = s.recent.filter((x) => x.ms > SLOW_MS).length
    const top = s.recent.reduce<Trace | null>((a, x) => (!a || x.hopMs > a.hopMs ? x : a), null)
    const errors = s.m.errors.rate(ctx.time)
    return [
      latency('gateway', 'Average latency', 'avg'),
      latency('gateway', 'p99 latency', 0.99),
      { ...perSecond('gateway', 'Errors / s', errors), tone: errors ? 'bad' : 'neutral' },
      latency('gateway', 'p50 latency', 0.5),
      perSecond('gateway', 'Requests / s', ctx.flow('gateway')),
      ...service('cart'),
      ...service('pricing'),
      ...service('stock'),
      perSecond('collector', 'Traces kept / s', s.m.kept.rate(ctx.time, 20) * (20 / Math.min(20, Math.max(1, ctx.time))), 2),
      { node: 'collector', label: 'Slow traces kept (1 min)', value: String(slowKept), num: slowKept, tone: s.m.slow.count(ctx.time, 60) && !slowKept ? 'bad' : 'neutral' },
      { node: 'collector', label: 'Slowest hop', value: top ? `${NAMES[top.hop]} · ${fmt(top.hopMs)}` : '–', num: top ? Math.round(top.hopMs) : undefined },
      perSecond('collector', 'Spans in / s', s.m.spans.rate(ctx.time, 10)),
    ]
  },
}
