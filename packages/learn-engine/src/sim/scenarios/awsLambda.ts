import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Lambda concurrency in one account ──
//
// AWS Lambda Developer Guide: concurrency = average requests per second x average duration in seconds; by default
// an account's functions share a pool of 1,000 concurrent executions per Region, and run out of it by being
// throttled; each function can add at most 1,000 execution environments every 10 seconds. Reserved concurrency is
// both a floor and a ceiling: no other function can use it, and the function cannot scale past it; at least 100 must
// stay unreserved. Two functions share the account here: checkout, 400 requests a second of 0.5 s (concurrency 200),
// and an image job of 2 s each whose rate you set. When the shared pool is full, this model gives every arriving
// request the same chance of being throttled, so functions without reservations get shares in proportion to their
// demand: a simplification. The rates and durations are this example's.

export interface LambdaSetup { image: number; reserve: number; cap: boolean }

export const LAMBDA_LIMIT = 1000
export const CHECKOUT_RATE = 400
export const CHECKOUT_SECONDS = 0.5
export const IMAGE_SECONDS = 2
export const IMAGE_CAP = 400

export function lambdaParams(params: Params): LambdaSetup {
  return { image: Number(p(params, 'image', 300)), reserve: Number(p(params, 'reserve', '0')), cap: Boolean(p(params, 'cap', false)) }
}

export function lambdaOutcome(s: LambdaSetup) {
  const checkoutNeed = CHECKOUT_RATE * CHECKOUT_SECONDS
  const imageNeed = s.image * IMAGE_SECONDS
  const pool = LAMBDA_LIMIT - s.reserve - (s.cap ? IMAGE_CAP : 0) // unreserved
  // functions with reservations get up to their reservation, never more
  let checkoutServed = s.reserve ? Math.min(checkoutNeed, s.reserve) : 0
  let imageServed = s.cap ? Math.min(imageNeed, IMAGE_CAP) : 0
  const sharing = [!s.reserve ? checkoutNeed : 0, !s.cap ? imageNeed : 0]
  const want = sharing[0] + sharing[1]
  const share = want > pool ? pool / want : 1
  if (!s.reserve) checkoutServed = checkoutNeed * share
  if (!s.cap) imageServed = imageNeed * share
  const round = (x: number) => Math.round(x * 10) / 10
  return {
    checkoutNeed, imageNeed, pool,
    checkoutServed: round(checkoutServed), imageServed: round(imageServed),
    checkoutThrottled: round((checkoutNeed - checkoutServed) / CHECKOUT_SECONDS),
    imageThrottled: round((imageNeed - imageServed) / IMAGE_SECONDS),
    inUse: Math.round(checkoutServed + imageServed),
  }
}

/** Each cycle: a second of both functions' invocations against the shared pool, then a pause. */
export function lambdaCycle(round: number, ctx: SimContext) {
  const s = lambdaParams(ctx.params)
  const o = lambdaOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['shoppers', 'checkout'], color: COLORS.request, tag: `${CHECKOUT_RATE} req/s`, back: !o.checkoutThrottled, backColor: COLORS.hit })
    if (o.checkoutThrottled) ctx.emit({ hops: ['checkout', 'shoppers'], color: COLORS.error, tag: `${o.checkoutThrottled}/s throttled`, reply: true, delay: 0.9 })
    ctx.log('checkout', `concurrency ${o.checkoutServed} of ${o.checkoutNeed} needed${s.reserve ? ` (reserved ${s.reserve})` : ''}${o.checkoutThrottled ? `: ${o.checkoutThrottled} requests/s throttled` : ''}`, o.checkoutThrottled ? 'err' : 'ok')
  } else {
    ctx.emit({ hops: ['uploads', 'images'], color: COLORS.request, tag: `${s.image} req/s`, back: !o.imageThrottled, backColor: COLORS.hit })
    if (o.imageThrottled) ctx.emit({ hops: ['images', 'uploads'], color: COLORS.error, tag: `${o.imageThrottled}/s throttled`, reply: true, delay: 0.9 })
    ctx.log('images', `concurrency ${o.imageServed} of ${o.imageNeed} needed${s.cap ? ` (reserved ${IMAGE_CAP})` : ''}${o.imageThrottled ? `: ${o.imageThrottled} requests/s throttled` : ''}`, o.imageThrottled ? 'warn' : 'ok')
    ctx.emit({ hops: ['images', 'account'], color: COLORS.sync, tag: `${o.inUse} of ${LAMBDA_LIMIT} in use`, delay: 0.5 })
  }
  return 1.3
}

export function lambdaStats(ctx: SimContext): Stat[] {
  const s = lambdaParams(ctx.params)
  const o = lambdaOutcome(s)
  return [
    { node: 'checkout', label: 'Checkout throttled', value: String(o.checkoutThrottled), num: o.checkoutThrottled, tone: o.checkoutThrottled ? 'bad' : 'good' },
    { node: 'images', label: 'Image job throttled', value: String(o.imageThrottled), num: o.imageThrottled, tone: o.imageThrottled ? 'bad' : 'good' },
    { node: 'account', label: 'Concurrency in use', value: `${o.inUse}`, num: o.inUse },
    { node: 'account', label: 'Unreserved pool', value: String(o.pool), num: o.pool },
    { node: 'shoppers', label: 'Requests', value: `${CHECKOUT_RATE}/s`, num: CHECKOUT_RATE },
    { node: 'uploads', label: 'Requests', value: `${s.image}/s`, num: s.image },
  ]
}

export function lambdaConfig(ctx: SimContext): ConfigFile[] {
  const s = lambdaParams(ctx.params)
  const o = lambdaOutcome(s)
  return [
    { node: 'account', path: 'account concurrency (one Region)', text: `limit: ${LAMBDA_LIMIT}\nreserved: checkout ${s.reserve || 'none'}, image job ${s.cap ? IMAGE_CAP : 'none'}\nunreserved pool: ${o.pool}` },
    { node: 'checkout', path: 'concurrency needed', text: `checkout: ${CHECKOUT_RATE} req/s x ${CHECKOUT_SECONDS} s = ${o.checkoutNeed}\nimage job: ${s.image} req/s x ${IMAGE_SECONDS} s = ${o.imageNeed}` },
  ]
}
