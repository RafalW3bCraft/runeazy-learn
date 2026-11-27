import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, num, p, travelTime } from '../types'

/**
 * Chaos engineering: an experiment on the shop's checkout, run on real customers. TOTAL checkouts a second
 * arrive; "Users in each group" puts that share in the control group and the same share in the experiment
 * group. While the experiment runs, the gateway tags experiment-group checkouts, and only tagged calls from
 * checkout to recommendations get the fault: a 503 at once, or 4 s of added latency.
 *
 * Checkout has WORKERS workers and refuses a try with a 503 when all are busy. It waits REC_TIMEOUT s for
 * recommendations; with "Fallback in checkout" a failed call becomes a bestseller list, without it a 500. The
 * gateway gives each try GW_TIMEOUT s, retries a timeout or a 5xx at once, and after TRIES tries the customer
 * sees an error. Work that ends after the gateway gave up is wasted.
 *
 * The steady state is orders a minute per group. With "Abort automatically" the experiment stops once the
 * experiment group's checkout success is GAP below the control group's over the last WINDOW seconds, and
 * stays stopped until a control changes, which starts a new experiment. The rule judges only the checkouts that
 * began in this experiment, so a new experiment is not stopped for what happened in the one before, and Users
 * affected counts only those.
 *
 * Every moment (a checkout arriving, a try reaching checkout, a try's work ending, an answer reaching the
 * gateway, a timeout) is an event with its own exact time, handled in time order, so the numbers do not depend
 * on the frame rate. Packets are only drawn.
 */
const [TOTAL, WORKERS, WORK, FAST] = [6, 12, 0.2, 2]
const [REC_MS, SLOW, REC_TIMEOUT, GW_TIMEOUT, TRIES, WINDOW, MIN_SAMPLES, GAP] = [0.1, 4, 5, 3, 3, 10, 3, 0.2]
const GROUPS = ['users', 'control', 'exp'] as const
type Group = (typeof GROUPS)[number]
interface Checkout { group: Group; tagged: boolean; tries: number; deadline: number; done: boolean; run: number }
/** One try at the checkout service: its worker is busy until `busy`, and its answer leaves at `until`. */
interface Job { co: Checkout; n: number; busy: number; until: number; outcome: 'ok' | 'fallback' | 'error' }
/** Something that happens at time `at`: a try reaches checkout, its work ends, its answer reaches the gateway, or the gateway stops waiting for it. */
type Event =
  | { at: number; kind: 'try'; co: Checkout; n: number }
  | { at: number; kind: 'done'; job: Job }
  | { at: number; kind: 'answer'; co: Checkout; n: number; ok: boolean }
  | { at: number; kind: 'timeout'; co: Checkout; n: number }
type Meter = 'retries' | 'fallbacks' | 'errors' | 'faults'
/** `sig`: the settings the experiment started with. `now`: the time at the last tick, for the load drawing. */
interface S {
  acc: Record<Group, { t: number }>; jobs: Job[]; events: Event[]
  ok: Record<Group, RateMeter>; bad: Record<Group, RateMeter>; rates: Record<Meter, RateMeter>
  sig: string; running: boolean; startedAt: number; affected: number; now: number
  /** The experiment's number, and the outcomes of its own checkouts, for the abort rule. */
  run: number; judged: Record<'ok' | 'bad', Record<Group, RateMeter>>
}
const meters = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, new RateMeter()])) as Record<K, RateMeter>
const leg = (ctx: SimContext, hops: string[]) => travelTime(ctx.scene, hops, FAST)
const busyAt = (s: S, t: number) => s.jobs.filter((j) => j.busy > t).length

/** Keep the events in time order; one at the same time as others goes after them. */
function schedule(s: S, e: Event) {
  let i = s.events.length
  while (i > 0 && s.events[i - 1].at > e.at) i--
  s.events.splice(i, 0, e)
}

/** The gateway sends one try of a checkout to the checkout service, at time `t`. */
function send(s: S, co: Checkout, ctx: SimContext, t: number) {
  co.deadline = Infinity
  const hops = ++co.tries === 1 ? [co.group, 'gateway', 'checkout'] : ['gateway', 'checkout']
  if (co.tries > 1) s.rates.retries.mark(t)
  const color = co.tries > 1 ? COLORS.miss : co.tagged ? COLORS.write : COLORS.request
  ctx.emit({ hops, color, speed: FAST, dropAt: ctx.failed.has('checkout') ? hops.length - 1 : undefined })
  schedule(s, { at: t + leg(ctx, hops), kind: 'try', co, n: co.tries })
}

/** The abort rule compares the two groups' checkout success over the last WINDOW seconds of this experiment. */
function judge(s: S, ctx: SimContext, t: number) {
  if (!s.running || !p(ctx.params, 'abort', true)) return
  const [exp, control] = (['exp', 'control'] as const).map((g) => {
    const [ok, bad] = [s.judged.ok[g].count(t, WINDOW), s.judged.bad[g].count(t, WINDOW)]
    return { n: ok + bad, rate: ok + bad ? ok / (ok + bad) : 1 }
  })
  if (exp.n < MIN_SAMPLES || control.rate - exp.rate <= GAP) return
  s.running = false
  ctx.log('gateway', `experiment aborted: experiment group ${Math.round(exp.rate * 100)}% success, control ${Math.round(control.rate * 100)}%; fault header removed`, 'err')
}

/** The gateway gives the customer the final answer: an order, or an error page. */
function finish(s: S, co: Checkout, ctx: SimContext, ok: boolean, t: number) {
  co.done = true
  ;(ok ? s.ok : s.bad)[co.group].mark(t)
  if (co.run === s.run) {
    s.judged[ok ? 'ok' : 'bad'][co.group].mark(t)
    if (!ok) s.affected++
  }
  ctx.emit({ hops: ['gateway', co.group], color: ok ? COLORS.hit : COLORS.error, speed: FAST, reply: true })
  judge(s, ctx, t)
}

/** A try timed out or got a 5xx: the gateway tries again at once, or gives up and the customer sees an error. */
const tryFailed = (s: S, co: Checkout, ctx: SimContext, t: number) => (co.tries < TRIES ? send(s, co, ctx, t) : finish(s, co, ctx, false, t))

/** A try reaches the checkout service at time `t`. Down, or no worker free: a 503 at once. */
function arrive(s: S, co: Checkout, n: number, ctx: SimContext, t: number) {
  if (co.done || co.tries !== n) return
  if (ctx.failed.has('checkout')) return tryFailed(s, co, ctx, t)
  if (busyAt(s, t) >= WORKERS) {
    ctx.emit({ hops: ['checkout', 'gateway'], color: COLORS.error, speed: FAST, reply: true })
    return tryFailed(s, co, ctx, t)
  }
  const fault = co.tagged ? p(ctx.params, 'fault', 'fail') : 'none'
  const rt = 2 * leg(ctx, ['checkout', 'recs'])
  co.deadline = t + GW_TIMEOUT + rt + leg(ctx, ['checkout', 'gateway'])
  schedule(s, { at: co.deadline, kind: 'timeout', co, n })
  const failed = fault === 'fail' || ctx.failed.has('recs')
  const wait = fault === 'slow' ? Math.min(SLOW, REC_TIMEOUT) : REC_MS
  let outcome: Job['outcome'] = 'ok'
  if (failed) {
    // The injected 503 (or a real outage): the call fails at once, and the fallback decides the order's fate.
    if (fault === 'fail') s.rates.faults.mark(t)
    outcome = p(ctx.params, 'fallback', true) ? 'fallback' : 'error'
    s.rates[outcome === 'fallback' ? 'fallbacks' : 'errors'].mark(t)
    ctx.emit({ hops: ['checkout', 'recs'], color: COLORS.sync, speed: FAST, dropAt: 1 })
  } else if (fault === 'slow') {
    // 4 s added, under checkout's 5 s timeout: no fallback, the worker just waits.
    s.rates.faults.mark(t)
    ctx.emit({ hops: ['checkout', 'recs'], color: COLORS.sync, speed: FAST })
    ctx.emit({ hops: ['recs', 'checkout'], color: COLORS.sync, speed: FAST, reply: true, delay: rt / 2 + wait })
  } else ctx.emit({ hops: ['checkout', 'recs'], color: COLORS.sync, speed: FAST, back: true })
  const work = WORK + (failed ? 0 : wait)
  const job: Job = { co, n, busy: t + work, until: t + rt + work, outcome }
  s.jobs.push(job)
  schedule(s, { at: job.until, kind: 'done', job })
}

/** Handle one event at its own time. */
function handle(s: S, e: Event, ctx: SimContext) {
  if (e.kind === 'try') return arrive(s, e.co, e.n, ctx, e.at)
  if (e.kind === 'done') {
    s.jobs = s.jobs.filter((j) => j !== e.job)
    const { co, n, outcome } = e.job
    // The gateway is still waiting for this try: the answer goes back. Otherwise the work was for nobody.
    if (co.done || co.tries !== n) return
    ctx.emit({ hops: ['checkout', 'gateway'], color: outcome === 'error' ? COLORS.error : COLORS.hit, speed: FAST, reply: true })
    return schedule(s, { at: e.at + leg(ctx, ['checkout', 'gateway']), kind: 'answer', co, n, ok: outcome !== 'error' })
  }
  if (e.co.done || e.co.tries !== e.n) return
  if (e.kind === 'answer') return e.ok ? finish(s, e.co, ctx, true, e.at) : tryFailed(s, e.co, ctx, e.at)
  if (e.co.deadline === e.at) tryFailed(s, e.co, ctx, e.at)
}

export const chaosEngineering: Scenario<S> = {
  init: () => ({ acc: { users: { t: 0 }, control: { t: 0.3 }, exp: { t: 0.6 } }, jobs: [], events: [], ok: meters(GROUPS), bad: meters(GROUPS), rates: meters(['retries', 'fallbacks', 'errors', 'faults'] as const), sig: '', running: true, startedAt: 0, affected: 0, now: 0, run: 0, judged: { ok: meters(GROUPS), bad: meters(GROUPS) } }),
  tick(s, ctx, dt) {
    s.now = ctx.time // any change to the experiment's settings starts a new experiment
    const sig = ['share', 'fault', 'fallback', 'abort'].map((k) => String(ctx.params[k])).join('|')
    if (sig !== s.sig) Object.assign(s, { sig, running: true, startedAt: ctx.time - dt, affected: 0, run: s.run + 1, judged: { ok: meters(GROUPS), bad: meters(GROUPS) } })
    const share = p(ctx.params, 'share', 10) / 100
    const rate: Record<Group, number> = { users: TOTAL * (1 - 2 * share), control: TOTAL * share, exp: TOTAL * share }
    // New checkouts, each at its own moment within this step.
    const arrivals: { t: number; group: Group }[] = []
    for (const group of GROUPS) {
      const r = rate[group] * ctx.traffic
      if (r <= 0) continue
      const acc = s.acc[group]
      acc.t += dt
      for (let guard = 0; acc.t >= 1 / r && guard < 20; guard++) {
        acc.t -= 1 / r
        arrivals.push({ t: ctx.time - acc.t, group })
      }
    }
    arrivals.sort((a, b) => a.t - b.t)
    // Every event of this step in time order, the new checkouts among them.
    for (;;) {
      const e = s.events[0]
      const a = arrivals[0]
      const due = e && e.at <= ctx.time ? e.at : Infinity
      if (!a && due === Infinity) break
      if (a && a.t <= due) {
        arrivals.shift()
        send(s, { group: a.group, tagged: a.group === 'exp' && s.running, tries: 0, deadline: Infinity, done: false, run: s.run }, ctx, a.t)
      } else {
        s.events.shift()
        handle(s, e, ctx)
      }
    }
  },
  loads: (s) => ({ checkout: busyAt(s, s.now) / WORKERS }),
  stats(s, ctx) {
    const perMin = (m: RateMeter) => Math.round(m.rate(ctx.time, WINDOW) * 60)
    const perSec = (node: string, label: string, n: number, bad = false) => ({ node, label, value: num(n), num: n, tone: n > 0 && bad ? ('bad' as const) : undefined })
    const group = (g: Group): Stat[] => {
      const [ok, bad] = [perMin(s.ok[g]), perMin(s.bad[g])]
      const rate = ok + bad ? Math.round((ok / (ok + bad)) * 100) : 100
      const orders: Stat = { node: g, label: 'Orders / min', value: String(ok), num: ok, tone: bad ? 'bad' : 'good' }
      if (g === 'users') return [orders, { node: g, label: 'Failed / min', value: String(bad), num: bad, tone: bad ? 'bad' : undefined }]
      return [orders, { node: g, label: 'Checkout success', value: `${rate}%`, num: rate, tone: rate < 95 ? 'bad' : undefined }]
    }
    const working = busyAt(s, ctx.time)
    const since = Math.floor(ctx.time - s.startedAt)
    const clock = `${Math.floor(since / 60)}:${String(since % 60).padStart(2, '0')}`
    const state = !s.running ? 'stopped by the abort rule' : p(ctx.params, 'abort', true) ? `running, ${clock}` : `running, ${clock}, no abort`
    return [
      ...GROUPS.flatMap(group),
      // num: 1 while the experiment runs, 0 once the abort rule has stopped it.
      { node: 'gateway', label: 'Experiment', value: state, num: s.running ? 1 : 0, tone: s.running ? undefined : 'bad' },
      { node: 'gateway', label: 'Users affected', value: String(s.affected), num: s.affected, tone: s.affected ? 'bad' : 'good' },
      perSec('gateway', 'Retries / s', s.rates.retries.rate(ctx.time), true),
      { node: 'checkout', label: 'Workers busy', value: `${working} of ${WORKERS}`, num: working, tone: working >= WORKERS ? 'bad' : undefined },
      perSec('checkout', 'Fallbacks / s', s.rates.fallbacks.rate(ctx.time)),
      perSec('checkout', 'Errors (500) / s', s.rates.errors.rate(ctx.time), true),
      perSec('recs', 'Calls / s', ctx.flow('recs')),
      perSec('recs', 'Faults injected / s', s.rates.faults.rate(ctx.time)),
    ]
  },
}
