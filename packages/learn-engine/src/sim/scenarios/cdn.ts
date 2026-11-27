import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p, pct, travelTime } from '../types'

/** CDN: users are served from a nearby edge; edges fetch from the far-away origin only on a miss. */
const USERS = ['u1', 'u2', 'u3']
const EDGES = ['e1', 'e2', 'e3']
const ASSETS = 6
/**
 * The stage draws the three regions side by side, but on a real map another region's edge is on another
 * continent: Frankfurt to Singapore is about 10,000 km, against a few hundred from European users to their own
 * edge. So the leg between users and an edge outside their region takes FAR times as long as its line on the
 * stage suggests, and the packet moves that much slower.
 */
const FAR = 3

/** How long a trip takes there and back, in ms, and the packet speed that makes it last that long on the stage. */
function timing(ctx: SimContext, hops: string[], home: boolean) {
  const plain = travelTime(ctx.scene, hops)
  const t = home ? plain : plain + (FAR - 1) * travelTime(ctx.scene, hops.slice(0, 2))
  return { ms: t * 2 * 40, speed: plain / t }
}

interface S {
  acc: { t: number }
  expiry: Map<string, number> // `${edge}:${asset}` -> time
  /** Recent requests: who asked, which edge answered, whether from its own copy, and how long it took. */
  recent: { edge: boolean; ms: number; user: string; at: string }[]
  origin: RateMeter
  failed: number
}

export const cdn: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, expiry: new Map(), recent: [], origin: new RateMeter(), failed: 0 }),

  tick(s, ctx, dt) {
    const cdnOn = p(ctx.params, 'cdnOn', true)
    const ttl = p(ctx.params, 'ttl', 10)
    const originDown = ctx.failed.has('origin')

    every(s.acc, p(ctx.params, 'rps', 3), dt, () => {
      const i = Math.floor(ctx.rand() * USERS.length)
      const user = USERS[i]
      // The CDN routes each user to the nearest edge that is up: their own region's, or else the closest other one.
      const edge = EDGES.filter((e) => !ctx.failed.has(e)).sort((a, b) => travelTime(ctx.scene, [user, a]) - travelTime(ctx.scene, [user, b]))[0]
      if (!edge) {
        s.failed++
        ctx.emit({ hops: [user, EDGES[i]], color: COLORS.request, dropAt: 1 })
        return
      }
      const home = edge === EDGES[i]
      const asset = Math.floor(ctx.rand() * ASSETS)
      const key = `${edge}:${asset}`

      if (cdnOn && (s.expiry.get(key) ?? -1) > ctx.time) {
        const hops = [user, edge]
        const { ms, speed } = timing(ctx, hops, home)
        s.recent.push({ edge: true, ms, user, at: edge })
        ctx.emit({ hops, color: COLORS.request, back: true, backColor: COLORS.hit, speed })
      } else {
        const hops = [user, edge, 'origin']
        const { ms, speed } = timing(ctx, hops, home)
        if (originDown) {
          s.failed++
          ctx.emit({ hops, color: COLORS.request, dropAt: 2, speed })
          return
        }
        s.origin.mark(ctx.time)
        if (cdnOn) s.expiry.set(key, ctx.time + ttl)
        s.recent.push({ edge: false, ms, user, at: edge })
        ctx.emit({ hops, color: COLORS.request, back: true, backColor: COLORS.miss, speed })
      }
      if (s.recent.length > 90) s.recent.shift()
    })
  },

  stats: (s, ctx) => [
    // Each group of users shows how long its pages take, each edge how much it serves from its own copy.
    ...USERS.map((user) => {
      const mine = s.recent.filter((r) => r.user === user)
      const avg = mine.length ? mine.reduce((a, r) => a + r.ms, 0) / mine.length : 0
      return {
        node: user,
        label: 'Average load time',
        value: mine.length ? `${Math.round(avg)} ms` : '–',
        tone: (avg > 0 && avg < 250 ? 'good' : avg > 450 ? 'bad' : 'neutral') as 'good' | 'bad' | 'neutral',
      }
    }),
    ...EDGES.map((edge) => {
      const here = s.recent.filter((r) => r.at === edge)
      const share = here.length ? here.filter((r) => r.edge).length / here.length : 0
      return {
        node: edge,
        label: 'Served from this edge',
        value: ctx.failed.has(edge) ? 'down' : here.length ? pct(share) : '–',
        tone: (ctx.failed.has(edge) ? 'bad' : here.length && share > 0.6 ? 'good' : 'neutral') as 'good' | 'bad' | 'neutral',
      }
    }),
    { node: 'origin', label: 'Origin requests / s', value: num(s.origin.rate(ctx.time)) },
    ...(s.failed ? [{ node: 'origin', label: 'Failed requests', value: String(s.failed), tone: 'bad' as const }] : []),
  ],
}
