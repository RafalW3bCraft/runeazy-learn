import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Anycast and global traffic routing: shop.example.com runs in three sites, London, Virginia and Singapore, and users
 * in Paris, New York and Singapore must each be sent to one of them. Two ways to do it:
 *
 *   DNS (GSLB)  The shop's authoritative DNS answers with the unicast address of the site nearest the user's resolver,
 *               leaving out sites its health checks see as down. Each city's resolvers cache an answer for the TTL.
 *               Each city is modelled as RESOLVERS resolvers, each with its own cached answer and its own expiry,
 *               staggered, so a change reaches a city gradually. A health check runs every CHECK s, and a site is
 *               left out after 2 failed checks in a row (5 to 10 s), and put back after 2 passes.
 *               (For the learner: a new TTL counts at once, for answers already cached too.)
 *   Anycast     Every site announces the same prefix, 198.51.100.0/24, with BGP. Each city's ISP picks the best route
 *               from its own preference list (BGP, not distance). A site that fails stops announcing and the
 *               internet converges CONVERGE s later; until then its traffic is lost. A site that comes back is
 *               announced again, CONVERGE s later, and its users move back.
 *
 * Twists: "Route flaps" makes the Paris ISP's best route alternate between London and Virginia every FLAP s.
 * "Singapore ISP routes via the US" puts Virginia first in the Singapore ISP's preference. "Long downloads" keeps
 * OPEN long-lived TCP connections per city: in anycast mode, a connection whose city is now routed to another
 * site arrives at a site that has no state for it, and is reset. A site that fails breaks its connections in both modes.
 *
 * Behind each site, its edge proxies forward to the app of its region (London to Europe, Virginia and Singapore to
 * the US) over the shop's own network, and to the other region when that app is down: the front door stays.
 */
const CITIES = ['paris', 'nyc', 'sgp'] as const
const SITES = ['lon', 'iad', 'sin'] as const
type City = (typeof CITIES)[number]
type Site = (typeof SITES)[number]
type App = 'euApp' | 'usApp'

const RESOLVERS = 20
const CHECK = 5
const CONVERGE = 3
const FLAP = 10
const OPEN = 10
const CAP = 10
const WINDOW = 3

/** Round trip in ms from each city to each site. */
const RTT: Record<City, Record<Site, number>> = {
  paris: { lon: 10, iad: 85, sin: 160 },
  nyc: { lon: 75, iad: 8, sin: 230 },
  sgp: { lon: 165, iad: 225, sin: 5 },
}
const NAME: Record<Site, string> = { lon: 'London', iad: 'Virginia', sin: 'Singapore' }
const CITY: Record<City, string> = { paris: 'Paris', nyc: 'New York', sgp: 'Singapore' }
const IP: Record<Site, string> = { lon: '203.0.113.10', iad: '203.0.113.20', sin: '203.0.113.30' }
const ANYCAST = '198.51.100.1'
const HOME: Record<Site, App> = { lon: 'euApp', iad: 'usApp', sin: 'usApp' }
const OTHER: Record<App, App> = { euApp: 'usApp', usApp: 'euApp' }
/** ms from a site to an app, over the shop's own network. */
const TO_APP: Record<Site, Record<App, number>> = { lon: { euApp: 2, usApp: 75 }, iad: { euApp: 75, usApp: 2 }, sin: { euApp: 160, usApp: 190 } }
const APP_NAME: Record<App, string> = { euApp: 'Europe', usApp: 'US' }

interface Resolver {
  site: Site
  at: number
}
interface Conn {
  city: City
  site: Site
  end: number
  /** Opened over the anycast address, so it follows the routes. */
  any: boolean
}
interface S {
  acc: Record<City, { t: number }>
  resolvers: Record<City, Resolver[]>
  recent: Record<City, { t: number; ok: boolean; rtt: number }[]>
  last: Record<City, Site | undefined>
  arrivals: Record<Site, RateMeter>
  backend: Record<Site, number>
  dnsQueries: RateMeter
  /** What the GSLB's health checks believe. */
  healthy: Record<Site, boolean>
  fails: Record<Site, number>
  passes: Record<Site, number>
  checkAcc: { t: number }
  announced: Record<Site, boolean>
  changeAt: Record<Site, number | undefined>
  route: Record<City, Site | undefined>
  mode: string
  routeChanges: number
  resets: number
  conns: Conn[]
}

const settings = (ctx: SimContext) => ({
  mode: p(ctx.params, 'routing', 'dns'),
  ttl: p(ctx.params, 'ttl', 60),
  health: p(ctx.params, 'health', true),
  flap: p(ctx.params, 'flap', false),
  sgPath: p(ctx.params, 'sgPath', false),
  longConns: p(ctx.params, 'longConns', false),
  rps: p(ctx.params, 'rps', 3),
})

const down = (ctx: SimContext, id: string) => ctx.failed.has(id)

/** Sites in the order each city's ISP prefers their routes to the anycast prefix. */
function preference(city: City, ctx: SimContext): Site[] {
  const set = settings(ctx)
  if (city === 'paris') return set.flap && Math.floor(ctx.time / FLAP) % 2 === 1 ? ['iad', 'lon', 'sin'] : ['lon', 'iad', 'sin']
  if (city === 'nyc') return ['iad', 'lon', 'sin']
  return set.sgPath ? ['iad', 'sin', 'lon'] : ['sin', 'iad', 'lon']
}

const anycastRoute = (s: S, city: City, ctx: SimContext) => preference(city, ctx).find((site) => s.announced[site])

/** The GSLB's answer for a city's resolver: the nearest site its health checks see as up. */
function answer(s: S, city: City, ctx: SimContext): Site {
  const byDistance = [...SITES].sort((a, b) => RTT[city][a] - RTT[city][b])
  if (!settings(ctx).health) return byDistance[0]
  return byDistance.find((site) => s.healthy[site]) ?? byDistance[0]
}

const expired = (r: Resolver, ctx: SimContext) => ctx.time >= r.at + settings(ctx).ttl

function record(s: S, city: City, ctx: SimContext, ok: boolean, rtt = 0) {
  s.recent[city].push({ t: ctx.time, ok, rtt })
  while (s.recent[city].length && s.recent[city][0].t < ctx.time - WINDOW) s.recent[city].shift()
}

function request(s: S, city: City, ctx: SimContext) {
  const set = settings(ctx)
  let site: Site | undefined
  if (set.mode === 'anycast') {
    site = s.route[city]
    if (!site) {
      record(s, city, ctx, false)
      ctx.emit({ hops: [city, 'net'], color: COLORS.request, dropAt: 1 })
      return
    }
  } else {
    const r = s.resolvers[city][Math.floor(ctx.rand() * RESOLVERS)]
    if (expired(r, ctx)) {
      s.dnsQueries.mark(ctx.time)
      if (down(ctx, 'gslb')) {
        record(s, city, ctx, false)
        ctx.emit({ hops: [city, 'gslb'], color: COLORS.dns, dropAt: 1 })
        return
      }
      const before = r.site
      r.site = answer(s, city, ctx)
      r.at = ctx.time
      ctx.emit({ hops: [city, 'gslb'], color: COLORS.dns, back: true, speed: 2 })
      if (before !== r.site || ctx.rand() < 0.15)
        ctx.log('gslb', `query shop.example.com A from ${CITY[city]} resolver: answer ${IP[r.site]} (${NAME[r.site]}), TTL ${set.ttl}`, before !== r.site ? 'warn' : 'info')
    }
    site = r.site
  }
  s.last[city] = site
  if (down(ctx, site)) {
    record(s, city, ctx, false)
    ctx.emit({ hops: [city, 'net', site], color: COLORS.request, dropAt: 2 })
    return
  }
  s.arrivals[site].mark(ctx.time)
  const rate = s.arrivals[site].rate(ctx.time)
  if (rate > CAP && ctx.rand() < (rate - CAP) / rate) {
    record(s, city, ctx, false)
    ctx.emit({ hops: [city, 'net', site], color: COLORS.request, dropAt: 2, dropTag: '503' })
    if (ctx.rand() < 0.2) ctx.log(site, `edge ${NAME[site]}: over capacity (${num(rate)} of ${CAP} requests / s), 503 Service Unavailable`, 'err')
    return
  }
  const app = !down(ctx, HOME[site]) ? HOME[site] : !down(ctx, OTHER[HOME[site]]) ? OTHER[HOME[site]] : undefined
  if (!app) {
    record(s, city, ctx, false)
    ctx.emit({ hops: [city, 'net', site, HOME[site]], color: COLORS.request, dropAt: 3, dropTag: '502' })
    return
  }
  s.backend[site] = TO_APP[site][app]
  if (app !== HOME[site] && ctx.rand() < 0.1) ctx.log(site, `upstream app-${APP_NAME[HOME[site]].toLowerCase()} unhealthy: forwarding to app-${APP_NAME[app].toLowerCase()} (+${TO_APP[site][app]} ms)`, 'warn')
  const rtt = RTT[city][site] * (0.95 + 0.1 * ctx.rand())
  record(s, city, ctx, true, rtt)
  ctx.emit({ hops: [city, 'net', site, app], color: COLORS.request, back: true, backColor: COLORS.hit, speed: 1.5 })
}

/** The GSLB's health checks, every CHECK s. */
function healthChecks(s: S, ctx: SimContext) {
  if (down(ctx, 'gslb')) return
  for (const site of SITES) {
    const ok = !down(ctx, site)
    if (ok) {
      s.fails[site] = 0
      s.passes[site]++
      if (!s.healthy[site] && s.passes[site] >= 2) {
        s.healthy[site] = true
        ctx.log('gslb', `health check https://${IP[site]}/healthz: 200 OK (2 of 2): ${NAME[site]} back in answers`, 'ok')
      }
    } else {
      s.passes[site] = 0
      s.fails[site]++
      ctx.log('gslb', `health check https://${IP[site]}/healthz: timeout (${Math.min(2, s.fails[site])} of 2)${s.fails[site] === 2 ? `: ${NAME[site]} removed from answers` : ''}`, s.fails[site] >= 2 ? 'err' : 'warn')
      if (s.fails[site] >= 2) s.healthy[site] = false
    }
  }
}

/** Each site announces the prefix while it is up; the internet sees a change CONVERGE s later. */
function bgp(s: S, ctx: SimContext) {
  for (const site of SITES) {
    const want = !down(ctx, site)
    if (want === s.announced[site]) {
      s.changeAt[site] = undefined
      continue
    }
    if (s.changeAt[site] === undefined) s.changeAt[site] = ctx.time + CONVERGE
    if (ctx.time >= s.changeAt[site]!) {
      s.announced[site] = want
      s.changeAt[site] = undefined
      ctx.emit({ hops: [site, 'net'], color: want ? COLORS.sync : COLORS.error, speed: 2 })
      ctx.log(site, want ? `bird: transit: announcing 198.51.100.0/24 (AS 64500)` : `bird: transit: session down, 198.51.100.0/24 withdrawn`, want ? 'ok' : 'err')
    }
  }
}

function routes(s: S, ctx: SimContext) {
  const anycast = settings(ctx).mode === 'anycast'
  for (const city of CITIES) {
    const now = anycastRoute(s, city, ctx)
    if (anycast && s.mode === 'anycast' && now !== s.route[city]) {
      s.routeChanges++
      ctx.log('net', `${CITY[city]} ISP: best path to 198.51.100.0/24 now ${now ? `via ${NAME[now]}` : 'none'} (was ${s.route[city] ? NAME[s.route[city]!] : 'none'})`, now ? 'warn' : 'err')
    }
    s.route[city] = now
  }
  s.mode = settings(ctx).mode
}

function connections(s: S, ctx: SimContext) {
  const set = settings(ctx)
  if (!set.longConns) {
    s.conns = []
    return
  }
  const resetAt: Partial<Record<City, { n: number; to?: Site }>> = {}
  s.conns = s.conns.filter((c) => {
    if (ctx.time >= c.end) return false
    const moved = c.any && set.mode === 'anycast' && s.route[c.city] !== c.site
    if (down(ctx, c.site) || moved) {
      s.resets++
      const r = (resetAt[c.city] ??= { n: 0 })
      r.n++
      r.to = moved ? s.route[c.city] : c.site
      return false
    }
    return true
  })
  for (const city of CITIES) {
    const r = resetAt[city]
    if (!r) continue
    if (r.to && r.to !== s.last[city]) ctx.emit({ hops: [city, 'net', r.to], color: COLORS.error, dropAt: 2, dropTag: 'RST' })
    else ctx.emit({ hops: [city, 'net'], color: COLORS.error, dropAt: 1, dropTag: 'RST' })
    ctx.log('net', `${CITY[city]}: ${r.n} long downloads reset${r.to && !down(ctx, r.to) ? `: their packets now reach ${NAME[r.to]}, which has no state for them` : ': their site is gone'}`, 'err')
  }
  for (const city of CITIES) {
    let open = s.conns.filter((c) => c.city === city).length
    while (open < OPEN) {
      const site = set.mode === 'anycast' ? s.route[city] : s.resolvers[city][Math.floor(ctx.rand() * RESOLVERS)].site
      if (!site || down(ctx, site)) break
      s.conns.push({ city, site, end: ctx.time + 20 + ctx.rand() * 20, any: set.mode === 'anycast' })
      open++
    }
  }
}

export const anycastGslb: Scenario<S> = {
  init: () => ({
    acc: { paris: { t: 0 }, nyc: { t: 0.3 }, sgp: { t: 0.6 } },
    resolvers: {
      paris: Array.from({ length: RESOLVERS }, (_, i) => ({ site: 'lon' as Site, at: -(i / RESOLVERS) * 60 })),
      nyc: Array.from({ length: RESOLVERS }, (_, i) => ({ site: 'iad' as Site, at: -(i / RESOLVERS) * 60 })),
      sgp: Array.from({ length: RESOLVERS }, (_, i) => ({ site: 'sin' as Site, at: -(i / RESOLVERS) * 60 })),
    },
    recent: { paris: [], nyc: [], sgp: [] },
    last: { paris: undefined, nyc: undefined, sgp: undefined },
    arrivals: { lon: new RateMeter(), iad: new RateMeter(), sin: new RateMeter() },
    backend: { lon: 2, iad: 2, sin: 190 },
    dnsQueries: new RateMeter(),
    healthy: { lon: true, iad: true, sin: true },
    fails: { lon: 0, iad: 0, sin: 0 },
    passes: { lon: 2, iad: 2, sin: 2 },
    checkAcc: { t: 0 },
    announced: { lon: true, iad: true, sin: true },
    changeAt: { lon: undefined, iad: undefined, sin: undefined },
    route: { paris: 'lon', nyc: 'iad', sgp: 'sin' },
    mode: 'dns',
    routeChanges: 0,
    resets: 0,
    conns: [],
  }),

  tick(s, ctx, dt) {
    every(s.checkAcc, 1 / CHECK, dt, () => healthChecks(s, ctx))
    bgp(s, ctx)
    routes(s, ctx)
    connections(s, ctx)
    const rate = settings(ctx).rps * ctx.traffic
    for (const city of CITIES) every(s.acc[city], rate, dt, () => request(s, city, ctx))
  },

  stats(s, ctx) {
    const set = settings(ctx)
    const out: Stat[] = []
    for (const city of CITIES) {
      const recent = s.recent[city].filter((r) => r.t >= ctx.time - WINDOW)
      const ok = recent.filter((r) => r.ok)
      const rtt = ok.length ? ok.reduce((a, r) => a + r.rtt, 0) / ok.length : 0
      const failed = recent.length ? (recent.length - ok.length) / recent.length : 0
      out.push(
        { node: city, label: 'Round trip', value: ok.length ? `${Math.round(rtt)} ms` : '–', num: Math.round(rtt), tone: rtt > 100 ? 'bad' : rtt > 40 ? 'neutral' : 'good' },
        { node: city, label: 'Failed', value: `${Math.round(failed * 100)}%`, num: Math.round(failed * 100), tone: failed > 0.02 ? 'bad' : 'good' },
        { node: city, label: 'Site', value: s.last[city] ? NAME[s.last[city]!] : '–' },
      )
    }
    for (const site of SITES) {
      const load = s.arrivals[site].rate(ctx.time) / CAP
      out.push(
        { node: site, label: 'Load', value: `${Math.round(load * 100)}%`, num: Math.round(load * 100), tone: load > 0.9 ? 'bad' : load > 0.6 ? 'neutral' : 'good' },
        { node: site, label: 'To backend', value: `${s.backend[site]} ms`, num: s.backend[site], tone: s.backend[site] > 100 ? 'neutral' : 'good' },
      )
      if (set.mode === 'anycast') out.push({ node: site, label: 'BGP', value: s.announced[site] ? 'announced' : 'withdrawn', num: s.announced[site] ? 1 : 0, tone: s.announced[site] ? 'good' : 'bad' })
    }
    const inAnswers = set.health ? SITES.filter((x) => s.healthy[x]).length : 3
    out.push(
      { node: 'gslb', label: 'Sites in answers', value: `${inAnswers} of 3`, num: inAnswers, tone: inAnswers < 3 ? 'bad' : 'good' },
      { node: 'gslb', label: 'DNS queries / s', value: num(s.dnsQueries.rate(ctx.time)), num: s.dnsQueries.rate(ctx.time) },
      { node: 'net', label: 'Route changes', value: String(s.routeChanges), num: s.routeChanges },
      { node: 'net', label: 'Connections reset', value: String(s.resets), num: s.resets, tone: s.resets ? 'bad' : 'good' },
    )
    return out
  },

  config(s, ctx) {
    const set = settings(ctx)
    const files: ConfigFile[] = [
      {
        node: 'gslb',
        path: '/etc/gslb/shop.example.com.yaml',
        text:
          set.mode === 'anycast'
            ? ['# Anycast: one answer for everyone; BGP picks the site', 'name: shop.example.com', 'type: A', `answer: ${ANYCAST}`, 'ttl: 300', 'health_check: none   # a site that fails withdraws its route'].join('\n')
            : [
                '# DNS-based global load balancing',
                'name: shop.example.com',
                'type: A',
                'policy: geo   # nearest site to the resolver',
                `ttl: ${set.ttl}`,
                'pools:',
                `  - london     ${IP.lon}`,
                `  - virginia   ${IP.iad}`,
                `  - singapore  ${IP.sin}`,
                'health_check:',
                `  enabled: ${set.health}`,
                '  url: https://{ip}/healthz',
                `  interval: ${CHECK}s`,
                '  unhealthy_after: 2   # failures in a row',
              ].join('\n'),
      },
      {
        node: 'lon',
        path: '/etc/bird/bird.conf',
        text: [
          '# London edge router: announce the anycast prefix',
          'router id 192.0.2.1;',
          'protocol static anycast_v4 {',
          '  ipv4;',
          '  route 198.51.100.0/24 blackhole;',
          '}',
          'protocol bgp transit {',
          '  local as 64500;',
          '  neighbor 192.0.2.254 as 64510;',
          '  ipv4 { export where proto = "anycast_v4"; };',
          '}',
          '# healthd disables anycast_v4 when the edge fails',
        ].join('\n'),
      },
    ]
    if (s.conns.length || set.longConns) files.push({ node: 'net', path: '/etc/sysctl.d/edge.conf', text: '# Every edge has its own TCP state: a connection that\n# moves to another site mid-stream is answered with RST\nnet.ipv4.tcp_keepalive_time = 60' })
    return files
  },

  onCommand(s, cmd, ctx) {
    const set = settings(ctx)
    if (cmd === 'dig') {
      if (set.mode === 'anycast') {
        ctx.print(`shop.example.com.\t300\tIN\tA\t${ANYCAST}`, 'ok')
        ctx.print('# the same address for every user: the network picks the site', 'info')
        return
      }
      const r = s.resolvers.paris[0]
      if (expired(r, ctx)) {
        if (down(ctx, 'gslb')) {
          ctx.print(';; connection timed out; no servers could be reached', 'err')
          return
        }
        r.site = answer(s, 'paris', ctx)
        r.at = ctx.time
      }
      const left = Math.max(0, Math.ceil(r.at + set.ttl - ctx.time))
      ctx.print(`shop.example.com.\t${left}\tIN\tA\t${IP[r.site]}`, down(ctx, r.site) ? 'warn' : 'ok')
      ctx.print(`# the Paris resolver's answer: ${NAME[r.site]}, cached for ${left} s more`, 'info')
      if (down(ctx, r.site)) ctx.print(`# ${NAME[r.site]} is down, but this answer stays until the TTL runs out`, 'warn')
      return
    }
    if (cmd === 'trace') {
      const site = anycastRoute(s, 'paris', ctx)
      ctx.print(`traceroute to ${ANYCAST}, 30 hops max`)
      ctx.print(' 1  192.168.1.1  1.1 ms')
      ctx.print(' 2  100.64.0.1  4.2 ms   (Paris ISP)')
      if (!site) {
        ctx.print(' 3  * * *', 'err')
        ctx.print('# no route: no site announces 198.51.100.0/24', 'err')
        return
      }
      ctx.print(` 3  192.0.2.254  ${num(RTT.paris[site] * 0.8, 1)} ms   (handed to AS 64500 for ${NAME[site]})`)
      ctx.print(down(ctx, site) ? ' 4  * * *' : ` 4  ${ANYCAST}  ${num(RTT.paris[site], 1)} ms   (edge-${site}-1, ${NAME[site]})`, down(ctx, site) ? 'err' : 'ok')
      if (down(ctx, site)) ctx.print(`# ${NAME[site]} is down but still announced: traffic is lost until the route is withdrawn`, 'err')
      return
    }
    if (cmd === 'routes') {
      const pref = preference('paris', ctx)
      const best = anycastRoute(s, 'paris', ctx)
      ctx.print('Table master4:')
      const shown = pref.filter((x) => s.announced[x])
      if (!shown.length) ctx.print('198.51.100.0/24  unreachable', 'err')
      for (const [i, site] of shown.entries()) {
        const path = site === 'lon' ? '64500' : site === 'iad' ? '64502 64500' : '64503 64502 64500'
        ctx.print(`${i === 0 ? '198.51.100.0/24' : '               '}  ${site === best ? '*' : ' '} via ${NAME[site]} peer  [BGP] AS path: ${path}`, site === best ? 'ok' : 'info')
      }
      ctx.print('# the Paris ISP router picks one best path (*) by its own rules, not by distance', 'info')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
