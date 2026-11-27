import type { Scenario } from '../types'
import { COLORS, RateMeter, every, num, p, pct, travelTime } from '../types'

/** DNS: the browser resolves a name before it can talk to the web server. */
interface S {
  acc: { t: number }
  cachedUntil: number
  total: number
  lookups: number
  failedLookups: number
  failedPages: number
  served: RateMeter
}

const pageRequest = (webDown: boolean) => ({
  hops: ['client', 'web'],
  color: COLORS.request,
  back: !webDown,
  backColor: COLORS.hit,
  dropAt: webDown ? 1 : undefined,
  meta: { kind: 'web' },
})

export const dns: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, cachedUntil: -1, total: 0, lookups: 0, failedLookups: 0, failedPages: 0, served: new RateMeter() }),

  tick(s, ctx, dt) {
    const browserCache = p(ctx.params, 'browserCache', true)
    every(s.acc, p(ctx.params, 'rps', 2), dt, () => {
      s.total++
      if (browserCache && ctx.time < s.cachedUntil) {
        ctx.emit(pageRequest(ctx.failed.has('web')))
      } else {
        s.lookups++
        const dnsDown = ctx.failed.has('dns')
        ctx.emit({
          hops: ['client', 'dns'],
          color: COLORS.dns,
          back: true,
          dropAt: dnsDown ? 1 : undefined,
          meta: { kind: 'dns' },
        })
      }
    })
  },

  onArrive(s, trip, ctx, dropped) {
    if (trip.meta?.kind === 'dns') {
      if (dropped) {
        s.failedLookups++
        return
      }
      if (p(ctx.params, 'browserCache', true)) s.cachedUntil = ctx.time + p(ctx.params, 'ttl', 5)
      // Once the answer is back at the browser, it can finally call the web server.
      ctx.emit({ ...pageRequest(ctx.failed.has('web')), delay: travelTime(ctx.scene, ['dns', 'client']) })
    } else if (trip.meta?.kind === 'web') {
      if (dropped) s.failedPages++
      else s.served.mark(ctx.time)
    }
  },

  stats: (s, ctx) => [
    { node: 'web', label: 'Page loads / s', value: num(s.served.rate(ctx.time)) },
    { node: 'client', label: 'Sent / s', value: num(ctx.flow('client')) },
    { node: 'client', label: 'Needed a DNS lookup', value: s.total ? pct(s.lookups / s.total) : '–' },
    { node: 'dns', label: 'Lookups / s', value: num(ctx.flow('dns')) },
    {
      node: 'dns',
      label: 'Failed lookups',
      value: String(s.failedLookups),
      tone: s.failedLookups ? 'bad' : 'neutral',
    },
    ...(s.failedPages ? [{ node: 'web', label: 'Failed page loads', value: String(s.failedPages), tone: 'bad' as const }] : []),
  ],
}
