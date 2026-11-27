import type { Scenario } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Client & Server: three clients send requests to one web server.
 *
 * The server works on a few requests at the same time ("Requests handled at once"). Requests that arrive
 * while it is busy wait in a short line, and when the line is full too they are turned away with a 503.
 * A server that is switched off answers nothing at all: the connection itself is refused.
 */
const CLIENTS = ['client', 'client2', 'client3']
const IP: Record<string, string> = { client: '198.51.100.24', client2: '198.51.100.77', client3: '198.51.100.140' }
const PATHS = ['/', '/products', '/products/42', '/cart', '/style.css', '/logo.png']
/** Requests that can wait in line before the server starts turning clients away. */
const LINE = 6

interface Req {
  from: string
  path: string
  /** When it reached the server. */
  arrived: number
}

interface S {
  acc: { t: number }
  n: number
  /** Requests being worked on right now, with the time each one finishes. */
  busy: { finish: number; req: Req }[]
  waiting: Req[]
  answered: RateMeter
  turnedAway: RateMeter
  refused: RateMeter
  /** Seconds recent requests spent at the server (waiting + working). */
  times: number[]
  wasDown: boolean
}

export const clientServer: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    n: 0,
    busy: [],
    waiting: [],
    answered: new RateMeter(),
    turnedAway: new RateMeter(),
    refused: new RateMeter(),
    times: [],
    wasDown: false,
  }),

  tick(s, ctx, dt) {
    const down = ctx.failed.has('web')
    if (down && !s.wasDown) {
      // Switched off: whatever it was working on is lost with it.
      s.busy = []
      s.waiting = []
    }
    if (!down && s.wasDown) ctx.log('web', 'nginx: start worker processes, listening on 0.0.0.0:443', 'ok')
    s.wasDown = down

    const work = p(ctx.params, 'work', 400) / 1000
    const done = s.busy.filter((job) => job.finish <= ctx.time)
    if (done.length) {
      s.busy = s.busy.filter((job) => job.finish > ctx.time)
      for (const { req } of done) {
        const took = ctx.time - req.arrived
        s.times.push(took)
        if (s.times.length > 40) s.times.shift()
        ctx.log('web', `${IP[req.from]} - - [${clock(ctx.time)}] "GET ${req.path} HTTP/1.1" 200 rt=${took.toFixed(3)}`, took > 2 * work + 0.2 ? 'warn' : 'info')
        ctx.emit({ hops: ['web', req.from], color: COLORS.hit, reply: true, meta: { kind: 'ok' } })
      }
    }
    // A free worker takes the next request from the line.
    const workers = p(ctx.params, 'workers', 4)
    while (s.busy.length < workers && s.waiting.length) s.busy.push({ finish: ctx.time + work, req: s.waiting.shift()! })

    every(s.acc, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => {
      const from = CLIENTS[Math.floor(ctx.rand() * CLIENTS.length)]
      const req: Req = { from, path: PATHS[s.n++ % PATHS.length], arrived: 0 }
      ctx.emit({ hops: [from, 'web'], color: COLORS.request, dropAt: down ? 1 : undefined, meta: { kind: 'in', req } })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    if (kind === 'ok') return s.answered.mark(ctx.time)
    if (kind === 'full') return s.turnedAway.mark(ctx.time)
    if (kind !== 'in') return
    // Nothing is listening: the connection is refused, and the server logs nothing because it never saw it.
    if (dropped || ctx.failed.has('web')) return s.refused.mark(ctx.time)

    const req = trip.meta!.req as Req
    req.arrived = ctx.time
    if (s.busy.length < p(ctx.params, 'workers', 4)) {
      s.busy.push({ finish: ctx.time + p(ctx.params, 'work', 400) / 1000, req })
    } else if (s.waiting.length < LINE) {
      s.waiting.push(req)
    } else {
      ctx.log('web', `${IP[req.from]} - - [${clock(ctx.time)}] "GET ${req.path} HTTP/1.1" 503 rt=0.000`, 'err')
      ctx.emit({ hops: ['web', req.from], color: COLORS.error, reply: true, meta: { kind: 'full' } })
    }
  },

  loads: (s) => ({ web: Math.min(1, s.waiting.length / LINE) }),

  stats(s, ctx) {
    const down = ctx.failed.has('web')
    const workers = p(ctx.params, 'workers', 4)
    const answered = s.answered.rate(ctx.time)
    const away = s.turnedAway.rate(ctx.time) + s.refused.rate(ctx.time)
    const average = s.times.length ? s.times.reduce((a, b) => a + b, 0) / s.times.length : 0
    return [
      { node: 'web', label: 'Answered / s', value: num(answered), num: answered, tone: answered > 0 && !away ? 'good' : 'neutral' },
      { node: 'web', label: 'Turned away / s', value: num(away), num: away, tone: away ? 'bad' : 'neutral' },
      { node: 'web', label: 'Answer time', value: s.times.length ? `${Math.round(average * 1000)} ms` : '–', num: Math.round(average * 1000), tone: average > 2 ? 'bad' : 'neutral' },
      { node: 'web', label: 'Busy now', value: down ? 'server is off' : `${s.busy.length} of ${workers}`, tone: down ? 'bad' : 'neutral' },
      { node: 'web', label: 'Waiting in line', value: `${s.waiting.length} of ${LINE}`, tone: s.waiting.length >= LINE ? 'bad' : 'neutral' },
    ]
  },
}
