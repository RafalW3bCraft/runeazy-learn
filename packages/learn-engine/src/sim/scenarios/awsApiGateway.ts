import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── API Gateway request throttling: which limit rejects whose requests ──
//
// Amazon API Gateway Developer Guide: API Gateway throttles with the token bucket algorithm, where a token counts
// for a request. The rate is the number of tokens added to the bucket each second and the burst is the capacity of
// the bucket; when submissions exceed the steady-state rate and the burst, clients may get 429 Too Many Requests.
// Per account and Region, across all REST, HTTP and WebSocket APIs, the default is 10,000 requests per second with a
// bucket of 5,000 (2,500 and 1,250 in 13 listed Regions); the rate can be raised on request, the burst is set by
// AWS. Settings are applied in this order: per-client or per-method limits of a usage plan (per API key), per-method
// limits set on a stage, the account limit per Region, then AWS Regional throttling. All of them are targets applied
// on a best-effort basis, not guaranteed ceilings.
//
// Here one REST API serves GET /orders to two API keys: a mobile app at 3,000 requests a second and a partner at a
// rate you set. Those rates, the method throttle of 6,000 with burst 3,000, and the usage plan choices (burst = half
// the rate) are this example's. Simplifications: each limit is an exact token bucket and passes its steady-state
// rate; a request rejected by an earlier limit takes no token from a later one; once a shared bucket is empty every
// request has the same chance of finding a token, so clients are throttled in proportion to their rates. Requests
// arrive evenly and every bucket starts full, so the first 429 comes when the first bucket empties. The AWS
// Regional limit and usage plan quotas (requests per day, week or month) are not modelled.

export interface ApigwSetup { partner: number; plan: number; method: boolean }

export const APIGW_ACCOUNT_RATE = 10000
export const APIGW_ACCOUNT_BURST = 5000
export const APIGW_APP_RATE = 3000
export const APIGW_METHOD_RATE = 6000
export const APIGW_METHOD_BURST = 3000

export function apigwParams(params: Params): ApigwSetup {
  return { partner: Number(p(params, 'partner', 3000)), plan: Number(p(params, 'plan', '0')), method: Boolean(p(params, 'method', false)) }
}

/** Seconds a full bucket covers a steady demand above its rate; null when the demand never empties it. */
export function apigwBurstSeconds(burst: number, rate: number, demand: number) {
  return demand > rate ? burst / (demand - rate) : null
}

export function apigwOutcome(s: ApigwSetup) {
  const demand = s.partner + APIGW_APP_RATE
  const planBurst = s.plan / 2
  // 1. usage plan: one bucket per API key; only the partner's plan has a throttle
  let partner = s.plan ? Math.min(s.partner, s.plan) : s.partner
  let app = APIGW_APP_RATE
  const byPlan = s.partner - partner
  // 2. method throttle on the stage: one bucket for every caller of GET /orders
  const atMethod = app + partner
  const byMethod = s.method ? Math.max(0, atMethod - APIGW_METHOD_RATE) : 0
  if (byMethod) { app = (app * APIGW_METHOD_RATE) / atMethod; partner = (partner * APIGW_METHOD_RATE) / atMethod }
  // 3. account limit: one bucket for every API of the account in the Region
  const atAccount = app + partner
  const byAccount = Math.max(0, atAccount - APIGW_ACCOUNT_RATE)
  if (byAccount) { app = (app * APIGW_ACCOUNT_RATE) / atAccount; partner = (partner * APIGW_ACCOUNT_RATE) / atAccount }
  const throttled = byPlan + Math.round(byMethod) + Math.round(byAccount)
  const appThrottled = Math.round(APIGW_APP_RATE - app)
  const partnerThrottled = throttled - appThrottled
  // before the first 429 every bucket sees the whole demand, so the first one to empty decides when 429s start
  const times = [
    s.plan ? apigwBurstSeconds(planBurst, s.plan, s.partner) : null,
    s.method ? apigwBurstSeconds(APIGW_METHOD_BURST, APIGW_METHOD_RATE, demand) : null,
    apigwBurstSeconds(APIGW_ACCOUNT_BURST, APIGW_ACCOUNT_RATE, demand),
  ].filter((t): t is number => t !== null)
  const by = [byPlan ? 'usage plan' : '', byMethod ? 'method throttle' : '', byAccount ? 'account limit' : ''].filter(Boolean)
  const short = [byPlan ? 'plan' : '', byMethod ? 'method' : '', byAccount ? 'account' : ''].filter(Boolean)
  return {
    demand, planBurst, appThrottled, partnerThrottled, throttled,
    byPlan, byMethod: Math.round(byMethod), byAccount: Math.round(byAccount),
    appServed: APIGW_APP_RATE - appThrottled,
    partnerServed: s.partner - partnerThrottled,
    backend: demand - throttled,
    headroom: APIGW_ACCOUNT_RATE - (demand - throttled),
    errorRate: Math.round((throttled * 100) / demand),
    burstSeconds: throttled && times.length ? Math.round(Math.min(...times) * 100) / 100 : null,
    by: by.length > 1 ? short.join(' and ') : by[0] ?? 'nothing',
  }
}

/** Each cycle: the first moment, when full buckets absorb the burst; then a steady second; then a pause. */
export function apigwCycle(round: number, ctx: SimContext) {
  const s = apigwParams(ctx.params)
  const o = apigwOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['app', 'api'], color: COLORS.request, tag: `${APIGW_APP_RATE} req/s`, back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['partner', 'api'], color: COLORS.request, tag: `${s.partner} req/s`, back: true, backColor: COLORS.hit, delay: 0.2 })
    ctx.emit({ hops: ['api', 'backend'], color: COLORS.request, tag: o.throttled ? `burst: ${o.demand}/s` : `${o.backend}/s`, back: true, backColor: COLORS.hit, delay: 0.5 })
    ctx.log('api', o.throttled
      ? `buckets full: all ${o.demand} req/s pass for ${o.burstSeconds} s, until the first bucket is empty`
      : `${o.demand} req/s, under every limit: no bucket empties`, o.throttled ? 'warn' : 'ok')
    return 1.3
  }
  ctx.emit({ hops: ['app', 'api'], color: COLORS.request, tag: `${APIGW_APP_RATE} req/s`, back: !o.appThrottled, backColor: COLORS.hit })
  ctx.emit({ hops: ['partner', 'api'], color: COLORS.request, tag: `${s.partner} req/s`, back: !o.partnerThrottled, backColor: COLORS.hit, delay: 0.2 })
  if (o.appThrottled) ctx.emit({ hops: ['api', 'app'], color: COLORS.error, tag: `${o.appThrottled}/s 429`, reply: true, delay: 0.9 })
  if (o.partnerThrottled) ctx.emit({ hops: ['api', 'partner'], color: COLORS.error, tag: `${o.partnerThrottled}/s 429`, reply: true, delay: 1.1 })
  ctx.emit({ hops: ['api', 'backend'], color: COLORS.request, tag: `${o.backend}/s`, back: true, backColor: COLORS.hit, delay: 0.5 })
  ctx.emit({ hops: ['api', 'cloudwatch'], color: COLORS.sync, tag: `4XXError ${o.errorRate}%`, delay: 0.7 })
  if (o.byPlan) ctx.log('api', `usage plan: partner key over ${s.plan} req/s, ${o.byPlan}/s get 429 Too Many Requests`, 'warn')
  if (o.byMethod) ctx.log('api', `method throttle GET /orders: ${o.byMethod}/s over ${APIGW_METHOD_RATE} req/s get 429, whoever sent them`, 'err')
  if (o.byAccount) ctx.log('api', `account limit: ${o.byAccount}/s over ${APIGW_ACCOUNT_RATE} req/s get 429, whoever sent them`, 'err')
  ctx.log('backend', `${o.backend} req/s: app ${o.appServed}, partner ${o.partnerServed}`, o.appThrottled ? 'warn' : 'info')
  return 1.3
}

export function apigwStats(ctx: SimContext): Stat[] {
  const s = apigwParams(ctx.params)
  const o = apigwOutcome(s)
  return [
    { node: 'app', label: 'App 429 per second', value: String(o.appThrottled), num: o.appThrottled, tone: o.appThrottled ? 'bad' : 'good' },
    { node: 'partner', label: 'Partner 429 per second', value: String(o.partnerThrottled), num: o.partnerThrottled, tone: o.partnerThrottled ? 'bad' : 'neutral' },
    { node: 'api', label: 'Throttled by', value: o.by, tone: o.appThrottled ? 'bad' : 'neutral' },
    { node: 'api', label: 'Burst absorbed for', value: o.burstSeconds === null ? 'not needed' : `${o.burstSeconds} s`, num: o.burstSeconds ?? 0 },
    { node: 'backend', label: 'Reaching the backend', value: `${o.backend}/s`, num: o.backend },
    { node: 'cloudwatch', label: '4XXError rate', value: `${o.errorRate}%`, num: o.errorRate, tone: o.errorRate ? 'bad' : 'good' },
  ]
}

export function apigwConfig(ctx: SimContext): ConfigFile[] {
  const s = apigwParams(ctx.params)
  const o = apigwOutcome(s)
  return [
    { node: 'api', path: 'throttling, in the order applied', text: `1 usage plan (partner key): ${s.plan ? `rateLimit ${s.plan}, burstLimit ${o.planBurst}` : 'no throttle'}\n2 method GET /orders on prod: ${s.method ? `rate ${APIGW_METHOD_RATE}, burst ${APIGW_METHOD_BURST}` : 'no throttle set'}\n3 account, this Region: rate ${APIGW_ACCOUNT_RATE}, burst ${APIGW_ACCOUNT_BURST}` },
    { node: 'backend', path: 'this example', text: `app ${APIGW_APP_RATE} + partner ${s.partner} = ${o.demand} req/s\n429: usage plan ${o.byPlan}, method ${o.byMethod}, account ${o.byAccount}\nserved: app ${o.appServed}, partner ${o.partnerServed}` },
  ]
}
