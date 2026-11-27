import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, clock } from '../types'

/**
 * How a browser loads a page: one shopper opens the kettle's page, https://shop.example/products/42, again and again,
 * and the scenario works out, for the controls of the moment, when every part of that page load happens. Then it
 * plays the load on the stage in slow motion (SLOW times real time) and shows its numbers once it is done.
 *
 * The model, in milliseconds of real time:
 *   round trip (RTT)  the phone's or the home's own link (LAST) plus the distance to whoever answers: the shop's
 *                     server in another country (ORIGIN_RTT) or a CDN edge in the shopper's city (EDGE_RTT).
 *   DNS               one round trip to the resolver, unless the name is still in the browser's cache.
 *   connect           TCP: one round trip. TLS 1.3: one more.
 *   HTML              one round trip for the request, SERVER_MS to build the page, then the bytes. Through the CDN
 *                     the edge forwards it to the shop's server, which adds that leg (ORIGIN_RTT) to the wait.
 *   the files         CSS, JavaScript and images, asked for together once the HTML has arrived, on the same
 *                     connection (HTTP/2), most important first. Scripts in the head that block rendering are
 *                     fetched at high priority; deferred scripts at low priority, after the main image.
 *   bytes             TCP slow start: a new connection may send 14 KB in its first round trip, and twice as much in
 *                     each round trip after, until the link is full (its bandwidth times the round trip). So a file
 *                     that does not fit in the window costs more round trips, not just more bandwidth.
 *   painting          the first paint (FCP) waits for the HTML and the CSS, and for any blocking script to download
 *                     and run. The largest paint (LCP) is the kettle's photo, the biggest thing on screen.
 */
const SLOW = 2.5
const PAUSE = 2.5
const SPEED = 5
const ORIGIN_RTT = 80
const EDGE_RTT = 5
const DNS_RTT = 5
const SERVER_MS = 120
const JS_RUN = 100
const INIT_WINDOW = 14
const NOT_MODIFIED = 0.3
const DISK = 5

const NETWORKS = {
  phone: { last: 70, bw: 0.5, cpu: 3, name: 'a phone on 4G' },
  broadband: { last: 10, bw: 6.25, cpu: 1, name: 'home broadband' },
} as const

interface File {
  id: string
  path: string
  raw: number
  /** Size after gzip or Brotli. Images are compressed already, so they stay the same. */
  gz: number
  kind: 'html' | 'css' | 'js' | 'hero' | 'img'
}

const HTML: File = { id: 'html', path: '/products/42', raw: 60, gz: 15, kind: 'html' }
const CSS: File = { id: 'css', path: '/static/styles.a1b2.css', raw: 80, gz: 16, kind: 'css' }
const JS: File = { id: 'js', path: '/static/app.3f9a.js', raw: 400, gz: 120, kind: 'js' }
const HERO: File = { id: 'hero', path: '/img/kettle.jpg', raw: 200, gz: 200, kind: 'hero' }
const MORE: File[] = Array.from({ length: 8 }, (_, i) => ({ id: `img${i + 1}`, path: `/img/related-${i + 1}.jpg`, raw: 40, gz: 40, kind: 'img' as const }))

export interface Settings {
  network: keyof typeof NETWORKS
  cdn: boolean
  defer: boolean
  compress: boolean
  lazy: boolean
  returning: boolean
  cacheStatic: boolean
}

export const settingsOf = (params: Record<string, unknown>): Settings => ({
  network: (params.network === 'broadband' ? 'broadband' : 'phone') as Settings['network'],
  cdn: Boolean(params.cdn ?? false),
  defer: Boolean(params.defer ?? false),
  compress: Boolean(params.compress ?? false),
  lazy: Boolean(params.lazy ?? false),
  returning: Boolean(params.returning ?? false),
  cacheStatic: Boolean(params.cacheStatic ?? false),
})

/** How one file of the page load went. */
interface Fetch {
  file: File
  /** When it was asked for, and when its last byte arrived (or it came from the browser's cache). */
  start: number
  done: number
  /** Bytes over the network, in KB. */
  kb: number
  how: 'network' | 'revalidated' | 'cache'
  /** Round trips on the critical path by the time it was done, counted from the start of its batch. */
  rounds: number
}

/** One page load, worked out in milliseconds. */
export interface Load {
  set: Settings
  rtt: number
  dns: number
  connectEnd: number
  tlsEnd: number
  ttfb: number
  htmlDone: number
  fcp: number
  lcp: number
  end: number
  roundTrips: number
  kb: number
  /** Requests that reach the shop's own server, and requests the CDN edge answers itself. */
  toOrigin: number
  atEdge: number
  /** KB the shop's server sends. */
  originKb: number
  fetches: Fetch[]
}

/**
 * Bytes on one connection with TCP slow start: the request goes out at `start`, the answer starts `think` ms after
 * it arrives, and the files come back one after another, most important first. Returns when each one is done, and
 * how many round trips that took. `window` is the connection's window, which grows as it is used.
 */
function stream(start: number, rtt: number, bw: number, conn: { window: number }, sizes: number[], think = 0) {
  const cap = bw * rtt
  const total = sizes.reduce((a, b) => a + b, 0)
  const prefix: number[] = []
  sizes.reduce((a, b, i) => (prefix[i] = a + b), 0)
  const done: number[] = []
  const rounds: number[] = []
  let t = start + rtt + think
  let round = 1
  let have = 0
  let i = 0
  while (i < sizes.length) {
    if (conn.window >= cap) {
      // The link is full: the rest comes as one steady flow.
      for (; i < sizes.length; i++) {
        done[i] = t + (prefix[i] - have) / bw
        rounds[i] = round
      }
      break
    }
    const upTo = have + conn.window
    for (; i < sizes.length && prefix[i] <= upTo; i++) {
      done[i] = t + (prefix[i] - have) / bw
      rounds[i] = round
    }
    have = Math.min(upTo, total)
    conn.window *= 2
    if (i < sizes.length) {
      t += rtt
      round++
    }
  }
  return { done, rounds }
}

/** Work out one page load for these settings. */
export function planLoad(set: Settings): Load {
  const net = NETWORKS[set.network]
  const rtt = net.last + (set.cdn ? EDGE_RTT : ORIGIN_RTT)
  const dns = set.returning ? 0 : net.last + DNS_RTT
  const connectEnd = dns + rtt
  const tlsEnd = connectEnd + rtt
  const conn = { window: INIT_WINDOW }
  const size = (f: File) => (set.compress ? f.gz : f.raw)
  const think = SERVER_MS + (set.cdn ? ORIGIN_RTT : 0)
  const html = stream(tlsEnd, rtt, net.bw, conn, [size(HTML)], think)
  const ttfb = tlsEnd + rtt + think
  const htmlDone = html.done[0]

  // The files the HTML asks for, most important first.
  // Images share the connection equally, so the big photo finishes after the small ones: it goes last of them.
  const images = set.lazy ? [HERO] : [...MORE, HERO]
  const files = set.defer ? [CSS, ...images, JS] : [CSS, JS, ...images]
  const fetches: Fetch[] = [{ file: HTML, start: tlsEnd, done: htmlDone, kb: size(HTML), how: 'network', rounds: html.rounds[0] }]
  if (set.returning && set.cacheStatic) {
    for (const f of files) fetches.push({ file: f, start: htmlDone, done: htmlDone + DISK, kb: 0, how: 'cache', rounds: 0 })
  } else {
    const revalidate = set.returning
    const sizes = files.map((f) => (revalidate ? NOT_MODIFIED : size(f)))
    const batch = stream(htmlDone, rtt, net.bw, conn, sizes)
    files.forEach((f, i) => fetches.push({ file: f, start: htmlDone, done: batch.done[i], kb: sizes[i], how: revalidate ? 'revalidated' : 'network', rounds: batch.rounds[i] }))
  }
  const at = (id: string) => fetches.find((f) => f.file.id === id)!
  const jsRun = JS_RUN * net.cpu
  const fcp = Math.max(htmlDone, at('css').done, set.defer ? 0 : at('js').done + jsRun)
  const lcp = Math.max(fcp, at('hero').done)
  const end = Math.max(lcp, ...fetches.map((f) => f.done), at('js').done + jsRun)
  const hero = at('hero')
  const roundTrips = (set.returning ? 0 : 1) + 2 + html.rounds[0] + hero.rounds
  const network = fetches.filter((f) => f.how !== 'cache')
  const statics = network.filter((f) => f.file.kind !== 'html')
  const kb = network.reduce((a, f) => a + f.kb, 0)
  return {
    set,
    rtt,
    dns,
    connectEnd,
    tlsEnd,
    ttfb,
    htmlDone,
    fcp,
    lcp,
    end,
    roundTrips,
    kb,
    toOrigin: set.cdn ? 1 : network.length,
    atEdge: set.cdn ? statics.length : 0,
    originKb: set.cdn ? size(HTML) : kb,
    fetches,
  }
}

interface S {
  /** When the next page load starts, in simulation seconds. */
  next: number
  /** The load being played: when it started, what it is, and whether its numbers are out yet. */
  playing?: { at: number; load: Load; shown: boolean; failed: boolean }
  last?: Load
  loads: number
  failedDns: number
  failedOrigin: number
  failedEdge: number
}

const ms = (n: number) => `${Math.round(n)} ms`
const sec = (n: number) => (n / 1000).toFixed(3)
const host = (set: Settings) => (set.cdn ? 'cdn' : 'origin')
const short = (f: File) => f.path.split('/').pop()!.replace(/\.[0-9a-f]{4}\./, '.')

/** Plays one page load on the stage: each step a packet, at its moment, in slow motion. */
function play(s: S, ctx: SimContext, load: Load) {
  const set = load.set
  const at = (t: number) => (t / 1000) * SLOW
  const to = host(set)
  const ip = set.cdn ? '198.51.100.7' : '203.0.113.10'
  if (!set.returning) {
    if (ctx.failed.has('dns')) {
      ctx.emit({ hops: ['browser', 'dns'], color: COLORS.dns, dropAt: 1, tag: 'shop.example?', dropTag: 'no answer', speed: SPEED })
      ctx.log('browser', 'ERR_NAME_NOT_RESOLVED: the resolver did not answer, so the browser has no address for shop.example', 'err')
      s.failedDns++
      return true
    }
    ctx.emit({ hops: ['browser', 'dns'], color: COLORS.dns, back: true, backColor: COLORS.dns, tag: 'shop.example?', backTag: ip, speed: SPEED })
    ctx.log('dns', `query: shop.example IN A -> ${ip}`)
  }
  if (ctx.failed.has(to)) {
    ctx.emit({ hops: ['browser', to], color: COLORS.request, dropAt: 1, delay: at(load.dns), tag: 'SYN', dropTag: 'refused', speed: SPEED })
    ctx.log('browser', `ERR_CONNECTION_REFUSED: nothing answered at ${ip}:443`, 'err')
    if (to === 'cdn') s.failedEdge++
    else s.failedOrigin++
    return true
  }
  ctx.emit({ hops: ['browser', to], color: COLORS.request, back: true, backColor: COLORS.request, delay: at(load.dns), tag: 'SYN', backTag: 'SYN-ACK', speed: SPEED })
  ctx.emit({ hops: ['browser', to], color: COLORS.sync, back: true, backColor: COLORS.sync, delay: at(load.connectEnd), tag: 'TLS hello', backTag: 'TLS hello', speed: SPEED })
  const html = load.fetches[0]
  const htmlHops = set.cdn ? ['browser', 'cdn', 'origin'] : ['browser', 'origin']
  if (set.cdn && ctx.failed.has('origin')) {
    ctx.emit({ hops: htmlHops, color: COLORS.request, dropAt: 2, delay: at(load.tlsEnd), tag: 'GET /products/42', dropTag: '502', speed: SPEED })
    ctx.log('cdn', '502 Bad Gateway: the shop server did not answer for /products/42', 'err')
    s.failedOrigin++
    return true
  }
  ctx.emit({ hops: htmlHops, color: COLORS.request, back: true, backColor: COLORS.hit, delay: at(load.tlsEnd), tag: 'GET /products/42', backTag: `200 · ${html.kb} KB`, speed: SPEED })
  for (const f of load.fetches.slice(1)) {
    if (f.how === 'cache') continue
    ctx.emit({
      hops: ['browser', to],
      color: COLORS.request,
      back: true,
      backColor: f.how === 'revalidated' ? COLORS.miss : f.file.kind === 'hero' ? COLORS.write : COLORS.hit,
      delay: at(f.start),
      tag: `GET ${short(f.file)}`,
      backTag: f.how === 'revalidated' ? '304' : `200 · ${f.kb} KB`,
      speed: SPEED,
    })
  }
  return false
}

function report(ctx: SimContext, load: Load) {
  const set = load.set
  ctx.log(
    'browser',
    `${clock(ctx.time)} navigation /products/42 on ${NETWORKS[set.network].name}: dns ${ms(load.dns)}, connect ${ms(load.connectEnd - load.dns)}, tls ${ms(load.tlsEnd - load.connectEnd)}, TTFB ${ms(load.ttfb)}, FCP ${ms(load.fcp)}, LCP ${ms(load.lcp)}`,
    load.lcp > 2500 ? 'warn' : 'ok',
  )
  const cached = load.fetches.filter((f) => f.how === 'cache').length
  if (cached) ctx.log('browser', `${cached} files from the disk cache, 0 bytes over the network`, 'ok')
  const origin = load.fetches.filter((f) => f.how !== 'cache' && (!set.cdn || f.file.kind === 'html'))
  for (const f of origin.slice(0, 4))
    ctx.log('origin', `198.51.100.23 - - "GET ${f.file.path} HTTP/2.0" ${f.how === 'revalidated' ? 304 : 200} ${Math.round(f.kb * 1024)}${set.compress && f.file.gz < f.file.raw ? ' gzip' : ''}`)
  if (set.cdn) ctx.log('cdn', `cf-cache-status: HIT for ${load.atEdge} static files, MISS (dynamic) for /products/42`)
}

export const pageLoadScenario: Scenario<S> = {
  init: () => ({ next: 0.2, loads: 0, failedDns: 0, failedOrigin: 0, failedEdge: 0 }),

  tick(s, ctx) {
    const now = ctx.time
    const cur = s.playing
    if (cur && !cur.shown && now >= cur.at + (cur.load.end / 1000) * SLOW + 0.6) {
      cur.shown = true
      if (!cur.failed) {
        s.last = cur.load
        s.loads++
        report(ctx, cur.load)
      }
    }
    if (now < s.next) return
    const load = planLoad(settingsOf(ctx.params))
    const failed = play(s, ctx, load)
    s.playing = { at: now, load, shown: failed, failed }
    s.next = now + (failed ? 3 : (load.end / 1000) * SLOW + 0.6 + PAUSE)
  },

  stats(s) {
    const l = s.last
    const v = (f: (l: Load) => number, unit: (n: number) => string) => (l ? unit(f(l)) : '–')
    const n = (f: (l: Load) => number) => (l ? Math.round(f(l)) : undefined)
    const out: Stat[] = [
      { node: 'browser', label: 'Time to First Byte', value: v((x) => x.ttfb, ms), num: n((x) => x.ttfb), tone: l ? (l.ttfb <= 800 ? 'good' : 'bad') : 'neutral' },
      { node: 'browser', label: 'First Contentful Paint', value: v((x) => x.fcp, ms), num: n((x) => x.fcp), tone: l ? (l.fcp <= 1800 ? 'good' : 'bad') : 'neutral' },
      { node: 'browser', label: 'Largest Contentful Paint', value: v((x) => x.lcp, ms), num: n((x) => x.lcp), tone: l ? (l.lcp <= 2500 ? 'good' : 'bad') : 'neutral' },
      { node: 'browser', label: 'Round trips', value: l ? `${l.roundTrips} × ${Math.round(l.rtt)} ms` : '–', num: n((x) => x.roundTrips) },
      { node: 'browser', label: 'Downloaded', value: v((x) => x.kb, (k) => `${Math.round(k)} KB`), num: n((x) => x.kb) },
      { node: 'dns', label: 'DNS lookup', value: v((x) => x.dns, ms), num: n((x) => x.dns) },
    ]
    const set = l?.set
    out.push({ node: 'origin', label: 'Requests per page', value: v((x) => x.toOrigin, String), num: n((x) => x.toOrigin) })
    out.push({ node: 'origin', label: 'Sent per page', value: v((x) => x.originKb, (k) => `${Math.round(k)} KB`), num: n((x) => x.originKb) })
    if (set?.cdn) out.push({ node: 'cdn', label: 'Answered at the edge', value: String(l!.atEdge), num: l!.atEdge })
    if (s.failedDns) out.push({ node: 'dns', label: 'Lookups failed', value: String(s.failedDns), num: s.failedDns, tone: 'bad' })
    if (s.failedOrigin) out.push({ node: 'origin', label: 'Requests failed', value: String(s.failedOrigin), num: s.failedOrigin, tone: 'bad' })
    if (s.failedEdge && set?.cdn) out.push({ node: 'cdn', label: 'Requests failed', value: String(s.failedEdge), num: s.failedEdge, tone: 'bad' })
    return out
  },

  config(_s, ctx) {
    const set = settingsOf(ctx.params)
    const files: ConfigFile[] = [
      {
        node: 'origin',
        path: '/etc/nginx/conf.d/shop.conf',
        text: [
          'server {',
          '  listen 443 ssl http2;',
          '  server_name shop.example;',
          `  gzip ${set.compress ? 'on' : 'off'};${set.compress ? '' : '   # text goes out at full size'}`,
          ...(set.compress ? ['  gzip_types text/css application/javascript;'] : []),
          '  location /static/ {',
          set.cacheStatic ? '    add_header Cache-Control "public, max-age=31536000, immutable";' : '    add_header Cache-Control "no-cache";   # ask again every time',
          '  }',
          '  location / {',
          '    proxy_pass http://127.0.0.1:3000;   # the shop app builds the HTML',
          '  }',
          '}',
        ].join('\n'),
      },
      {
        node: 'browser',
        path: '/srv/shop/views/product.html',
        text: [
          '<head>',
          '  <link rel="stylesheet" href="/static/styles.a1b2.css">',
          set.defer ? '  <script src="/static/app.3f9a.js" defer></script>' : '  <script src="/static/app.3f9a.js"></script>   <!-- blocks -->',
          '</head>',
          '<body>',
          '  <img src="/img/kettle.jpg" width="800" height="800" alt="Kettle">',
          set.lazy ? '  <img src="/img/related-1.jpg" loading="lazy" alt="">' : '  <img src="/img/related-1.jpg" alt="">',
          '  ... 7 more related products',
          '</body>',
        ].join('\n'),
      },
    ]
    if (set.cdn)
      files.push({
        node: 'cdn',
        path: '/edge/cache-rules.txt',
        text: ['shop.example/static/*   cache at the edge, respect origin max-age', 'shop.example/img/*      cache at the edge', 'shop.example/*          pass to origin (dynamic HTML)'].join('\n'),
      })
    return files
  },

  onCommand(s, cmd, ctx) {
    const load = s.last ?? planLoad(settingsOf(ctx.params))
    const set = load.set
    if (cmd === 'curl') {
      if (!set.returning && ctx.failed.has('dns')) return ctx.print('curl: (6) Could not resolve host: shop.example', 'err')
      if (ctx.failed.has(host(set))) return ctx.print('curl: (7) Failed to connect to shop.example port 443: Connection refused', 'err')
      ctx.print(`dns ${sec(load.dns)}  connect ${sec(load.connectEnd)}  tls ${sec(load.tlsEnd)}  ttfb ${sec(load.ttfb)}  total ${sec(load.htmlDone)}`)
      ctx.print('# seconds since the start, each one includes the steps before it', 'info')
      ctx.print(`# round trip to ${set.cdn ? 'the CDN edge' : 'the shop server'}: ${ms(load.rtt)}`, 'info')
      return
    }
    if (cmd === 'headers') {
      if (ctx.failed.has(host(set))) return ctx.print('curl: (7) Failed to connect to shop.example port 443: Connection refused', 'err')
      ctx.print('HTTP/2 200', 'ok')
      ctx.print('content-type: application/javascript')
      ctx.print(`content-length: ${(set.compress ? JS.gz : JS.raw) * 1024}`)
      if (set.compress) ctx.print('content-encoding: gzip')
      ctx.print(set.cacheStatic ? 'cache-control: public, max-age=31536000, immutable' : 'cache-control: no-cache')
      ctx.print('etag: "3f9a-64000"')
      if (set.cdn) ctx.print('cf-cache-status: HIT')
      return
    }
    if (cmd === 'waterfall') {
      ctx.print(`page load on ${NETWORKS[set.network].name}, round trip ${ms(load.rtt)}`)
      if (load.dns) ctx.print(`  ${'dns shop.example'.padEnd(26)} 0 to ${Math.round(load.dns)} ms`)
      ctx.print(`  ${'connect + TLS'.padEnd(26)} ${Math.round(load.dns)} to ${Math.round(load.tlsEnd)} ms`)
      for (const f of load.fetches) {
        const what = f.how === 'cache' ? '(disk cache)' : f.how === 'revalidated' ? '304' : `${f.kb} KB`
        ctx.print(`  ${short(f.file).padEnd(26)} ${Math.round(f.start)} to ${Math.round(f.done)} ms  ${what}`, f.file.kind === 'hero' ? 'warn' : 'info')
      }
      ctx.print(`FCP ${ms(load.fcp)}, LCP ${ms(load.lcp)} (the kettle photo)`, load.lcp <= 2500 ? 'ok' : 'warn')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}

export { pageLoadScenario as pageLoad }
