import type { Scenario } from '../types'
import { COLORS, RateMeter, every, num, p, pct } from '../types'

/** Rate limiting with a token bucket per client: a scraper is throttled, a normal user isn't. */
const API_CAPACITY = 8 // requests/s the API can handle before it falls over
const USER_RPS = 1.5

interface Client {
  id: string
  acc: { t: number }
  tokens: number
  results: boolean[]
}

interface S {
  clients: Record<string, Client>
  apiLoad: RateMeter
  blocked: RateMeter
}

const mk = (id: string): Client => ({ id, acc: { t: 0 }, tokens: 0, results: [] })

export const rateLimiting: Scenario<S> = {
  init: () => ({ clients: { user: mk('user'), bot: mk('bot') }, apiLoad: new RateMeter(), blocked: new RateMeter() }),

  tick(s, ctx, dt) {
    const limiterOn = p(ctx.params, 'limiterOn', true) && !ctx.failed.has('limiter')
    const limit = p(ctx.params, 'limit', 3)
    const burst = p(ctx.params, 'burst', 5)
    const overloaded = s.apiLoad.rate(ctx.time, 1) > API_CAPACITY

    for (const c of Object.values(s.clients)) {
      c.tokens = Math.min(burst, c.tokens + limit * dt) // refill the bucket
      const rps = c.id === 'bot' ? p(ctx.params, 'botRps', 10) : USER_RPS
      every(c.acc, rps, dt, () => {
        const hops = [c.id, 'limiter', 'api']
        let ok = true
        if (limiterOn) {
          if (c.tokens >= 1) c.tokens -= 1
          else {
            ok = false
            s.blocked.mark(ctx.time)
            ctx.emit({ hops, color: COLORS.request, dropAt: 1 }) // 429 Too Many Requests
          }
        }
        if (ok) {
          s.apiLoad.mark(ctx.time)
          if (overloaded) {
            ok = false
            ctx.emit({ hops, color: COLORS.request, dropAt: 2 }) // API is drowning: everyone fails
          } else {
            ctx.emit({ hops, color: COLORS.request, back: true, backColor: COLORS.hit })
          }
        }
        c.results.push(ok)
        if (c.results.length > 30) c.results.shift()
      })
    }
  },

  stats: (s, ctx) => {
    const user = s.clients.user.results
    const ok = user.filter(Boolean).length
    const load = s.apiLoad.rate(ctx.time, 1)
    return [
      { node: 'user', label: 'Sent / s', value: num(ctx.flow('user')), num: ctx.flow('user') },
      { node: 'user', label: 'Normal user success', value: user.length ? pct(ok / user.length) : '–', tone: user.length && ok / user.length > 0.9 ? 'good' : 'bad' },
      { node: 'limiter', label: 'Blocked (429) / s', value: num(s.blocked.rate(ctx.time)) },
      { node: 'api', label: 'API load', value: `${num(load)} / ${API_CAPACITY} per s`, tone: load > API_CAPACITY ? 'bad' : 'good' },
      { node: 'limiter', label: 'Bot tokens left', value: num(s.clients.bot.tokens) },
    ]
  },
}
