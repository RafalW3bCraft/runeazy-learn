import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, clock, every, p } from '../types'

/**
 * DDoS protection and web application firewalls, from the defender's side.
 *
 * The shop, shop.example.com, sits behind an edge network (Cloudflare on the stage). Three of its points of presence
 * are drawn: Frankfurt, London and Singapore. Its origin is NGINX in front of the shop's Node.js app, in one data
 * centre with a 10 Gbps link. The app can answer CAPACITY requests a second.
 *
 * Shoppers send SHOPPERS requests a second (times the Spike factor). A scanner sends PROBES requests a second that
 * look for SQL injection holes. A botnet can send one of three attacks:
 *   volumetric  1,200 Gbps of junk UDP (reflected answers the shop never asked for). It fills links, nothing else.
 *   syn         200 million SYN packets a second, about 100 Gbps. It fills a server's table of half-open connections.
 *   http        2 million HTTPS requests a second from BOTS bots, each a search, the most expensive page there is.
 *
 * The numbers are worked out from the controls each frame (they are rates, far too many to draw), and eased towards
 * their new value so the charts move. A few packets are drawn as samples of each kind of traffic.
 *
 * Where traffic lands: with anycast every PoP announces the shop's address, so traffic goes to the nearest one (the
 * shares below); without it the address lives in Frankfurt only. A PoP that is down: anycast routes around it.
 * A PoP's link holds LINK_GBPS; past that it drops packets at random, shoppers' too.
 *
 * At the edge: volumetric and SYN floods are scrubbed (dropped, or answered with SYN cookies) and never reach the
 * origin. An HTTP flood looks like real requests and passes on, unless the rate limit per IP, the challenge or the
 * WAF stops it. The managed WAF rules stop the scanner's probes, not the flood. Strict rules also block 3% of real
 * shoppers (false positives). A tight rate limit blocks shoppers behind shared addresses (offices, mobile carriers).
 *
 * The origin's address leaked: the botnet aims at it directly, past the edge. A public origin takes it all. An origin
 * that only accepts the edge's addresses refuses the bots' connections (so an HTTP flood is stopped), but a flood of
 * packets still fills its 10 Gbps link. A tunnel leaves the origin with no public address at all: the leak is
 * useless and the attack goes back to the edge.
 */
const SHOPPERS = 2000
const PROBES = 5
const CAPACITY = 8000
const LINK_GBPS = 600
const ORIGIN_GBPS = 10
const BOTS = 4000
const HTTP_RPS = 2_000_000
const VOLUME_GBPS = 1200
const SYN_PPS = 200_000_000
const SYN_GBPS = 100
/** Bytes on the wire for one shopper request and its answer, to work out how full the origin's link is. */
const BYTES_PER_REQUEST = 40_000
const WAF_STRICT_FP = 0.03
const CHALLENGE_SHARE = 0.03
const CHALLENGE_FAIL = 0.002
const BOT_SOLVES = 0.002
const TAU = 1.2

const POPS = ['pop1', 'pop2', 'pop3'] as const
type Pop = (typeof POPS)[number]
/** Where shoppers and bots are: the share each PoP gets with anycast. */
const SHOPPER_SHARE: Record<Pop, number> = { pop1: 0.4, pop2: 0.35, pop3: 0.25 }
const BOT_SHARE: Record<Pop, number> = { pop1: 0.3, pop2: 0.3, pop3: 0.4 }

type Attack = 'none' | 'volumetric' | 'syn' | 'http'

/** Share of shoppers' requests a rate limit of `limit` requests a minute per IP turns away: those behind shared addresses. */
function limitFalsePositives(limit: number) {
  if (limit <= 0) return 0
  if (limit <= 30) return 0.05
  if (limit <= 60) return 0.01
  if (limit <= 90) return 0.003
  return 0
}

const settings = (ctx: SimContext) => ({
  attack: p(ctx.params, 'attack', 'none') as Attack,
  anycast: p(ctx.params, 'anycast', true),
  waf: p(ctx.params, 'waf', 'off'),
  limit: p(ctx.params, 'rateLimit', 0),
  challenge: p(ctx.params, 'challenge', false),
  leak: p(ctx.params, 'leak', false),
  origin: p(ctx.params, 'origin', 'public'),
})

interface Model {
  /** How much of each PoP's link is used, as a share (1 = full). */
  link: Record<Pop, number>
  /** What reaches each PoP. */
  shopShare: Record<Pop, number>
  botShare: Record<Pop, number>
  /** Attack dropped at each PoP, in the attack's own unit a second. */
  dropped: Record<Pop, number>
  limited: Record<Pop, number>
  wafBlocks: Record<Pop, number>
  /** The attack goes straight to the origin's leaked address. */
  direct: boolean
  originLink: number
  arriving: number
  refused: number
  probesAtOrigin: number
  load: number
  answered: number
  /** Share of shoppers' requests that get a page. */
  served: number
  /** Share of shoppers' requests turned away by a rule meant for attackers. */
  mistaken: number
  /** Share of shoppers' requests lost because a link or the app was full. */
  lostToLoad: number
  attackSize: number
}

function model(ctx: SimContext): Model {
  const set = settings(ctx)
  const up = POPS.filter((x) => !ctx.failed.has(x))
  const zero = () => ({ pop1: 0, pop2: 0, pop3: 0 })
  const shopShare = zero()
  const botShare = zero()
  if (set.anycast) {
    const shopTotal = up.reduce((a, x) => a + SHOPPER_SHARE[x], 0)
    const botTotal = up.reduce((a, x) => a + BOT_SHARE[x], 0)
    for (const x of up) {
      shopShare[x] = SHOPPER_SHARE[x] / shopTotal
      botShare[x] = BOT_SHARE[x] / botTotal
    }
  } else if (up.includes('pop1')) {
    shopShare.pop1 = 1
    botShare.pop1 = 1
  }
  const reachEdge = up.length && (set.anycast || up.includes('pop1')) ? 1 : 0
  const shoppers = SHOPPERS * ctx.traffic
  const direct = set.leak && set.origin !== 'tunnel' && set.attack !== 'none'
  const attackAtEdge = direct ? 'none' : set.attack

  // The links of the PoPs.
  const link = zero()
  const dropped = zero()
  const limited = zero()
  const wafBlocks = zero()
  let shopLinkOk = 0
  const attackGbps = attackAtEdge === 'volumetric' ? VOLUME_GBPS : attackAtEdge === 'syn' ? SYN_GBPS : attackAtEdge === 'http' ? 8 : 0
  for (const x of POPS) {
    const gbps = attackGbps * botShare[x] + (shoppers * shopShare[x] * BYTES_PER_REQUEST * 8) / 1e9
    link[x] = gbps / LINK_GBPS
    const ok = link[x] > 1 ? 1 / link[x] : 1
    shopLinkOk += shopShare[x] * ok
    if (attackAtEdge === 'volumetric') dropped[x] = VOLUME_GBPS * botShare[x] * ok
    if (attackAtEdge === 'syn') dropped[x] = SYN_PPS * botShare[x] * ok
  }
  shopLinkOk *= reachEdge

  // Rules at the edge, for shoppers.
  const wafFp = set.waf === 'strict' ? WAF_STRICT_FP : 0
  const limitFp = limitFalsePositives(set.limit)
  const challengeFail = set.challenge ? CHALLENGE_SHARE * CHALLENGE_FAIL * 10 : 0
  const mistaken = 1 - (1 - wafFp) * (1 - limitFp) * (1 - challengeFail)
  const shoppersPassed = shoppers * shopLinkOk * (1 - mistaken)

  // An HTTP flood at the edge: what the rate limit and the challenge let through.
  let botsPassed = 0
  if (attackAtEdge === 'http') {
    const perIp = HTTP_RPS / BOTS
    let pass = perIp * (set.challenge ? BOT_SOLVES : 1)
    if (set.limit > 0) pass = Math.min(pass, set.limit / 60)
    botsPassed = BOTS * pass * reachEdge
    for (const x of POPS) {
      const offered = HTTP_RPS * botShare[x]
      const afterChallenge = offered * (set.challenge ? BOT_SOLVES : 1)
      const allowed = BOTS * botShare[x] * pass
      limited[x] = Math.max(0, afterChallenge - allowed)
      dropped[x] = offered - allowed
    }
  }
  const probesBlocked = set.waf !== 'off' || set.challenge
  for (const x of POPS) {
    wafBlocks[x] = probesBlocked && x === 'pop2' && !ctx.failed.has('pop2') ? PROBES : 0
    if (set.waf === 'strict') wafBlocks[x] += shoppers * shopShare[x] * WAF_STRICT_FP
  }
  const probesAtOrigin = !probesBlocked && reachEdge ? PROBES : 0

  // The origin.
  let originLink = ((shoppersPassed + botsPassed) * BYTES_PER_REQUEST * 8) / 1e9 / ORIGIN_GBPS
  let arriving = shoppersPassed + botsPassed + probesAtOrigin
  let refused = 0
  let originOk = 1
  let directLoad = 0
  if (direct) {
    if (set.attack === 'volumetric') originLink += VOLUME_GBPS / ORIGIN_GBPS
    else if (set.attack === 'syn') {
      originLink += SYN_GBPS / ORIGIN_GBPS
      if (set.origin === 'public') {
        // The table of half-open connections is full: almost no new connection gets in.
        originOk = 0.05
        arriving += SYN_PPS
      } else refused = SYN_PPS
    } else if (set.attack === 'http') {
      if (set.origin === 'public') {
        directLoad = HTTP_RPS
        arriving += HTTP_RPS
      } else {
        refused = HTTP_RPS
        originLink += 1 / ORIGIN_GBPS
      }
    }
  }
  if (originLink > 1) originOk = Math.min(originOk, 1 / originLink)
  const originUp = !ctx.failed.has('origin') && !ctx.failed.has('app')
  const load = originUp ? (shoppersPassed + botsPassed + directLoad) * originOk + probesAtOrigin : 0
  const appOk = load > CAPACITY ? CAPACITY / load : 1
  const served = originUp ? (shopLinkOk * (1 - mistaken) * originOk * appOk) : 0
  const lostToLoad = Math.max(0, 1 - served - mistaken * shopLinkOk)
  const attackSize = set.attack === 'volumetric' ? VOLUME_GBPS : set.attack === 'syn' ? SYN_PPS : set.attack === 'http' ? HTTP_RPS : 0
  return {
    link,
    shopShare,
    botShare,
    dropped,
    limited,
    wafBlocks,
    direct,
    originLink: originUp || direct ? originLink : 0,
    arriving: !ctx.failed.has('origin') ? arriving : 0,
    refused: !ctx.failed.has('origin') ? refused : 0,
    probesAtOrigin: originUp ? probesAtOrigin : 0,
    load,
    answered: Math.min(load, CAPACITY),
    served,
    mistaken: mistaken * shopLinkOk,
    lostToLoad,
    attackSize,
  }
}

/** 2,000; 2.0 M; 200 M. */
function big(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} M`
  return Math.round(n).toLocaleString('en-GB')
}
const percent = (share: number) => `${Math.round(share * 100).toLocaleString('en-GB')}%`
const percent1 = (share: number) => `${(share * 100).toFixed(1)}%`

/** The numbers shown, eased towards the model. */
type Shown = Record<string, number>

interface S {
  shopAcc: { t: number }
  botAcc: { t: number }
  probeAcc: { t: number }
  logAcc: { t: number }
  v: Shown
  started: boolean
}

function ease(s: S, key: string, target: number, dt: number) {
  const now = s.v[key]
  s.v[key] = now === undefined || !s.started ? target : now + (target - now) * Math.min(1, dt / TAU)
}

const ATTACK_UNIT: Record<Attack, string> = { none: '', volumetric: 'Gbps', syn: 'SYN/s', http: 'req/s' }

function pickPop(ctx: SimContext, share: Record<Pop, number>): Pop | undefined {
  let r = ctx.rand()
  for (const x of POPS) {
    r -= share[x]
    if (r < 0 && share[x] > 0) return x
  }
  return POPS.find((x) => share[x] > 0)
}

export const ddosWaf: Scenario<S> = {
  init: () => ({ shopAcc: { t: 0 }, botAcc: { t: 0 }, probeAcc: { t: 0 }, logAcc: { t: 0 }, v: {}, started: false }),

  tick(s, ctx, dt) {
    const set = settings(ctx)
    const m = model(ctx)
    for (const x of POPS) {
      ease(s, `${x}.link`, m.link[x], dt)
      ease(s, `${x}.dropped`, m.dropped[x], dt)
      ease(s, `${x}.limited`, m.limited[x], dt)
      ease(s, `${x}.waf`, m.wafBlocks[x], dt)
    }
    ease(s, 'served', m.served, dt)
    ease(s, 'mistaken', m.mistaken, dt)
    ease(s, 'originLink', m.originLink, dt)
    ease(s, 'arriving', m.arriving, dt)
    ease(s, 'refused', m.refused, dt)
    ease(s, 'probes', m.probesAtOrigin, dt)
    ease(s, 'load', m.load, dt)
    ease(s, 'answered', m.answered, dt)
    s.started = true

    // Sample packets: shoppers.
    const originUp = !ctx.failed.has('origin') && !ctx.failed.has('app')
    every(s.shopAcc, 3 * Math.min(ctx.traffic, 2), dt, () => {
      const pop = pickPop(ctx, m.shopShare)
      if (!pop) {
        ctx.emit({ hops: ['shoppers', set.anycast ? 'pop2' : 'pop1'], color: COLORS.request, dropAt: 1, dropTag: 'no route' })
        return
      }
      const r = ctx.rand()
      const linkOk = m.link[pop] > 1 ? 1 / m.link[pop] : 1
      if (ctx.rand() > linkOk) {
        ctx.emit({ hops: ['shoppers', pop], color: COLORS.request, dropAt: 1, dropTag: 'link full' })
        return
      }
      const share = Math.max(0.0001, m.served + m.mistaken + m.lostToLoad)
      if (r < m.mistaken / share) {
        ctx.emit({ hops: ['shoppers', pop], color: COLORS.request, dropAt: 1, dropTag: set.waf === 'strict' ? '403' : '429' })
        return
      }
      if (!originUp || r > (m.mistaken + m.served) / share) {
        ctx.emit({ hops: ['shoppers', pop, 'origin', 'app'], color: COLORS.request, dropAt: m.direct && m.originLink > 1 ? 2 : 3, dropTag: '522' })
        return
      }
      ctx.emit({ hops: ['shoppers', pop, 'origin', 'app'], color: COLORS.request, back: true, backColor: COLORS.hit })
    })

    // Sample packets: the attack.
    if (set.attack !== 'none') {
      every(s.botAcc, 5, dt, () => {
        if (m.direct) {
          const pass = set.attack === 'http' && set.origin === 'public'
          ctx.emit({ hops: pass ? ['bots', 'origin', 'app'] : ['bots', 'origin'], color: COLORS.write, dropAt: pass ? undefined : 1, dropTag: set.origin === 'allowlist' && set.attack !== 'volumetric' ? 'refused' : 'link full' })
          return
        }
        const pop = pickPop(ctx, m.botShare)
        if (!pop) return
        if (set.attack === 'http') {
          const total = m.dropped[pop] + (HTTP_RPS * m.botShare[pop] - m.dropped[pop])
          const passShare = total > 0 ? 1 - m.dropped[pop] / total : 0
          if (ctx.rand() < passShare) ctx.emit({ hops: ['bots', pop, 'origin', 'app'], color: COLORS.write })
          else ctx.emit({ hops: ['bots', pop], color: COLORS.write, dropAt: 1, dropTag: set.challenge && !(set.limit > 0) ? 'challenge' : '429' })
          return
        }
        ctx.emit({ hops: ['bots', pop], color: COLORS.write, dropAt: 1, dropTag: 'scrubbed' })
      })
    }

    // Sample packets: the scanner's probes.
    every(s.probeAcc, 0.8, dt, () => {
      const pop: Pop = set.anycast || ctx.failed.has('pop1') ? 'pop2' : 'pop1'
      if (ctx.failed.has('pop2')) return
      if (m.probesAtOrigin === 0 && (set.waf !== 'off' || set.challenge)) {
        ctx.emit({ hops: ['scanner', 'pop2'], color: COLORS.dns, dropAt: 1, dropTag: '403' })
        return
      }
      if (pop === 'pop2' && originUp) ctx.emit({ hops: ['scanner', 'pop2', 'origin', 'app'], color: COLORS.dns, back: true, backColor: COLORS.error })
    })

    // Log lines, a few a second.
    every(s.logAcc, 0.5, dt, () => {
      const t = clock(ctx.time)
      if (set.waf !== 'off' && !ctx.failed.has('pop2'))
        ctx.log('pop2', `${t} action=block rule=942100 "SQL Injection Attack Detected via libinjection" src=203.0.113.7 uri="/products?id=42'..."`, 'ok')
      else if (!ctx.failed.has('origin') && !ctx.failed.has('pop2'))
        ctx.log('origin', `${t} 172.70.85.12 "GET /products?id=42%27%20OR%201=1 HTTP/1.1" 500 "sqlmap-like scanner"`, 'warn')
      if (m.direct && set.attack !== 'none' && !ctx.failed.has('origin'))
        ctx.log('origin', `${t} ${set.origin === 'public' ? 'connections from 4,000 addresses that are not the edge: the address has leaked' : 'iptables: dropping packets from addresses outside the edge ranges'}`, set.origin === 'public' ? 'err' : 'warn')
      if (!m.direct && set.attack === 'http' && set.limit > 0 && !ctx.failed.has('pop1'))
        ctx.log('pop1', `${t} action=ratelimit src=198.51.100.23 rate=500/s limit=${set.limit}/min path=/search`, 'ok')
      if (!m.direct && (set.attack === 'volumetric' || set.attack === 'syn') && !ctx.failed.has('pop1'))
        ctx.log('pop1', `${t} ddos: ${set.attack === 'syn' ? 'SYN flood, answering with SYN cookies' : 'UDP flood from port 53 and 11211, dropped'} link=${percent(m.link.pop1)}`, m.link.pop1 > 1 ? 'err' : 'ok')
      if (m.load > CAPACITY && originUp) ctx.log('app', `${t} event loop lag 2400 ms, ${big(m.load)} req/s offered, answering ${big(CAPACITY)}`, 'err')
    })
  },

  stats(s, ctx) {
    const set = settings(ctx)
    const out: Stat[] = []
    const served = s.v.served ?? 0
    const mistaken = s.v.mistaken ?? 0
    out.push({ node: 'shoppers', label: 'Shoppers served', value: percent(served), num: Math.round(served * 100), tone: served > 0.95 ? 'good' : served < 0.8 ? 'bad' : 'neutral' })
    out.push({ node: 'shoppers', label: 'Blocked by mistake', value: percent1(mistaken), num: Math.round(mistaken * 1000) / 10, tone: mistaken > 0.005 ? 'bad' : 'good' })
    out.push({ node: 'shoppers', label: 'Sent / s', value: big(SHOPPERS * ctx.traffic), num: SHOPPERS * ctx.traffic })
    const size = set.attack === 'volumetric' ? VOLUME_GBPS : set.attack === 'syn' ? SYN_PPS : set.attack === 'http' ? HTTP_RPS : 0
    out.push({ node: 'bots', label: 'Attack traffic', value: size ? `${big(size)} ${ATTACK_UNIT[set.attack]}` : 'none', num: size, tone: size ? 'bad' : 'neutral' })
    out.push({ node: 'bots', label: 'Aimed at', value: set.attack === 'none' ? 'nothing' : set.leak && set.origin !== 'tunnel' ? 'the origin address' : 'the edge' })
    out.push({ node: 'scanner', label: 'Probes / s', value: String(PROBES), num: PROBES })
    for (const x of POPS) {
      if (ctx.failed.has(x)) continue
      const link = s.v[`${x}.link`] ?? 0
      out.push({ node: x, label: 'Link used', value: percent(link), num: Math.round(link * 100), tone: link > 1 ? 'bad' : link > 0.8 ? 'neutral' : 'good' })
      const dropped = s.v[`${x}.dropped`] ?? 0
      out.push({ node: x, label: 'Attack dropped', value: dropped >= 1 ? `${big(dropped)} ${ATTACK_UNIT[set.attack] || '/s'}` : '0', num: dropped })
      const limited = s.v[`${x}.limited`] ?? 0
      out.push({ node: x, label: 'Rate-limited / s', value: big(limited), num: Math.round(limited) })
      const waf = s.v[`${x}.waf`] ?? 0
      out.push({ node: x, label: 'WAF blocks / s', value: waf < 10 ? waf.toFixed(1) : big(waf), num: Math.round(waf * 10) / 10 })
    }
    if (!ctx.failed.has('origin')) {
      const link = s.v.originLink ?? 0
      out.push({ node: 'origin', label: 'Origin link used', value: percent(link), num: Math.round(link * 100), tone: link > 1 ? 'bad' : 'good' })
      out.push({ node: 'origin', label: 'Arriving / s', value: big(s.v.arriving ?? 0), num: Math.round(s.v.arriving ?? 0) })
      out.push({ node: 'origin', label: 'Refused by firewall / s', value: big(s.v.refused ?? 0), num: Math.round(s.v.refused ?? 0) })
      const probes = s.v.probes ?? 0
      out.push({ node: 'origin', label: 'Probes at origin / s', value: probes.toFixed(1), num: Math.round(probes * 10) / 10, tone: probes > 0.5 ? 'bad' : 'good' })
    }
    if (!ctx.failed.has('app')) {
      const load = s.v.load ?? 0
      const cpu = Math.min(1, load / CAPACITY)
      out.push({ node: 'app', label: 'App CPU', value: percent(cpu), num: Math.round(cpu * 100), tone: cpu > 0.9 ? 'bad' : cpu > 0.7 ? 'neutral' : 'good' })
      out.push({ node: 'app', label: 'Answered / s', value: big(s.v.answered ?? 0), num: Math.round(s.v.answered ?? 0) })
      const failing = Math.max(0, load - CAPACITY)
      out.push({ node: 'app', label: 'Turned away / s', value: big(failing), num: Math.round(failing), tone: failing > 0 ? 'bad' : 'good' })
    }
    return out
  },

  loads(s) {
    const out: Record<string, number> = {}
    for (const x of POPS) out[x] = Math.min(1, s.v[`${x}.link`] ?? 0)
    out.origin = Math.min(1, s.v.originLink ?? 0)
    out.app = Math.min(1, (s.v.load ?? 0) / CAPACITY)
    return out
  },

  config(_s, ctx) {
    const set = settings(ctx)
    const files: ConfigFile[] = [
      {
        node: 'pop2',
        path: '/zones/shop.example.com/security.yaml',
        text: [
          '# The shop zone\'s security settings at the edge (a summary, applied in every PoP)',
          `anycast: ${set.anycast ? 'on      # every PoP announces 198.51.100.10' : 'off     # 198.51.100.10 is announced from Frankfurt only'}`,
          'ddos_protection: on   # volumetric and SYN floods scrubbed in every PoP',
          `waf_managed_rules: ${set.waf === 'off' ? 'off' : set.waf === 'strict' ? 'on\n  paranoia_level: 3   # catches more, blocks some real shoppers' : 'on\n  paranoia_level: 1'}`,
          set.limit > 0
            ? `rate_limit:\n  match: "*shop.example.com/*"\n  per: ip\n  requests: ${set.limit}\n  period: 60s\n  action: block   # 429 for 60 s`
            : 'rate_limit: off',
          `challenge: ${set.challenge ? 'managed   # clients with a poor score must pass a check' : 'off'}`,
        ].join('\n'),
      },
      {
        node: 'origin',
        path: '/etc/nginx/conf.d/shop.conf',
        text: [
          'server {',
          '    listen 443 ssl;',
          '    server_name shop.example.com;',
          '    # the real client address, from the edge',
          '    set_real_ip_from 173.245.48.0/20;',
          '    real_ip_header CF-Connecting-IP;',
          ...(set.origin === 'allowlist' ? ['    # only the edge may connect (iptables does the same below NGINX)', '    allow 173.245.48.0/20;', '    allow 103.21.244.0/22;', '    deny all;'] : []),
          '    location / { proxy_pass http://app:3000; }',
          '}',
          ...(set.origin === 'tunnel' ? ['# no listen on a public address: cloudflared keeps an outbound tunnel open to the edge'] : []),
        ].join('\n'),
      },
    ]
    return files
  },

  onCommand(s, cmd, ctx) {
    const set = settings(ctx)
    const m = model(ctx)
    if (cmd === 'curl') {
      if (m.served < 0.5) {
        ctx.print('HTTP/2 522', 'err')
        ctx.print('server: cloudflare')
        ctx.print('# 522: the edge could not reach the origin in time', 'warn')
      } else {
        ctx.print('HTTP/2 200', 'ok')
        ctx.print('server: cloudflare')
        ctx.print(`cf-ray: 8a1f2c3d4e5f6a7b-${set.anycast ? 'LHR' : 'FRA'}`)
        ctx.print('cf-cache-status: DYNAMIC')
      }
      ctx.print(`# ${percent(s.v.served ?? 0)} of shoppers' requests get a page right now`, 'info')
      return
    }
    if (cmd === 'dig') {
      ctx.print('198.51.100.10')
      ctx.print(set.anycast ? '# one address, announced by every PoP: you reach the nearest' : '# one address, announced by Frankfurt only', 'info')
      return
    }
    if (cmd === 'ss') {
      if (ctx.failed.has('origin')) {
        ctx.print('ssh: connect to host origin.shop.internal port 22: Connection timed out', 'err')
        return
      }
      const synFlood = m.direct && set.attack === 'syn' && set.origin === 'public'
      ctx.print('Total: 2412')
      ctx.print(`TCP:   ${synFlood ? '262144 (estab 61, closed 4, orphaned 0, synrecv 262079, timewait 0)' : '1820 (estab 1790, closed 22, orphaned 0, synrecv 8, timewait 0)'}`, synFlood ? 'err' : 'ok')
      ctx.print(synFlood ? '# the table of half-open connections is full: new shoppers cannot connect' : '# a handful of half-open connections: normal', 'info')
      return
    }
    if (cmd === 'iptables') {
      ctx.print('Chain INPUT (policy ' + (set.origin === 'allowlist' ? 'DROP' : 'ACCEPT') + ')')
      ctx.print('target  prot  source             destination')
      if (set.origin === 'allowlist') {
        ctx.print('ACCEPT  tcp   173.245.48.0/20    0.0.0.0/0   tcp dpt:443')
        ctx.print('ACCEPT  tcp   103.21.244.0/22    0.0.0.0/0   tcp dpt:443')
        ctx.print(`# ${big(m.refused)} packets a second refused from everyone else`, 'info')
      } else if (set.origin === 'tunnel') {
        ctx.print('# no inbound rule for 443: the origin has no public address; cloudflared dials out', 'info')
      } else {
        ctx.print('ACCEPT  tcp   0.0.0.0/0          0.0.0.0/0   tcp dpt:443')
        ctx.print('# open to anyone who knows the address', 'warn')
      }
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
