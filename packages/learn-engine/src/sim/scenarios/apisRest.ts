import type { Scenario } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * APIs and REST: four clients call one API server, which keeps its data in a database.
 *
 * Every call is answered with a status code, and its first digit says who has to act. A call with a
 * mistake in it (broken JSON, no token, an id that does not exist, a value that makes no sense) is refused
 * by the API with a 4xx before it reaches the database. A good call goes on to the database and comes back
 * 2xx. While the database is down the same good call comes back 5xx: nothing the caller can fix.
 *
 * A list call returns one page of orders. A bigger page is more rows to read and more JSON to send, so
 * its answer is slower. The old phone app still calls /v1 while everyone else calls /v2: switch /v1 off
 * and every call the old app makes is answered 404, although nobody touched the app.
 */
const CLIENTS = ['phone', 'oldphone', 'web', 'partner']
/** API calls per second, from all the clients together. */
const RATE = 5
/** Packets move a little faster than usual, so an answer is back within a few seconds. */
const FAST = 1.4
/** Seconds the three rates are averaged over. */
const WINDOW = 4

type Kind = 'read' | 'list' | 'write'
/** What the API answers to a call with a mistake in it, by kind of call. */
const MISTAKES: Record<Kind, number[]> = { read: [401, 404], list: [400, 401], write: [400, 401, 422] }

/** One API call, carried on its packets: who sent it, what it is, and where the packet is heading. */
type Call = { from: string; kind: Kind; mistake: boolean; to: 'api' | 'db' | 'client'; code?: number }

interface S {
  acc: { t: number }
  /** Clients still to call in this round: each round, every client calls once, in a random order. */
  round: string[]
  /** Percent carried from call to call, so that 10% of calls with a mistake is exactly one call in ten. */
  mistakes: number
  worked: RateMeter
  refused: RateMeter
  failed: RateMeter
}

/** One page of `limit` orders: how heavy the answer is, and how long the API takes to build it. */
const pageOf = (limit: number) => ({ kb: Math.round(limit * 0.3), ms: Math.round(12 + limit * 0.15) })

export const apisRest: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, round: [], mistakes: 0, worked: new RateMeter(), refused: new RateMeter(), failed: new RateMeter() }),

  tick(s, ctx, dt) {
    every(s.acc, RATE * ctx.traffic, dt, () => {
      if (!s.round.length) s.round = [...CLIENTS]
      const from = s.round.splice(Math.floor(ctx.rand() * s.round.length), 1)[0]
      const roll = ctx.rand()
      const kind: Kind = roll < 0.45 ? 'read' : roll < 0.7 ? 'list' : 'write'
      s.mistakes += p(ctx.params, 'bad', 10)
      const mistake = s.mistakes >= 100
      if (mistake) s.mistakes -= 100
      const call: Call = { from, kind, mistake, to: 'api' }
      ctx.emit({ hops: [from, 'api'], color: kind === 'write' ? COLORS.write : COLORS.request, speed: FAST, meta: call })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const call = trip.meta as Call
    if (call.to === 'client') {
      // The answer is back at the caller: count it by the first digit of its status code.
      const code = call.code ?? 500
      return (code < 300 ? s.worked : code < 500 ? s.refused : s.failed).mark(ctx.time)
    }

    const limit = p(ctx.params, 'page', 20)
    const version = call.from === 'oldphone' ? 'v1' : 'v2'
    /** The API answers the caller, and writes one line in its access log. */
    const answer = (code: number, ms: number, bytes: number, hops = ['api', call.from], speed = FAST) => {
      const order = code === 404 && call.kind === 'read' ? 9999 : 5001
      const line = call.kind === 'write' ? `POST /${version}/orders` : call.kind === 'list' ? `GET /${version}/orders?limit=${limit}` : `GET /${version}/orders/${order}`
      const took = (ms * (0.9 + ctx.rand() * 0.2)).toFixed(3)
      ctx.log('api', `${line} ${code} ${bytes} - ${took} ms`, code < 300 ? 'info' : code < 500 ? 'warn' : 'err')
      const color = code < 300 ? COLORS.hit : code < 500 ? COLORS.miss : COLORS.error
      ctx.emit({ hops, speed, color, reply: true, meta: { ...call, to: 'client', code } })
    }

    if (call.to === 'api') {
      // The API checks the call before it does any work. A path that no longer exists, or a mistake
      // in the request, is answered at once: the database is never asked.
      if (version === 'v1' && !p(ctx.params, 'v1', true)) return answer(404, 1, 58)
      if (call.mistake) {
        const codes = MISTAKES[call.kind]
        return answer(codes[Math.floor(ctx.rand() * codes.length)], 2, 96)
      }
      const dbDown = ctx.failed.has('db')
      return ctx.emit({ hops: ['api', 'db'], color: trip.color, speed: FAST, dropAt: dbDown ? 1 : undefined, meta: { ...call, to: 'db' } })
    }

    // At the database. If it is down the API cannot do what was asked, and says so with a 5xx.
    if (dropped || ctx.failed.has('db')) return answer(500, 3, 67)
    const back = ['db', 'api', call.from]
    const page = pageOf(limit)
    // A bigger page takes longer to read and to send, so its answer travels more slowly.
    if (call.kind === 'list') answer(200, page.ms, page.kb * 1000, back, FAST / (1 + limit / 500))
    else if (call.kind === 'write') answer(201, 30, 112, back)
    else answer(200, 10, 112, back)
  },

  stats(s, ctx) {
    const worked = s.worked.rate(ctx.time, WINDOW)
    const refused = s.refused.rate(ctx.time, WINDOW)
    const failed = s.failed.rate(ctx.time, WINDOW)
    const limit = p(ctx.params, 'page', 20)
    const page = pageOf(limit)
    const v1 = p(ctx.params, 'v1', true)
    const dbDown = ctx.failed.has('db')
    return [
      { node: 'api', label: 'Worked (2xx) / s', value: num(worked), num: worked, tone: worked > 0 && !failed ? 'good' : 'neutral' },
      { node: 'api', label: 'Refused (4xx) / s', value: num(refused), num: refused, tone: 'neutral' },
      { node: 'api', label: 'Server failed (5xx) / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
      { node: 'api', label: 'One page of orders', value: `${limit} orders · ${page.kb} kB · ${page.ms} ms`, num: page.ms, tone: page.ms > 150 ? 'bad' : 'neutral' },
      { node: 'oldphone', label: 'Old phone app', value: !v1 ? 'broken: 404 on every call' : dbDown ? 'gets 5xx, like everyone' : 'works', tone: v1 && !dbDown ? 'good' : 'bad' },
    ]
  },
}
