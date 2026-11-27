import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * HTTP and HTTPS: two laptops on a café's Wi-Fi send requests to one web server, and every message passes
 * through the Wi-Fi router on the way.
 *
 * With HTTPS off, requests and responses travel as plain text: the router's log shows every path and cookie.
 * With HTTPS on, a new connection starts with a TLS handshake (a hello out, the certificate back), and after
 * it the router sees only encrypted bytes. A connection that is kept open serves a whole visit (VISIT
 * requests) on one handshake. Without keep-alive every request pays for its own. An expired certificate is
 * refused by the browser when it arrives, although the server is healthy. A server that is down answers nothing.
 *
 * "Average wait" is worked out, not timed on the stage: one round trip between browser and server is taken as
 * 40 ms. A request on an open connection costs one round trip plus 10 ms of server work. A new connection adds
 * one round trip to connect (TCP) and, with HTTPS, one more for the TLS 1.3 handshake.
 */
const CLIENTS = ['client', 'client2']
const IP: Record<string, string> = { client: '198.51.100.24', client2: '198.51.100.77' }
const PATHS = ['/', '/products', '/cart', '/account', '/style.css', '/logo.png']
/** Requests one visitor sends before leaving: the page, its files and a few clicks. */
const VISIT = 10
/** Milliseconds for one round trip between browser and server, and for the server to build an answer. */
const RTT = 40
const SERVER = 10
/** Packets move at twice the usual speed, so a handshake is over in a few seconds. */
const FAST = 2
/** Seconds the live numbers are averaged over. */
const WINDOW = 5

/** One request. `wait` is the milliseconds it costs the visitor. */
type Req = { from: string; path: string; tls: boolean; wait: number }

/** One connection from a browser: `left` requests still to carry, and those in `queue` wait for its handshake. */
type Conn = { from: string; left: number; ready: boolean; queue: Req[] }

interface S {
  acc: { t: number }
  n: number
  https: boolean
  /** The connection each browser is keeping open, if any. */
  conns: Record<string, Conn | undefined>
  answered: RateMeter
  handshakes: RateMeter
  failed: RateMeter
  waits: { t: number; ms: number }[]
}

/** Send one request to the server. The router logs what it can see of it. */
function send(ctx: SimContext, req: Req, delay = 0) {
  const seen = req.tls ? `:443  encrypted data, ${500 + req.path.length * 23} bytes` : `:80  GET ${req.path}  Cookie: session=8f3a2c91d4`
  ctx.log('wifi', `${IP[req.from]} > 203.0.113.10${seen}`, req.tls ? 'ok' : 'warn')
  const color = req.tls ? COLORS.hit : COLORS.request
  ctx.emit({ hops: [req.from, 'wifi', 'web'], color, speed: FAST, delay, dropAt: ctx.failed.has('web') ? 2 : undefined, meta: { kind: 'req', req } })
}

export const httpHttps: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, n: 0, https: true, conns: {}, answered: new RateMeter(), handshakes: new RateMeter(), failed: new RateMeter(), waits: [] }),

  tick(s, ctx, dt) {
    const https = p(ctx.params, 'https', true)
    const keep = p(ctx.params, 'keepAlive', true)
    // Open connections do not survive a change of protocol, a server that went away, or keep-alive being off.
    if (https !== s.https || !keep || ctx.failed.has('web')) s.conns = {}
    s.https = https

    every(s.acc, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => {
      const from = CLIENTS[Math.floor(ctx.rand() * CLIENTS.length)]
      const req: Req = { from, path: PATHS[s.n++ % PATHS.length], tls: https, wait: RTT + SERVER }
      const open = s.conns[from]
      if (open && open.left > 0) {
        open.left--
        return open.ready ? send(ctx, req) : void open.queue.push(req)
      }
      // A new connection: one round trip to connect and, with HTTPS, one more for the handshake.
      req.wait += https ? 2 * RTT : RTT
      const conn: Conn = { from, left: VISIT - 1, ready: !https, queue: [req] }
      if (keep) s.conns[from] = conn
      if (!https) return send(ctx, req)
      ctx.log('wifi', `${IP[from]} > 203.0.113.10:443  TLS hello, server name: shop.example.com`, 'info')
      ctx.emit({ hops: [from, 'wifi', 'web'], color: COLORS.sync, speed: FAST, dropAt: ctx.failed.has('web') ? 2 : undefined, meta: { kind: 'hello', conn } })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    const up = !dropped && !ctx.failed.has('web')
    if (kind === 'hello' || kind === 'cert') {
      const conn = trip.meta!.conn as Conn
      if (kind === 'hello' && up) {
        // The server answers the hello with its certificate. An expired one is refused when it reaches the browser.
        const expired = p(ctx.params, 'expired', false)
        return ctx.emit({ hops: ['web', 'wifi', conn.from], color: COLORS.sync, speed: FAST, dropAt: expired ? 2 : undefined, reply: true, meta: { kind: 'cert', conn } })
      }
      if (kind === 'cert' && !dropped) {
        conn.ready = true
        s.handshakes.mark(ctx.time)
        // Requests that were waiting for the connection now leave one after another.
        return conn.queue.splice(0).forEach((req, i) => send(ctx, req, i * 0.25))
      }
      // No connection: the server is down, or the browser refused the certificate. Every request waiting on it fails.
      if (s.conns[conn.from] === conn) s.conns[conn.from] = undefined
      return conn.queue.splice(0).forEach(() => s.failed.mark(ctx.time))
    }
    const req = trip.meta?.req as Req | undefined
    if (!req) return
    if (kind === 'res') {
      s.answered.mark(ctx.time)
      s.waits.push({ t: ctx.time, ms: req.wait })
    } else if (!up) {
      s.failed.mark(ctx.time)
    } else {
      ctx.log('web', `${IP[req.from]} - - [${clock(ctx.time)}] "GET ${req.path} HTTP/1.1" 200`, 'info')
      ctx.emit({ hops: ['web', 'wifi', req.from], color: req.tls ? COLORS.hit : COLORS.request, speed: FAST, reply: true, meta: { kind: 'res', req } })
    }
  },

  stats(s, ctx) {
    const https = p(ctx.params, 'https', true)
    const answered = s.answered.rate(ctx.time, WINDOW)
    const handshakes = s.handshakes.rate(ctx.time, WINDOW)
    const failed = s.failed.rate(ctx.time, WINDOW)
    s.waits = s.waits.filter((w) => ctx.time - w.t <= WINDOW)
    const wait = s.waits.length ? Math.round(s.waits.reduce((a, w) => a + w.ms, 0) / s.waits.length) : 0
    return [
      { node: 'web', label: 'Answered / s', value: num(answered), num: answered, tone: answered > 0 && !failed ? 'good' : 'neutral' },
      { node: 'web', label: 'TLS handshakes / s', value: num(handshakes), num: handshakes },
      { node: 'web', label: 'Average wait', value: s.waits.length ? `${wait} ms` : '–', num: wait, tone: wait > 100 ? 'bad' : 'neutral' },
      // As a number too, for its graph and the checks: 0 while only the site's name shows, 1 once every word does.
      { node: 'wifi', label: 'Wi-Fi can read', value: https ? "only the site's name" : 'every word', num: https ? 0 : 1, tone: https ? 'good' : 'bad' },
      { node: 'web', label: 'Failed / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
    ]
  },
}
