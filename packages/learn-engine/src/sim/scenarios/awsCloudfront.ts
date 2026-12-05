import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── The CloudFront cache key and TTLs ──
//
// Amazon CloudFront Developer Guide: by default the cache key is the distribution's domain name and the URL path of
// the object; query strings, headers and cookies are not part of it. A cache policy can add them, and every distinct
// value then gets its own copy in the cache, which lowers the cache hit ratio and sends more requests to the origin.
// The policy's TTLs work together with the origin's Cache-Control header: with max-age, CloudFront caches for
// max-age held between the minimum and maximum TTL; with no header, for the default TTL (or the minimum TTL if that
// is greater); no-cache, no-store and private are respected when the minimum TTL is 0, and the object is cached for
// the minimum TTL when that is above 0. When a cached object has expired, the next request is forwarded to the origin
// (which answers 304 Not Modified or 200 OK). A cache policy's DefaultTTL defaults to 86,400 seconds and MaxTTL to
// 31,536,000.
// Here one edge location starts with an empty cache and serves one page for an hour, one viewer request a second.
// This example's workload: every request carries one of 30 ?ref= values in rotation and its own session cookie, and
// neither changes what the origin returns. Simplifications: requests are evenly spaced; a first fetch and a later
// revalidation each count as one origin request; one edge location only, with no regional edge cache or Origin
// Shield between it and the origin, and no eviction before expiry.

export interface CfrontSetup { key: string; origin: string; minttl: number }

export const CFRONT_REQUESTS = 3600
export const CFRONT_WINDOW = 3600
export const CFRONT_REFS = 30
export const CFRONT_DEFAULT_TTL = 86400
export const CFRONT_MAX_TTL = 31536000

export function cfrontParams(params: Params): CfrontSetup {
  return { key: String(p(params, 'key', 'query')), origin: String(p(params, 'origin', '60')), minttl: Number(p(params, 'minttl', 0)) }
}

/** Seconds CloudFront keeps the object, from the origin's Cache-Control header and the policy's TTLs. */
export function cfrontTtl(origin: string, minttl: number) {
  if (origin === 'nostore') return minttl
  if (origin === 'none') return Math.max(minttl, CFRONT_DEFAULT_TTL)
  return Math.min(CFRONT_MAX_TTL, Math.max(minttl, Number(origin)))
}

export function cfrontOutcome(s: CfrontSetup) {
  const variants = s.key === 'cookies' ? CFRONT_REQUESTS : s.key === 'query' ? CFRONT_REFS : 1
  const perEntry = CFRONT_REQUESTS / variants
  const gap = CFRONT_WINDOW / perEntry
  const ttl = cfrontTtl(s.origin, s.minttl)
  // Requests one fetch serves: the fetching request and those that arrive before the copy expires.
  const perFetch = ttl > 0 ? Math.ceil(ttl / gap) : 1
  const fetches = Math.ceil(perEntry / perFetch)
  const originRequests = variants * fetches
  const hits = CFRONT_REQUESTS - originRequests
  return {
    variants, perEntry, gap, ttl, fetches, originRequests, hits,
    entries: ttl > 0 ? variants : 0,
    hitRatio: Math.floor((hits * 1000) / CFRONT_REQUESTS) / 10,
  }
}

const KEY_TEXT: Record<string, string> = {
  none: 'd111111abcdef8.cloudfront.net/sale.html',
  query: 'd111111abcdef8.cloudfront.net/sale.html?ref=a17',
  cookies: 'd111111abcdef8.cloudfront.net/sale.html + session=4f9c',
}

function header(origin: string) {
  return origin === 'none' ? '(no Cache-Control header)' : origin === 'nostore' ? 'Cache-Control: no-store' : `Cache-Control: max-age=${origin}`
}

/** Each cycle: the hour's requests reach the edge, hits come from its cache, the rest go to the origin; then a pause. */
export function cfrontCycle(round: number, ctx: SimContext) {
  const s = cfrontParams(ctx.params)
  const o = cfrontOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['viewers', 'edge'], color: COLORS.request, tag: `${CFRONT_REQUESTS} GET/h` })
    ctx.emit({ hops: ['edge', 'cache'], color: COLORS.request, tag: `${o.variants} cache key${o.variants > 1 ? 's' : ''}`, back: true, backColor: o.hits ? COLORS.hit : COLORS.miss, backTag: `${o.hits} hits`, delay: 0.4 })
    ctx.emit({ hops: ['edge', 'origin'], color: COLORS.miss, tag: `${o.originRequests} to origin`, back: true, backColor: COLORS.sync, backTag: header(s.origin).replace('Cache-Control: ', ''), delay: 0.9 })
    ctx.log('edge', `GET /sale.html?ref=a17  cache key: ${KEY_TEXT[s.key]}`, 'info')
    ctx.log('edge', `${o.hits} Hit, ${o.originRequests} Miss or RefreshHit of ${CFRONT_REQUESTS}: cache hit ratio ${o.hitRatio}%`, o.hitRatio < 90 ? 'warn' : 'ok')
  } else {
    if (o.ttl > 0) ctx.emit({ hops: ['edge', 'cache'], color: COLORS.sync, tag: `keep ${o.ttl} s` })
    ctx.emit({ hops: ['edge', 'viewers'], color: o.hitRatio < 90 ? COLORS.miss : COLORS.hit, tag: `${o.hitRatio}% from cache`, reply: true, delay: 0.3 })
    ctx.log('origin', `${o.originRequests} requests this hour; response: ${header(s.origin)}`, o.hitRatio < 90 ? 'warn' : 'info')
    ctx.log('cache', o.ttl > 0 ? `${o.entries} ${o.entries > 1 ? 'copies' : 'copy'} of the page, each kept ${o.ttl} s, fetched ${o.fetches} time${o.fetches > 1 ? 's' : ''} this hour` : 'nothing stored: the origin said no-store and the minimum TTL is 0', 'info')
  }
  return 1.3
}

export function cfrontStats(ctx: SimContext): Stat[] {
  const s = cfrontParams(ctx.params)
  const o = cfrontOutcome(s)
  const low = o.hitRatio < 90
  return [
    { node: 'origin', label: 'Origin requests per hour', value: String(o.originRequests), num: o.originRequests, tone: low ? 'bad' : 'good' },
    { node: 'edge', label: 'Cache hit ratio', value: `${o.hitRatio}%`, num: o.hitRatio, tone: low ? 'bad' : 'good' },
    { node: 'cache', label: 'Cache entries', value: String(o.entries), num: o.entries },
    { node: 'cache', label: 'Cached for', value: `${o.ttl} s`, num: o.ttl },
    { node: 'viewers', label: 'Viewer requests per hour', value: String(CFRONT_REQUESTS), num: CFRONT_REQUESTS },
  ]
}

export function cfrontConfig(ctx: SimContext): ConfigFile[] {
  const s = cfrontParams(ctx.params)
  const o = cfrontOutcome(s)
  return [
    { node: 'edge', path: 'cache policy', text: `MinTTL: ${s.minttl}\nDefaultTTL: ${CFRONT_DEFAULT_TTL}\nMaxTTL: ${CFRONT_MAX_TTL}\nQueryStringBehavior: ${s.key === 'query' ? 'all' : 'none'}\nCookieBehavior: ${s.key === 'cookies' ? 'all' : 'none'}\nHeaderBehavior: none` },
    { node: 'origin', path: 'origin response', text: `HTTP/1.1 200 OK\nContent-Type: text/html\n${header(s.origin)}` },
    { node: 'cache', path: 'this example', text: `cache key: ${KEY_TEXT[s.key]}\n${o.variants} cache key${o.variants > 1 ? 's' : ''}, ${o.perEntry} requests each, one every ${o.gap} s\nkept ${o.ttl} s: ${o.fetches} origin request${o.fetches > 1 ? 's' : ''} per key\n${o.variants} x ${o.fetches} = ${o.originRequests} origin requests` },
  ]
}
