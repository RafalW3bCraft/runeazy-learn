import type { Scenario } from '../types'
import { COLORS, every, p, pct } from '../types'

/** API gateway: one front door that checks auth and routes each path to its own microservice. */
const ROUTES = [
  { path: '/users', service: 'users', color: COLORS.sync },
  { path: '/orders', service: 'orders', color: COLORS.request },
  { path: '/payments', service: 'payments', color: COLORS.hit },
]

interface S {
  acc: { t: number }
  results: Record<string, boolean[]>
  blocked: number
  leaked: number
}

export const apiGateway: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, results: { users: [], orders: [], payments: [] }, blocked: 0, leaked: 0 }),

  tick(s, ctx, dt) {
    const authOn = p(ctx.params, 'authOn', true) && !ctx.failed.has('gateway')
    const badShare = p(ctx.params, 'badPct', 20) / 100

    every(s.acc, p(ctx.params, 'rps', 4), dt, () => {
      const route = ROUTES[Math.floor(ctx.rand() * ROUTES.length)]
      const hops = ['client', 'gateway', route.service]
      const record = (ok: boolean) => {
        const r = s.results[route.service]
        r.push(ok)
        if (r.length > 30) r.shift()
      }
      if (ctx.failed.has('gateway')) {
        record(false)
        ctx.emit({ hops, color: route.color, dropAt: 1 })
        return
      }
      const unauthenticated = ctx.rand() < badShare
      if (unauthenticated && authOn) {
        s.blocked++
        ctx.emit({ hops, color: COLORS.error, dropAt: 1 }) // 401 at the front door
        return
      }
      if (unauthenticated) s.leaked++
      if (ctx.failed.has(route.service)) {
        record(false)
        ctx.emit({ hops, color: route.color, dropAt: 2 })
        return
      }
      record(true)
      ctx.emit({ hops, color: unauthenticated ? COLORS.error : route.color, back: true, backColor: route.color })
    })
  },

  stats: (s, ctx) => [
    ...ROUTES.map((r) => {
      const res = s.results[r.service]
      const ok = res.filter(Boolean).length / (res.length || 1)
      return {
        node: r.service,
        label: `${r.path} success`,
        value: res.length ? pct(ok) : '–',
        tone: (ctx.failed.has(r.service) || ok < 0.9 ? 'bad' : 'good') as 'bad' | 'good',
      }
    }),
    { node: 'gateway', label: 'Blocked at gateway (401)', value: String(s.blocked) },
    { node: 'gateway', label: 'Got in without login', value: String(s.leaked), tone: s.leaked ? 'bad' : 'good' },
  ],
}
