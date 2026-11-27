import type { Scenario, SimContext } from '../types'
import { COLORS, every, p } from '../types'

/** Deliberately small models: equal-sized streams and a single lost packet per batch;
 * BGP uses two candidate paths, configurable convergence, and origin validation only. */
export function transportNumbers(protocol: string, streams: number, rtt: number, loss: boolean) {
  const affected = loss ? (protocol === 'h3' ? 1 : streams) : 0
  return { affected, average: rtt + (loss ? rtt * affected / streams : 0) }
}
interface Transport { acc: { t: number }; total: number }
export const httpMultiplexing: Scenario<Transport> = {
  init: () => ({ acc: { t: 0 }, total: 0 }),
  tick(s, ctx, dt) {
    every(s.acc, 0.5 * ctx.traffic, dt, () => {
      const n = p(ctx.params, 'streams', 4)
      const h3 = p(ctx.params, 'protocol', 'h2') === 'h3' && !p(ctx.params, 'udpBlocked', false)
      const loss = p(ctx.params, 'loss', false)
      for (let i = 0; i < n; i++) {
        const blocked = loss && (!h3 || i === 0)
        ctx.emit({ hops: ['client', 'network', 'server'], color: COLORS.request, back: true,
          backColor: blocked ? COLORS.miss : COLORS.hit, delay: blocked ? p(ctx.params, 'rtt', 80) / 1000 : 0,
          tag: `stream ${i + 1}`, backTag: blocked ? 'after recovery' : '200 OK',
          ...(ctx.failed.has('server') || ctx.failed.has('network') ? { dropAt: ctx.failed.has('network') ? 1 : 2 } : {}) })
      }
      s.total += n
    })
  },
  stats(_s, ctx) {
    const protocol = p(ctx.params, 'protocol', 'h2') === 'h3' && !p(ctx.params, 'udpBlocked', false) ? 'h3' : 'h2'
    const n = transportNumbers(protocol, p(ctx.params, 'streams', 4), p(ctx.params, 'rtt', 80), p(ctx.params, 'loss', false))
    return [
      { node: 'client', label: 'Average stream time', value: `${Math.round(n.average)} ms`, num: n.average },
      { node: 'network', label: 'Streams stalled', value: `${n.affected}`, num: n.affected },
      { node: 'server', label: 'Active protocol', value: protocol === 'h3' ? 'HTTP/3 (QUIC)' : 'HTTP/2 (TCP)' },
    ]
  },
}
interface Routes { acc: { t: number }; key: string; changed: number; dropped: number }
export function selectedRoute(primary: boolean, backup: boolean, announced: boolean, invalid: boolean, validate: boolean) {
  if (!announced) return 'none'
  if (invalid && !validate) return 'rogue'
  return primary ? 'primary' : backup ? 'backup' : 'none'
}
function choice(ctx: SimContext) {
  return selectedRoute(!ctx.failed.has('primary'), !ctx.failed.has('backup'), p(ctx.params, 'announced', true), p(ctx.params, 'invalidOrigin', false), p(ctx.params, 'validate', true))
}
export const internetRouting: Scenario<Routes> = {
  init: () => ({ acc: { t: 0 }, key: '', changed: -100, dropped: 0 }),
  tick(s, ctx, dt) {
    const next = choice(ctx)
    if (s.key !== next) { s.changed = s.key ? ctx.time : -100; s.key = next }
    every(s.acc, 2 * ctx.traffic, dt, () => {
      const converging = ctx.time - s.changed < p(ctx.params, 'convergence', 5)
      const noRoute = next === 'none' || converging || ctx.failed.has('origin') || ctx.failed.has('isp')
      const path = next === 'rogue' ? ['client', 'isp', 'rogue'] : ['client', 'isp', next === 'backup' ? 'backup' : 'primary', 'origin']
      ctx.emit({ hops: path, color: COLORS.request, back: !noRoute && next !== 'rogue', backColor: COLORS.hit,
        ...(noRoute || next === 'rogue' ? { dropAt: noRoute ? 1 : 2 } : {}), tag: 'to 203.0.113.10', dropTag: next === 'rogue' ? 'wrong origin' : 'no route' })
      if (noRoute || next === 'rogue') s.dropped++
    })
  },
  stats: (s, ctx) => [
    { node: 'isp', label: 'Selected path', value: ctx.time - s.changed < p(ctx.params, 'convergence', 5) ? 'converging' : choice(ctx) },
    { node: 'isp', label: 'Route available', value: choice(ctx) !== 'none' && choice(ctx) !== 'rogue' && ctx.time - s.changed >= p(ctx.params, 'convergence', 5) ? '1' : '0', num: choice(ctx) !== 'none' && choice(ctx) !== 'rogue' && ctx.time - s.changed >= p(ctx.params, 'convergence', 5) ? 1 : 0 },
    { node: 'client', label: 'Packets lost', value: `${s.dropped}`, num: s.dropped },
    { node: 'origin', label: 'Prefix advertised', value: p(ctx.params, 'announced', true) ? '203.0.113.0/24' : 'withdrawn' },
  ],
}
