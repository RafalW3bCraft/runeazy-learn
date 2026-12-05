import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Cloud CDN cache modes ──
//
// Cloud CDN documentation (Caching overview, Change cache modes, Change TTL settings and overrides, Serve stale
// content): the cache mode of a backend decides which successful responses are stored. CACHE_ALL_STATIC, the default,
// caches static content types (by Content-Type: image/*, video/*, audio/*, font/*, CSS, JavaScript, PDF) even without
// caching directives and caches other responses only when the origin sets valid ones; text/html and application/json
// are not cached without them. USE_ORIGIN_HEADERS caches only responses with valid caching directives and forwards
// the rest to the origin every time. FORCE_CACHE_ALL caches every successful response, ignoring private and no-store,
// and uses the default TTL in place of the origin's. In every other mode a response with Cache-Control: private or
// no-store is not cached. Default TTL is 3600 s (used when the origin sets no TTL, and always in FORCE_CACHE_ALL; it
// does not apply in USE_ORIGIN_HEADERS), max TTL 86400 s (caps an origin TTL, CACHE_ALL_STATIC only) and client TTL
// 3600 s. When an entry expires Cloud CDN revalidates it with the origin; serve-while-stale (default 86400 s) serves
// the expired copy meanwhile and revalidates asynchronously.
//
// Here one cache location serves a shop at 2,000 requests a second: this example's numbers. 1,500 are for 18,000
// product images (image/jpeg, no caching headers unless the toggle adds Cache-Control: public, max-age=3600), 400 for
// 60 price URLs (application/json, Cache-Control: public, max-age=60) and 100 for /account, one URL whose HTML differs
// per signed-in user (Cache-Control: private, no Set-Cookie or Vary header). Simplifications: a steady state with
// every entry already filled, no eviction, and requests spread evenly over the URLs; each cached URL costs the origin
// one revalidation per TTL; a request answered with a stale copy during revalidation counts as a cache hit; the cache
// key is the default one (the URL, no cookies), so in FORCE_CACHE_ALL every /account request after the first gets the
// page cached for another user. Other cache locations, byte range fills and negative caching are left out.

export interface GcdnSetup { mode: string; ttl: number; headers: boolean }

export const GCDN_DEFAULT_TTL = 3600
export const GCDN_MAX_TTL = 86400
export const GCDN_CLIENT_TTL = 3600
export const GCDN_SERVE_WHILE_STALE = 86400
export const GCDN_IMAGE_MAX_AGE = 3600
export const GCDN_API_MAX_AGE = 60

/** This example's traffic at one cache location: requests a second, distinct URLs, and what the origin sends. */
export const GCDN_TRAFFIC = {
  images: { rate: 1500, urls: 18000, type: 'image/jpeg' },
  api: { rate: 400, urls: 60, type: 'application/json' },
  page: { rate: 100, urls: 1, type: 'text/html' },
} as const
export const GCDN_TOTAL = GCDN_TRAFFIC.images.rate + GCDN_TRAFFIC.api.rate + GCDN_TRAFFIC.page.rate

export function gcdnParams(params: Params): GcdnSetup {
  return {
    mode: String(p(params, 'mode', 'CACHE_ALL_STATIC')),
    ttl: Number(p(params, 'ttl', String(GCDN_DEFAULT_TTL))),
    headers: Boolean(p(params, 'headers', false)),
  }
}

/** The TTL Cloud CDN applies to a successful response, or null when the response is not cached. */
export function gcdnTtl(s: GcdnSetup, r: { isStatic: boolean; maxAge: number | null; isPrivate: boolean }): number | null {
  if (s.mode === 'FORCE_CACHE_ALL') return s.ttl
  if (r.isPrivate) return null
  if (s.mode === 'USE_ORIGIN_HEADERS') return r.maxAge
  if (r.maxAge !== null) return Math.min(r.maxAge, GCDN_MAX_TTL)
  return r.isStatic ? s.ttl : null
}

export function gcdnOutcome(s: GcdnSetup) {
  const t = GCDN_TRAFFIC
  const imageTtl = gcdnTtl(s, { isStatic: true, maxAge: s.headers ? GCDN_IMAGE_MAX_AGE : null, isPrivate: false })
  const apiTtl = gcdnTtl(s, { isStatic: false, maxAge: GCDN_API_MAX_AGE, isPrivate: false })
  const pageTtl = gcdnTtl(s, { isStatic: false, maxAge: null, isPrivate: true })
  const rows = [
    { ...t.images, ttl: imageTtl },
    { ...t.api, ttl: apiTtl },
    { ...t.page, ttl: pageTtl },
  ]
  const served = rows.reduce((sum, r) => sum + (r.ttl ? r.rate : 0), 0)
  const uncached = GCDN_TOTAL - served
  const revalidations = Math.round(rows.reduce((sum, r) => sum + (r.ttl ? Math.min(r.rate, r.urls / r.ttl) : 0), 0))
  return {
    imageTtl, apiTtl, pageTtl, served, uncached, revalidations,
    origin: uncached + revalidations,
    hitRatio: Math.round((served * 100) / GCDN_TOTAL),
    leaked: pageTtl ? t.page.rate : 0,
  }
}

const ttlText = (ttl: number | null) => (ttl ? `${ttl} s` : 'not cached')

/** Each cycle: an image, a price lookup and an account page arrive in turn, then the log entry, then a pause. */
export function gcdnCycle(round: number, ctx: SimContext) {
  const s = gcdnParams(ctx.params)
  const o = gcdnOutcome(s)
  const turn = round % 5
  if (turn === 4) return 1.4
  const fetch = (path: string, ttl: number | null, why: string) => {
    ctx.emit({ hops: ['users', 'cdn'], color: COLORS.request, tag: `GET ${path}` })
    if (ttl) ctx.emit({ hops: ['cdn', 'users'], color: COLORS.hit, tag: `cache hit, TTL ${ttl} s`, reply: true, delay: 0.5 })
    else ctx.emit({ hops: ['cdn', 'lb', 'origin'], color: COLORS.miss, tag: why, back: true, backColor: COLORS.request, delay: 0.5 })
  }
  if (turn === 0) {
    fetch('/img/4711.jpg', o.imageTtl, 'no caching headers')
    const sent = s.headers ? 'with max-age=3600' : 'without caching headers'
    ctx.log('cdn', o.imageTtl ? `image/jpeg ${sent}: cached for ${o.imageTtl} s${s.mode === 'FORCE_CACHE_ALL' ? ' (the default TTL)' : ''}` : `image/jpeg ${sent}: USE_ORIGIN_HEADERS forwards it to the origin every time`, o.imageTtl ? 'ok' : 'warn')
  } else if (turn === 1) {
    fetch('/api/prices?sku=4711', o.apiTtl, 'not cached')
    ctx.log('cdn', `application/json with max-age=60: cached for ${o.apiTtl} s${s.mode === 'FORCE_CACHE_ALL' ? ' (the default TTL replaces the origin TTL)' : ''}`, s.mode === 'FORCE_CACHE_ALL' && s.ttl > GCDN_API_MAX_AGE ? 'warn' : 'ok')
  } else if (turn === 2) {
    ctx.emit({ hops: ['users', 'cdn'], color: COLORS.request, tag: 'GET /account' })
    if (o.leaked) ctx.emit({ hops: ['cdn', 'users'], color: COLORS.error, tag: "another user's page", reply: true, delay: 0.5 })
    else ctx.emit({ hops: ['cdn', 'lb', 'origin'], color: COLORS.miss, tag: 'Cache-Control: private', back: true, backColor: COLORS.request, delay: 0.5 })
    ctx.log('cdn', o.leaked ? `text/html with Cache-Control: private: FORCE_CACHE_ALL ignores it; ${o.leaked}/s get the page cached for another user` : 'text/html with Cache-Control: private: not cached, every request goes to the origin', o.leaked ? 'err' : 'info')
  } else {
    if (o.revalidations) ctx.emit({ hops: ['cdn', 'lb', 'origin'], color: COLORS.sync, tag: `${o.revalidations}/s revalidate`, back: true, backColor: COLORS.sync })
    ctx.emit({ hops: ['cdn', 'logging'], color: COLORS.sync, tag: `hit ratio ${o.hitRatio}%`, delay: 0.3 })
    ctx.log('origin', `${o.origin} requests a second: ${o.uncached} not cached, ${o.revalidations} revalidations by Cloud-CDN-Google`, o.uncached > GCDN_TRAFFIC.page.rate ? 'warn' : 'info')
  }
  return 1.3
}

export function gcdnStats(ctx: SimContext): Stat[] {
  const s = gcdnParams(ctx.params)
  const o = gcdnOutcome(s)
  return [
    { node: 'origin', label: 'Requests reaching origin', value: `${o.origin}/s`, num: o.origin, tone: o.uncached > GCDN_TRAFFIC.page.rate ? 'bad' : 'good' },
    { node: 'origin', label: 'Revalidations', value: `${o.revalidations}/s`, num: o.revalidations },
    { node: 'cdn', label: 'Cache hit ratio', value: `${o.hitRatio}%`, num: o.hitRatio, tone: o.hitRatio < 90 ? 'bad' : 'good' },
    { node: 'cdn', label: 'Image TTL', value: ttlText(o.imageTtl), num: o.imageTtl ?? 0, tone: o.imageTtl ? 'neutral' : 'bad' },
    { node: 'cdn', label: 'API TTL', value: ttlText(o.apiTtl), num: o.apiTtl ?? 0, tone: (o.apiTtl ?? 0) > GCDN_API_MAX_AGE ? 'bad' : 'neutral' },
    { node: 'users', label: 'Private pages from cache', value: `${o.leaked}/s`, num: o.leaked, tone: o.leaked ? 'bad' : 'good', ...(o.leaked ? { failure: "users receive another user's account page" } : {}) },
    { node: 'users', label: 'Requests', value: `${GCDN_TOTAL}/s`, num: GCDN_TOTAL },
    { node: 'lb', label: 'Not cached', value: `${o.uncached}/s`, num: o.uncached },
    { node: 'logging', label: 'Served from cache', value: `${o.served}/s`, num: o.served },
  ]
}

export function gcdnConfig(ctx: SimContext): ConfigFile[] {
  const s = gcdnParams(ctx.params)
  const o = gcdnOutcome(s)
  const uses = s.mode === 'USE_ORIGIN_HEADERS'
  const t = GCDN_TRAFFIC
  return [
    { node: 'lb', path: 'backend service cdnPolicy', text: `enableCDN: true\ncacheMode: ${s.mode}\ndefaultTtl: ${uses ? 'not used in this mode' : s.ttl}\nmaxTtl: ${s.mode === 'CACHE_ALL_STATIC' ? GCDN_MAX_TTL : 'not used in this mode'}\nclientTtl: ${uses ? 'not used in this mode' : GCDN_CLIENT_TTL}\nserveWhileStale: ${GCDN_SERVE_WHILE_STALE}\nnegativeCaching: false` },
    { node: 'origin', path: 'origin responses (this example)', text: `/img/*.jpg    image/jpeg        ${s.headers ? 'Cache-Control: public, max-age=3600' : 'no caching headers'}\n/api/prices   application/json  Cache-Control: public, max-age=60\n/account      text/html         Cache-Control: private` },
    { node: 'cdn', path: 'this example', text: `images   ${t.images.rate}/s over ${t.images.urls} URLs: ${ttlText(o.imageTtl)}\nprices   ${t.api.rate}/s over ${t.api.urls} URLs: ${ttlText(o.apiTtl)}\naccount  ${t.page.rate}/s on ${t.page.urls} URL: ${ttlText(o.pageTtl)}\nfrom cache ${o.served} of ${GCDN_TOTAL} = ${o.hitRatio}%\norigin: ${o.uncached} not cached + ${o.revalidations} revalidations = ${o.origin}/s` },
  ]
}
