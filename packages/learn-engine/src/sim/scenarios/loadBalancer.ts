import type { Params } from '../../types'
import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, clock, every, num, p, pct } from '../types'

/**
 * Load balancer: NGINX in front of 1–5 Node.js app servers.
 *
 * Modelled on how open-source NGINX really behaves:
 *  - round robin by default, `least_conn` as the alternative;
 *  - passive health checks: a failed connection marks the server down for
 *    `fail_timeout`, and the request is retried on another server
 *    (`proxy_next_upstream`), so one dead server costs almost no errors;
 *  - requests a server was working on when it died are lost (502).
 *
 * Each app server works on WORKERS requests at once and lets QUEUE more wait
 * in line (its accept backlog). When the line is full it answers 503.
 */

/** What the load balancer knows about one backend when it picks. The learner's code receives a list of these. */
export interface ServerView {
  id: string
  /** False while NGINX has the server marked down after a failed connection. */
  healthy: boolean
  /** Requests sent to this server that have not been answered yet. */
  activeConnections: number
}

export type Algorithm = 'round-robin' | 'least-connections'

/** What the lab's toPolicy() returns. The scenario calls it instead of the built-in algorithms. */
export interface LbPolicy {
  pick(algorithm: Algorithm, servers: ServerView[]): string | null
}

const SERVERS = ['server-a', 'server-b', 'server-c', 'server-d', 'server-e']
const IP: Record<string, string> = Object.fromEntries(SERVERS.map((id, i) => [id, `10.0.1.${11 + i}`]))
/** Requests one app server can work on at the same time. */
const WORKERS = 4
/** Requests that can wait in line at one server before it starts answering 503. */
const QUEUE = 6
/** Seconds of work for a normal page, and for a slow one (a report export). */
const FAST = 0.5
const SLOW = 3
/**
 * With "slow requests" on, every third request is a slow one. With three
 * servers, round robin then hands every slow request to the same server:
 * it balances the number of requests perfectly and the work not at all.
 */
const SLOW_EVERY = 3
/** nginx: `fail_timeout`. How long a server stays marked down after a failed connection. */
const FAIL_TIMEOUT = 5
/** nginx: `proxy_next_upstream_tries`. */
const MAX_TRIES = 3
const PATHS = ['/products', '/products/42', '/cart', '/search?q=mug', '/checkout']

interface Req {
  n: number
  path: string
  work: number
  tries: number
  sent: number
  /** When it reached the app server. */
  arrived: number
  /** Set for requests the learner sent from the terminal. */
  cmd?: 'curl' | 'loop'
}

interface Server {
  /** Requests being worked on right now. */
  busy: { finish: number; req: Req }[]
  /** Requests waiting for a free worker. */
  waiting: Req[]
  /** The load balancer's count: sent here and not answered yet. */
  inFlight: number
  served: number
  /** NGINX keeps the server out of rotation until this time. */
  downUntil: number
  wasFailed: boolean
}

interface S {
  acc: { t: number }
  n: number
  turn: number
  /** Customer traffic pauses until this time (see the "loop" command). */
  quietUntil: number
  servers: Record<string, Server>
  ok: RateMeter
  errors: RateMeter
  retries: RateMeter
  outcomes: boolean[]
  /** Seconds recent requests spent inside an app server (waiting + working). */
  serverTime: number[]
  /** For the "server crash" mission: the most recent crash and recovery. */
  drill: { server: string; downAt: number; upAt: number; servedAtUp: number }
}

type Ctx = SimContext<LbPolicy>

/** Servers in the pool right now (the Servers control adds and removes them). */
const pool = (params: Params) => SERVERS.slice(0, p(params, 'servers', 3))
const algorithmOf = (params: Params) => p(params, 'algorithm', 'round-robin') as Algorithm

/** A customer (or the learner's terminal) sends a request to the load balancer. */
function send(s: S, ctx: Ctx, cmd?: Req['cmd'], delay = 0) {
  const n = ++s.n
  const slow = !cmd && p(ctx.params, 'uneven', false) && n % SLOW_EVERY === 0
  const req: Req = {
    n,
    path: cmd === 'loop' ? '/whoami' : cmd ? '/products' : slow ? '/reports/export' : PATHS[s.n % PATHS.length],
    work: slow ? SLOW : FAST,
    tries: 0,
    sent: ctx.time + delay,
    arrived: 0,
    cmd,
  }
  ctx.emit({
    hops: ['client', 'lb'],
    color: COLORS.request,
    delay,
    tag: cmd ? `GET ${req.path}` : undefined,
    meta: { kind: 'in', req },
  })
}

/** The balancing decision: the learner's code if deployed, otherwise NGINX's own algorithms. */
function choose(s: S, ctx: Ctx): string | null {
  const view: ServerView[] = pool(ctx.params).map((id) => ({
    id,
    healthy: s.servers[id].downUntil <= ctx.time,
    activeConnections: s.servers[id].inFlight,
  }))
  const algorithm = algorithmOf(ctx.params)
  if (ctx.policy) return ctx.policy.pick(algorithm, view)

  const healthy = view.filter((v) => v.healthy)
  if (!healthy.length) return null
  if (algorithm === 'least-connections') {
    const fewest = Math.min(...healthy.map((v) => v.activeConnections))
    const ties = healthy.filter((v) => v.activeConnections === fewest)
    return ties[s.turn++ % ties.length].id
  }
  return healthy[s.turn++ % healthy.length].id
}

/** NGINX proxies the request to a backend. */
function forward(s: S, ctx: Ctx, req: Req) {
  const id = choose(s, ctx)
  if (!id) {
    ctx.log('lb', `[error] no live upstreams while connecting to upstream, request: "GET ${req.path} HTTP/1.1"`, 'err')
    return reply(ctx, req, 502, undefined)
  }
  req.tries++
  s.servers[id].inFlight++
  ctx.emit({
    hops: ['lb', id],
    color: req.tries > 1 ? COLORS.miss : COLORS.request,
    // A dead server refuses the connection.
    dropAt: ctx.failed.has(id) ? 1 : undefined,
    tag: req.cmd ? `→ ${id}` : undefined,
    dropTag: req.cmd ? 'connection refused' : undefined,
    meta: { kind: 'try', req, server: id },
  })
}

/** The connection failed: mark the server down (passive health check) and try the next one. */
function refused(s: S, ctx: Ctx, req: Req, id: string) {
  const server = s.servers[id]
  server.inFlight = Math.max(0, server.inFlight - 1)
  server.downUntil = ctx.time + FAIL_TIMEOUT
  s.retries.mark(ctx.time)
  ctx.log(
    'lb',
    `[error] connect() failed (111: Connection refused) while connecting to upstream, upstream: "http://${IP[id]}:3000${req.path}"`,
    'err',
  )
  ctx.log('lb', `[warn] upstream server temporarily disabled: ${IP[id]}:3000, fail_timeout=${FAIL_TIMEOUT}s`, 'warn')
  if (req.tries < MAX_TRIES) return forward(s, ctx, req)
  reply(ctx, req, 502, undefined)
}

/** Send the answer back to the customer: from the server if it produced one, otherwise from NGINX. */
function reply(ctx: Ctx, req: Req, status: 200 | 502 | 503, from: string | undefined) {
  const ok = status === 200
  const upstream = from ? `${IP[from]}:3000` : '-'
  // Time inside the app server (what nginx calls $upstream_response_time); "-" if no server answered.
  const urt = from && req.arrived ? (ctx.time - req.arrived).toFixed(3) : '-'
  ctx.log(
    'lb',
    `203.0.113.${(req.n % 200) + 1} - - [${clock(ctx.time)}] "GET ${req.path} HTTP/1.1" ${status} upstream=${upstream} urt=${urt}`,
    ok ? 'info' : 'err',
  )
  ctx.emit({
    hops: from ? [from, 'lb', 'client'] : ['lb', 'client'],
    color: ok ? COLORS.hit : COLORS.error,
    reply: true,
    tag: req.cmd ? `${status} ${STATUS[status]}` : undefined,
    tagTone: ok ? 'ok' : 'err',
    meta: { kind: 'out', req, status, server: from, urt },
  })
}

const STATUS = { 200: 'OK', 502: 'Bad Gateway', 503: 'Service Unavailable' } as const

function nginxConf(s: S, ctx: Ctx) {
  const algorithm = algorithmOf(ctx.params)
  const lines = pool(ctx.params).map((id) => {
    const down = s.servers[id].downUntil > ctx.time
    return `    server ${IP[id]}:3000 max_fails=1 fail_timeout=${FAIL_TIMEOUT}s;   # ${id}${down ? ' (marked down right now)' : ''}`
  })
  return [
    'upstream shop_backend {',
    ctx.policy
      ? `    # balancing is decided by YOUR code: ${algorithm === 'least-connections' ? 'leastConnections' : 'roundRobin'}()`
      : algorithm === 'least-connections'
        ? '    least_conn;'
        : '    # no directive: round robin is the default',
    ...lines,
    '}',
    '',
    'server {',
    '    listen 80;',
    '    server_name shop.example.com;',
    '',
    '    location / {',
    '        proxy_pass http://shop_backend;',
    `        proxy_next_upstream error timeout;    # retry on another server`,
    `        proxy_next_upstream_tries ${MAX_TRIES};`,
    '    }',
    '}',
  ].join('\n')
}

export const loadBalancer: Scenario<S, LbPolicy> = {
  init: () => ({
    acc: { t: 0 },
    n: 0,
    turn: 0,
    quietUntil: 0,
    servers: Object.fromEntries(
      SERVERS.map((id) => [id, { busy: [], waiting: [], inFlight: 0, served: 0, downUntil: 0, wasFailed: false }]),
    ),
    ok: new RateMeter(),
    errors: new RateMeter(),
    retries: new RateMeter(),
    outcomes: [],
    serverTime: [],
    drill: { server: '', downAt: -1, upAt: -1, servedAtUp: 0 },
  }),

  tick(s, ctx, dt) {
    for (const id of SERVERS) {
      const server = s.servers[id]
      const failed = ctx.failed.has(id)

      // A server that just crashed takes the requests it was working on down with it.
      if (failed && !server.wasFailed) {
        ctx.log(id, 'node: process exited (SIGKILL)', 'err')
        for (const req of [...server.busy.map((job) => job.req), ...server.waiting]) {
          ctx.log('lb', `[error] upstream prematurely closed connection, upstream: "http://${IP[id]}:3000${req.path}"`, 'err')
          reply(ctx, req, 502, undefined)
        }
        server.busy = []
        server.waiting = []
        server.inFlight = 0
        s.drill = { server: id, downAt: ctx.time, upAt: -1, servedAtUp: 0 }
      }
      if (!failed && server.wasFailed) {
        ctx.log(id, 'node: server listening on :3000', 'ok')
        if (s.drill.server === id) s.drill = { ...s.drill, upAt: ctx.time, servedAtUp: server.served }
      }
      server.wasFailed = failed

      // Finished work goes back to the customer.
      if (server.busy.some((job) => job.finish <= ctx.time)) {
        const done = server.busy.filter((job) => job.finish <= ctx.time)
        server.busy = server.busy.filter((job) => job.finish > ctx.time)
        for (const { req } of done) {
          server.inFlight = Math.max(0, server.inFlight - 1)
          server.served++
          const took = ctx.time - req.arrived
          s.serverTime.push(took)
          if (s.serverTime.length > 40) s.serverTime.shift()
          ctx.log(id, `GET ${req.path} 200 ${Math.round(took * 1000)} ms`, took > 2 * req.work ? 'warn' : 'info')
          reply(ctx, req, 200, id)
          // A worker is free: the next request in line starts.
          const next = server.waiting.shift()
          if (next) server.busy.push({ finish: ctx.time + next.work, req: next })
        }
      }
    }

    if (ctx.time >= s.quietUntil) every(s.acc, p(ctx.params, 'rps', 6) * ctx.traffic, dt, () => send(s, ctx))
  },

  onArrive(s, trip, ctx, dropped) {
    const req = trip.meta?.req as Req | undefined
    if (!req) return
    const id = trip.meta!.server as string
    switch (trip.meta!.kind) {
      case 'in':
        return forward(s, ctx, req)

      case 'try': {
        const server = s.servers[id]
        if (dropped || ctx.failed.has(id)) return refused(s, ctx, req, id)
        req.arrived = ctx.time
        if (server.busy.length < WORKERS) {
          server.busy.push({ finish: ctx.time + req.work, req })
        } else if (server.waiting.length < QUEUE) {
          server.waiting.push(req)
        } else {
          server.inFlight = Math.max(0, server.inFlight - 1)
          ctx.log(id, `GET ${req.path} 503 - ${WORKERS} workers busy, ${QUEUE} already waiting`, 'err')
          reply(ctx, req, 503, id)
        }
        return
      }

      case 'out': {
        const status = trip.meta!.status as 200 | 502 | 503
        const ok = status === 200
        ;(ok ? s.ok : s.errors).mark(ctx.time)
        s.outcomes.push(ok)
        if (s.outcomes.length > 80) s.outcomes.shift()
        if (req.cmd === 'loop') ctx.print(ok ? id : `${status} ${STATUS[status]}`, ok ? 'info' : 'err')
        if (req.cmd === 'curl') {
          ctx.print(`HTTP/1.1 ${status} ${STATUS[status]}`, ok ? 'ok' : 'err')
          const ms = Math.round(Number(trip.meta!.urt) * 1000)
          ctx.print(
            `Server: nginx/1.27.0\nContent-Type: text/html${ok ? `\nX-Served-By: ${id}\nX-Response-Time: ${ms}ms` : ''}`,
          )
          if (req.tries > 1) ctx.print(`# nginx tried ${req.tries} servers before one answered`, 'warn')
        }
      }
    }
  },

  onCommand(s, id, ctx) {
    if (id === 'curl') send(s, ctx, 'curl')
    if (id === 'loop') {
      // Hold customer traffic back for a moment, so the six answers show the rotation and nothing else.
      s.quietUntil = ctx.time + 6 * 0.35 + 0.2
      ctx.print('# customer traffic is held back for 2 seconds so you can see the pattern', 'info')
      for (let i = 0; i < 6; i++) send(s, ctx, 'loop', i * 0.35)
    }
    if (id === 'conf') ctx.print(nginxConf(s, ctx))
  },

  stats(s, ctx) {
    const total = s.outcomes.length
    const rate = total ? s.outcomes.filter(Boolean).length / total : 1
    const errors = s.errors.rate(ctx.time, 4)
    const names = new Map(ctx.scene.nodes.map((n) => [n.id, n.label ?? n.id]))
    return [
      {
        node: 'lb',
        label: 'Success rate',
        value: total ? pct(rate) : '–',
        num: total ? Math.round(rate * 100) : undefined,
        tone: rate >= 0.995 ? 'good' : 'bad',
      },
      { node: 'lb', label: 'Errors / s', value: num(errors), num: errors, tone: errors > 0 ? 'bad' : 'good' },
      (() => {
        const avg = s.serverTime.length ? s.serverTime.reduce((a, b) => a + b, 0) / s.serverTime.length : 0
        return {
          node: 'lb',
          label: 'Avg time in server',
          value: s.serverTime.length ? `${Math.round(avg * 1000)} ms` : '–',
          num: s.serverTime.length ? Math.round(avg * 1000) : undefined,
          tone: (avg > 2 ? 'bad' : 'neutral') as 'bad' | 'neutral',
        }
      })(),
      ...pool(ctx.params).map((id) => {
        const server = s.servers[id]
        const down = ctx.failed.has(id)
        const busy = server.busy.length
        const waiting = server.waiting.length
        return {
          node: id,
          label: names.get(id)!,
          value: down ? 'DOWN' : `${busy}/${WORKERS} busy · ${waiting} waiting`,
          num: down ? 0 : busy + waiting,
          tone: (down || waiting >= QUEUE ? 'bad' : 'neutral') as 'bad' | 'neutral',
        }
      }),
    ]
  },

  config: (s, ctx) => [{ node: 'lb', path: '/etc/nginx/conf.d/shop.conf', text: nginxConf(s, ctx) }],

  checks: {
    // Scale out until capacity beats 16 req/s.
    // (The first seconds are skipped: the overload needs a moment to show up, and a calm start must not count.)
    'black-friday': (s, ctx) =>
      ctx.time > 10 && p(ctx.params, 'rps', 0) >= 16 && s.ok.count(ctx.time, 4) > 0 && s.errors.count(ctx.time, 4) === 0,

    // Crash a server, see NGINX route around it, bring it back, see it take traffic again.
    'server-crash': (s, ctx) => {
      const calm = s.errors.count(ctx.time, 4) === 0
      if (s.drill.downAt < 0) return 0
      if (s.drill.upAt < 0) return calm && ctx.time - s.drill.downAt > 4 ? 0.5 : 0.25
      return calm && s.servers[s.drill.server].served - s.drill.servedAtUp >= 5 ? 1 : 0.75
    },

    // Same servers, same traffic: only a smarter algorithm stops the 503s.
    'slow-requests': (s, ctx) =>
      ctx.time > 20 &&
      p(ctx.params, 'uneven', false) &&
      p(ctx.params, 'rps', 0) >= 6 &&
      p(ctx.params, 'servers', 9) <= 3 &&
      s.ok.count(ctx.time, 6) > 0 &&
      s.errors.count(ctx.time, 6) === 0,
  },
}
