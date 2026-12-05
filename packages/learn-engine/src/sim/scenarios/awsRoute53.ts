import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Route 53 failover routing: how long until users leave a dead endpoint ──
//
// Amazon Route 53 Developer Guide and API reference: a failover record pair answers with the primary record while
// its health check is healthy and with the secondary when it is not (and with the primary again when both are
// unhealthy). Health checkers in locations around the world each send a request at the request interval, 30 seconds
// by default or 10 seconds (fast, extra charge; it cannot be changed after creation). The failure threshold is the
// number of consecutive checks an endpoint must fail, or pass, to change status: 3 by default, 1 to 10. Route 53
// considers the endpoint healthy while more than 18% of checkers report it healthy. Route 53 does not run a check
// when a query arrives; it answers from the current status. The record's TTL is how long recursive resolvers cache
// an answer, so users can be sent to the dead endpoint for up to one TTL after the answer changes. AWS recommends
// a TTL of 60 seconds or less for records with a health check; shorter TTLs mean more queries and a higher bill.
// Simplifications, all this model's: detection is counted as interval x threshold seconds (the first failed check
// can come a whole interval after the endpoint dies; check timeouts, the 18% vote and the time for the status to
// reach the DNS servers are left out); resolvers are assumed to honour the TTL exactly; the secondary has no health
// check, so it always counts as healthy; the 2,000 busy resolvers that each ask once per TTL and the 180-second
// recovery goal are this example's numbers.

export interface R53Setup { interval: number; threshold: number; ttl: number }

export const R53_RESOLVERS = 2000
export const R53_GOAL = 180

export function r53Params(params: Params): R53Setup {
  return { interval: Number(p(params, 'interval', '30')), threshold: Number(p(params, 'threshold', 3)), ttl: Number(p(params, 'ttl', '3600')) }
}

export function r53Outcome(s: R53Setup) {
  const detect = s.interval * s.threshold
  const moved = detect + s.ttl
  return {
    detect, moved,
    minutes: Math.round(moved / 6) / 10,
    queries: Math.round((R53_RESOLVERS * 3600) / s.ttl),
    perMinute: 60 / s.interval,
    met: moved <= R53_GOAL,
  }
}

/** One cycle: healthy, the primary dies, checks fail, Route 53 switches the answer, caches expire, all users moved. */
export function r53Cycle(round: number, ctx: SimContext) {
  const s = r53Params(ctx.params)
  const o = r53Outcome(s)
  const turn = round % 6
  if (turn === 5) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['users', 'r53'], color: COLORS.request, tag: 'A www.example.com?', back: true, backColor: COLORS.hit, backTag: `primary, TTL ${s.ttl}` })
    ctx.emit({ hops: ['checkers', 'primary'], color: COLORS.sync, tag: 'GET /health', back: true, backColor: COLORS.hit, backTag: '200 OK', delay: 0.2 })
    ctx.emit({ hops: ['users', 'primary'], color: COLORS.request, tag: 'requests', back: true, backColor: COLORS.hit, delay: 0.7 })
    ctx.log('r53', `www.example.com A: primary healthy, answer 203.0.113.10 (TTL ${s.ttl})`, 'ok')
  } else if (turn === 1) {
    ctx.emit({ hops: ['checkers', 'primary'], color: COLORS.sync, tag: `check every ${s.interval} s` })
    ctx.emit({ hops: ['primary', 'checkers'], color: COLORS.error, tag: s.threshold > 1 ? `failed 1 of ${s.threshold}` : 'no response', reply: true, delay: 0.6 })
    ctx.emit({ hops: ['users', 'primary'], color: COLORS.request, tag: 'requests', delay: 0.2 })
    ctx.emit({ hops: ['primary', 'users'], color: COLORS.error, tag: 'no response', reply: true, delay: 0.9 })
    ctx.log('checkers', `primary stopped responding; ${s.threshold} consecutive failed check${s.threshold > 1 ? 's' : ''} needed, ${s.interval} s apart`, 'warn')
  } else if (turn === 2) {
    ctx.emit({ hops: ['primary', 'checkers'], color: COLORS.error, tag: `failed ${s.threshold} of ${s.threshold}`, reply: true })
    ctx.emit({ hops: ['checkers', 'r53'], color: COLORS.sync, tag: `unhealthy after ${o.detect} s`, delay: 0.5 })
    ctx.emit({ hops: ['users', 'primary'], color: COLORS.request, tag: 'requests', delay: 0.2 })
    ctx.emit({ hops: ['primary', 'users'], color: COLORS.error, tag: 'no response', reply: true, delay: 0.9 })
    ctx.log('r53', `after ${o.detect} s: health check unhealthy, www.example.com now answers 198.51.100.20 (secondary)`, 'warn')
  } else if (turn === 3) {
    ctx.emit({ hops: ['users', 'r53'], color: COLORS.request, tag: 'cache expired: A?', back: true, backColor: COLORS.hit, backTag: `secondary, TTL ${s.ttl}` })
    ctx.emit({ hops: ['users', 'secondary'], color: COLORS.request, tag: 'new answer', back: true, backColor: COLORS.hit, delay: 0.8 })
    ctx.emit({ hops: ['users', 'primary'], color: COLORS.miss, tag: `cached up to ${s.ttl} s`, delay: 0.3 })
    ctx.emit({ hops: ['primary', 'users'], color: COLORS.error, tag: 'no response', reply: true, delay: 1 })
    ctx.log('users', `resolvers that cached the primary keep it for up to ${s.ttl} s more`, o.met ? 'info' : 'err')
  } else {
    ctx.emit({ hops: ['users', 'secondary'], color: COLORS.request, tag: 'all requests', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['checkers', 'primary'], color: COLORS.sync, tag: 'GET /health', delay: 0.3 })
    ctx.emit({ hops: ['primary', 'checkers'], color: COLORS.error, tag: 'still failing', reply: true, delay: 0.9 })
    ctx.log('secondary', `all users arrive within ${o.moved} s (${o.detect} s to detect + ${s.ttl} s TTL); goal ${R53_GOAL} s`, o.met ? 'ok' : 'err')
  }
  return 1.3
}

export function r53Stats(ctx: SimContext): Stat[] {
  const s = r53Params(ctx.params)
  const o = r53Outcome(s)
  return [
    { node: 'users', label: 'Users moved within', value: `${o.moved} s`, num: o.moved, tone: o.met ? 'good' : 'bad' },
    { node: 'users', label: 'Cached answers last', value: `${s.ttl} s`, num: s.ttl },
    { node: 'checkers', label: 'Detected after', value: `${o.detect} s`, num: o.detect },
    { node: 'primary', label: 'Failed checks needed', value: String(s.threshold), num: s.threshold },
    { node: 'r53', label: 'Queries per hour', value: String(o.queries), num: o.queries },
    { node: 'secondary', label: 'Full traffic after', value: `${o.minutes} min`, num: o.minutes, tone: o.met ? 'good' : 'bad' },
  ]
}

export function r53Config(ctx: SimContext): ConfigFile[] {
  const s = r53Params(ctx.params)
  const o = r53Outcome(s)
  return [
    { node: 'checkers', path: 'health check (HealthCheckConfig)', text: `Type: HTTP\nIPAddress: 203.0.113.10\nPort: 80\nResourcePath: /health\nRequestInterval: ${s.interval}\nFailureThreshold: ${s.threshold}` },
    { node: 'r53', path: 'failover records for www.example.com', text: `A  PRIMARY    203.0.113.10   TTL ${s.ttl}  HealthCheckId set\nA  SECONDARY  198.51.100.20  TTL ${s.ttl}` },
    { node: 'users', path: 'this example', text: `detect: ${s.interval} s x ${s.threshold} = ${o.detect} s\nusers moved within: ${o.detect} + ${s.ttl} = ${o.moved} s (goal ${R53_GOAL} s)\n${R53_RESOLVERS} resolvers x 3600 / ${s.ttl} = ${o.queries} queries an hour` },
  ]
}
