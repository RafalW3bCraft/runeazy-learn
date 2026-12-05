import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── S3 request rates per prefix ──
//
// Amazon S3 User Guide: S3 supports at least 3,500 PUT/COPY/POST/DELETE or 11,000 GET/HEAD requests per second per
// partitioned prefix and scales to higher rates as traffic grows, gradually; while it scales, requests can get
// 503 Slow Down. A prefix that received little or no traffic is not yet scaled. The slash is not special, so
// folder-like names do not spread load by themselves; adding a character from a hash of the key to the start
// spreads keys over 16 stable prefixes that S3 scales for once. Here an event pipeline writes (or reads) objects at a
// rate you set, at the first minute of a new day. With date-first keys all of the day's traffic lands on a prefix
// that had none yesterday; this model gives that cold prefix one partition's rate until S3 scales, a
// simplification. With hash-first keys the 16 prefixes carry traffic every day, so S3 has already scaled for them.

export interface S3Setup { scheme: string; rate: number; op: string }

export const S3_PUT_LIMIT = 3500
export const S3_GET_LIMIT = 11000
export const S3_HASH_PREFIXES = 16

export function s3Params(params: Params): S3Setup {
  return { scheme: String(p(params, 'scheme', 'date')), rate: Number(p(params, 'rate', 8000)), op: String(p(params, 'op', 'PUT')) }
}

export function s3Outcome(s: S3Setup) {
  const prefixes = s.scheme === 'hash' ? S3_HASH_PREFIXES : 1
  const limit = s.op === 'GET' ? S3_GET_LIMIT : S3_PUT_LIMIT
  const capacity = prefixes * limit
  const slow = Math.max(0, s.rate - capacity)
  return {
    prefixes, limit, capacity, slow,
    perPrefix: Math.round(s.rate / prefixes),
    errorRate: s.rate ? Math.round((slow * 100) / s.rate) : 0,
  }
}

/** Each cycle: one second of requests at the first minute of a new day, then a pause. */
export function s3Cycle(round: number, ctx: SimContext) {
  const s = s3Params(ctx.params)
  const o = s3Outcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['app', 's3'], color: COLORS.request, tag: `${s.rate} ${s.op}/s` })
    ctx.emit({ hops: ['s3', 'prefixes'], color: o.slow ? COLORS.miss : COLORS.request, tag: s.scheme === 'hash' ? `${o.perPrefix}/s x 16` : `${o.perPrefix}/s on 1`, back: true, backColor: COLORS.hit, delay: 0.4 })
    if (o.slow) ctx.emit({ hops: ['s3', 'app'], color: COLORS.error, tag: `${o.slow}/s 503 Slow Down`, reply: true, delay: 1 })
    ctx.log('s3', `${s.op} ${s.rate}/s over ${o.prefixes} prefix${o.prefixes > 1 ? 'es' : ''}, at least ${o.limit}/s each${o.slow ? `: ${o.slow}/s get 503 Slow Down until S3 scales` : ''}`, o.slow ? 'err' : 'ok')
  } else {
    ctx.emit({ hops: ['s3', 'cloudwatch'], color: COLORS.sync, tag: `5xx ${o.errorRate}%` })
    ctx.log('prefixes', s.scheme === 'hash' ? `keys like 7/events/2026-12-05/...: 16 prefixes, busy every day` : `keys like events/2026-12-05/...: today's prefix had no traffic yesterday`, 'info')
  }
  return 1.3
}

export function s3Stats(ctx: SimContext): Stat[] {
  const s = s3Params(ctx.params)
  const o = s3Outcome(s)
  return [
    { node: 's3', label: 'Slow Down per second', value: String(o.slow), num: o.slow, tone: o.slow ? 'bad' : 'good' },
    { node: 'prefixes', label: 'Per prefix', value: `${o.perPrefix}/s`, num: o.perPrefix },
    { node: 'prefixes', label: 'Prefixes in use', value: String(o.prefixes), num: o.prefixes },
    { node: 'cloudwatch', label: 'Error rate', value: `${o.errorRate}%`, num: o.errorRate, tone: o.errorRate ? 'bad' : 'good' },
    { node: 'app', label: 'Requests', value: `${s.rate}/s`, num: s.rate },
  ]
}

export function s3Config(ctx: SimContext): ConfigFile[] {
  const s = s3Params(ctx.params)
  const o = s3Outcome(s)
  return [
    { node: 'prefixes', path: 'object keys', text: s.scheme === 'hash' ? `7/events/2026-12-05/14/9f2c.json\n(first character from a hash of the key:\n 16 prefixes, 0-9 and a-f)` : `events/2026-12-05/14/9f2c.json\n(every key of the day shares one prefix,\n new each midnight)` },
    { node: 's3', path: 'this example', text: `${s.op}: at least ${o.limit}/s per partitioned prefix\n${o.prefixes} x ${o.limit} = ${o.capacity}/s for ${s.rate}/s\n503 Slow Down: ${o.slow}/s` },
  ]
}
