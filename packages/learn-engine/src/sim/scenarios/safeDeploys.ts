import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p, pct } from '../types'

/**
 * Safe deploys: version 42 of the shop's code is being deployed beside version 41, behind one load balancer.
 *
 * The load balancer sends each customer request to v42 with the chance set by "Share sent to v42", and to v41
 * otherwise. With "v42 has a bug", half of v42's answers are 500 errors. A version that is down cannot answer,
 * and the load balancer answers 502 for it. Every CHECK_EVERY seconds the deploy controller reads the error
 * rate of each version over the last WINDOW seconds (drawn as a blue trip to each). Once v42 has answered at
 * least MIN_SEEN requests and its error rate is more than MARGIN above v41's, or v42 does not answer the check,
 * v42 is failing. With "Automatic rollback" on, the controller then sets v42's weight to zero (a pink trip to
 * the load balancer) and every new request goes to v41. Without it, nothing changes until a person acts.
 *
 * Changing the share, the bug or the rollback switch starts a new deploy of v42: the verdict and the count of
 * customers who saw an error start again from zero. Requests still on their way to v42 when it is rolled back
 * are answered by it, so a few errors arrive just after the rollback.
 */
const CHECK_EVERY = 2
const WINDOW = 10
const MIN_SEEN = 3
const MARGIN = 0.1
const BUG_ERRORS = 0.5
/** Requests move a little faster than normal, so a full round trip takes about four seconds. */
const FAST = 1.5
const VERSIONS = ['old', 'new'] as const
type Version = (typeof VERSIONS)[number]

interface S {
  acc: { t: number }
  /** The control values of the deploy in progress: a change to any of them starts a new deploy. */
  deploy: string
  generation: number
  startedAt: number
  nextCheck: number
  /** Answers of each version in the last WINDOW seconds: when, and whether it was an error. */
  seen: Record<Version, { t: number; bad: boolean }[]>
  verdict: string
  failing: boolean
  rolledBackAfter: number | null
  sawError: number
  errors: RateMeter
}

const errorRate = (s: S, v: Version) => {
  const list = s.seen[v]
  return list.length ? list.filter((x) => x.bad).length / list.length : 0
}

function check(s: S, ctx: SimContext, down: boolean) {
  if (s.rolledBackAfter !== null) return
  const n = s.seen.new.length
  // A full cutover uses this exercise's known-good 0% historical reference.
  // With live traffic on both versions, an absent baseline is insufficient evidence.
  const comparable = s.seen.old.length > 0 || p(ctx.params, 'canary', 10) === 100
  const enough = comparable && n >= MIN_SEEN
  const worse = down || (enough && errorRate(s, 'new') - errorRate(s, 'old') > MARGIN + Number.EPSILON)
  if (!worse) {
    s.failing = false
    s.verdict = enough ? 'within error gate' : p(ctx.params, 'canary', 10) ? 'watching v42' : 'v42 gets no traffic'
    return
  }
  s.failing = true
  if (!p(ctx.params, 'auto', true)) return void (s.verdict = down ? 'v42 down: no rollback' : 'v42 worse: no rollback')
  s.rolledBackAfter = ctx.time - s.startedAt
  s.verdict = down ? 'v42 down: rolled back' : 'v42 worse: rolled back'
  ctx.emit({ hops: ['controller', 'lb'], color: COLORS.write, meta: { kind: 'weight' } })
  const reference = s.seen.old.length ? `v41 ${pct(errorRate(s, 'old'))}` : 'known-good reference 0%'
  ctx.log('controller', down ? 'Rollout aborted: v42 did not answer' : `Rollout aborted: v42 errors ${pct(errorRate(s, 'new'))}, ${reference}`, 'err')
}

export const safeDeploys: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    deploy: '',
    generation: 0,
    startedAt: 0,
    nextCheck: CHECK_EVERY,
    seen: { old: [], new: [] },
    verdict: 'watching v42',
    failing: false,
    rolledBackAfter: null,
    sawError: 0,
    errors: new RateMeter(),
  }),

  tick(s, ctx, dt) {
    const deploy = ['canary', 'bug', 'auto'].map((k) => String(ctx.params[k])).join('|')
    if (deploy !== s.deploy) Object.assign(s, { deploy, generation: s.generation + 1, startedAt: ctx.time, errors: new RateMeter(), seen: { old: [], new: [] }, verdict: 'watching v42', failing: false, rolledBackAfter: null, sawError: 0 })
    for (const v of VERSIONS) s.seen[v] = s.seen[v].filter((x) => ctx.time - x.t <= WINDOW)
    if (ctx.time >= s.nextCheck) {
      s.nextCheck = ctx.time + CHECK_EVERY
      for (const v of VERSIONS) ctx.emit({ hops: ['controller', v], color: COLORS.sync, back: true, speed: 2, dropAt: ctx.failed.has(v) ? 1 : undefined, meta: { kind: 'check', v, generation: s.generation } })
    }
    const share = s.rolledBackAfter !== null ? 0 : p(ctx.params, 'canary', 10) / 100
    every(s.acc, p(ctx.params, 'rps', 10) * ctx.traffic, dt, () => {
      const v: Version = ctx.rand() < share ? 'new' : 'old'
      const bad = ctx.failed.has(v) || (v === 'new' && p(ctx.params, 'bug', false) && ctx.rand() < BUG_ERRORS)
      ctx.emit({ hops: ['client', 'lb', v], color: COLORS.request, back: true, backColor: COLORS.hit, speed: FAST, dropAt: bad ? 2 : undefined, meta: { kind: 'request', v, generation: s.generation } })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    const v = trip.meta?.v as Version
    if (kind === 'check') {
      if (trip.meta?.generation === s.generation && v === 'new' && dropped) check(s, ctx, true)
    } else if (kind === 'request') {
      if (trip.meta?.generation !== s.generation) return
      s.seen[v].push({ t: ctx.time, bad: dropped })
      if (!dropped) return
      // The customer's answer: green on the return leg, or a red error as a trip of its own.
      // A 500 from the version that has the bug, or a 502 from the load balancer for a version that is down.
      const hops = ctx.failed.has(v) ? ['lb', 'client'] : [v, 'lb', 'client']
      ctx.emit({ hops, color: COLORS.error, reply: true, speed: FAST, meta: { kind: 'error', generation: s.generation } })
    } else if (kind === 'error' && trip.meta?.generation === s.generation) {
      s.sawError++
      s.errors.mark(ctx.time)
    }
  },

  onReturn(s, trip, ctx) {
    if (trip.meta?.kind === 'check' && trip.meta.v === 'new' && trip.meta.generation === s.generation) check(s, ctx, false)
  },

  stats(s, ctx) {
    const share = s.rolledBackAfter !== null ? 0 : p(ctx.params, 'canary', 10) / 100
    const errs = s.errors.rate(ctx.time)
    const rateOf = (v: Version) => {
      const r = errorRate(s, v)
      const bad = r > MARGIN || (v === 'new' && s.failing)
      return { node: v, label: 'Error rate', value: s.seen[v].length ? pct(r) : 'no traffic', num: s.seen[v].length ? Math.round(r * 100) : undefined, tone: bad ? ('bad' as const) : undefined }
    }
    return [
      { node: 'client', label: 'Sent / s', value: num(ctx.flow('client')), num: ctx.flow('client') },
      { node: 'client', label: 'Customers who saw an error', value: String(s.sawError), num: s.sawError, tone: errs > 0 ? 'bad' : undefined },
      { node: 'client', label: 'Errors / s', value: num(errs), num: errs, tone: errs > 0 ? 'bad' : undefined },
      { node: 'lb', label: 'Share to v41', value: pct(1 - share), num: Math.round((1 - share) * 100) },
      { node: 'lb', label: 'Share to v42', value: pct(share), num: Math.round(share * 100) },
      ...VERSIONS.flatMap((v) => [
        { node: v, label: 'Requests / s', value: num(ctx.flow(v)), num: ctx.flow(v) },
        rateOf(v),
        { node: v, label: 'Errors / replies (10 s)', value: `${s.seen[v].filter((x) => x.bad).length} / ${s.seen[v].length}` },
      ]),
      { node: 'controller', label: 'Comparison baseline', value: s.seen.old.length ? 'Live v41 replies' : p(ctx.params, 'canary', 10) === 100 ? 'Known-good 0% reference' : 'Waiting for v41 replies' },
      // As a number, for its graph: 0 as good as v41, 0.5 not sure yet, 1 worse or down.
      { node: 'controller', label: 'Verdict', value: s.verdict, failure: s.failing ? (s.rolledBackAfter === null ? 'v42 failing with rollback disabled' : 'v42 rollout aborted') : undefined, num: s.failing ? 1 : s.verdict === 'within error gate' ? 0 : 0.5, tone: s.failing ? 'bad' : s.verdict === 'within error gate' ? 'good' : 'neutral' },
      { node: 'controller', label: 'Rolled back after', value: s.rolledBackAfter === null ? '–' : `${num(s.rolledBackAfter)} s`, num: s.rolledBackAfter ?? 0 },
    ]
  },
}
