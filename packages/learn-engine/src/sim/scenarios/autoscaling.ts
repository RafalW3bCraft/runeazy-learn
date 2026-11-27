import type { Params } from '../../types'
import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Capacity planning and autoscaling: customers reach up to four app servers through a load balancer, and an
 * autoscaler decides how many run. Traffic repeats every CYCLE seconds: QUIET requests a second, then a sale at
 * "Traffic during a sale" for SALE seconds. A server answers up to CAP a second and turns the rest away (503).
 * Its load is what it answered over the last 3 s as a share of CAP, so like CPU it never reads above 100%.
 *
 * Every CHECK seconds the autoscaler computes what a Kubernetes HPA computes: ceil(servers × load / target),
 * left alone within 10% of the target, kept between MIN and MAX. A server that started serving less than FRESH s
 * ago has no reading yet: while the load is above target it counts as using nothing, as a pod that is not ready
 * does in the HPA. New servers serve after "Server boot time". Going down takes the highest wish
 * of the last WINDOW s. With "Autoscaling" off all four run: the pool planned for the peak. A failed server
 * has to boot again. Times are shortened: a real HPA checks every 15 s and waits 300 s to scale down.
 */
const APPS = ['app1', 'app2', 'app3', 'app4']
const [CAP, QUIET, CYCLE, SALE] = [10, 5, 50, 25]
const [MIN, MAX, CHECK, WINDOW, TOLERANCE, FRESH] = [2, 4, 3, 15, 0.1, 3]
/** Dollars an hour for one server that is booting or serving (made up for the lesson). */
const PRICE = 0.4
/** The first sale starts 10 s after play. A server can take a burst of BURST requests. Packets move FAST. */
const [OFFSET, BURST, FAST] = [CYCLE - SALE - 10, 3, 1.5]

/** `room`: requests it can take now (it comes back at CAP a second). `took`: when it last took one. */
type Server = { state: 'off' | 'booting' | 'up'; readyAt: number; room: number; took: number; load: number; answered: RateMeter; away: RateMeter }

interface S {
  acc: { t: number }
  turn: number
  servers: Record<string, Server>
  /** When the autoscaler checks next, the load it read last, the size it chose and why, and its recent wishes. */
  nextCheck: number
  seen: number
  wish: number
  why: string
  wishes: { t: number; n: number }[]
  /** Answers and errors, and the requests turned away since the latest sale started. */
  meters: { answered: RateMeter; errors: RateMeter }
  saleErrors: number
  wasSale: boolean
}

const inSale = (t: number) => (t + OFFSET) % CYCLE >= CYCLE - SALE
const targetOf = (params: Params) => p(params, 'target', 60) / 100
const serving = (s: S, ctx: SimContext) => APPS.filter((id) => s.servers[id].state === 'up' && !ctx.failed.has(id))
const running = (s: S) => APPS.filter((id) => s.servers[id].state !== 'off')
const server = (state: Server['state']): Server => ({ state, readyAt: 0, room: BURST, took: 0, load: 0, answered: new RateMeter(), away: new RateMeter() })

/** Start or stop servers until `want` are booting or serving. Booting ones are stopped first. */
function resize(s: S, ctx: SimContext, want: number) {
  const on = running(s)
  for (const id of APPS.filter((id) => s.servers[id].state === 'off' && !ctx.failed.has(id)).slice(0, want - on.length)) {
    Object.assign(s.servers[id], { state: 'booting', readyAt: ctx.time + p(ctx.params, 'boot', 6) })
    ctx.emit({ hops: ['hpa', id], color: COLORS.write, speed: 2 })
  }
  const byState = (st: Server['state']) => on.filter((id) => s.servers[id].state === st).reverse()
  for (const id of [...byState('booting'), ...byState('up')].slice(0, Math.max(0, on.length - want))) {
    s.servers[id].state = 'off'
    ctx.emit({ hops: ['hpa', id], color: COLORS.miss, speed: 2 })
  }
  const now = running(s).length
  const reason = now > on.length ? 'cpu resource utilization (percentage of request) above target' : 'All metrics below target'
  if (now !== on.length) ctx.log('hpa', `${clock(ctx.time)} SuccessfulRescale New size: ${now}; reason: ${reason}`, 'info')
}

/** One run of the control loop: read the load, work out the size, act on it. */
function check(s: S, ctx: SimContext) {
  const up = serving(s, ctx)
  for (const id of up) ctx.emit({ hops: ['hpa', id], color: COLORS.sync, back: true, speed: 2.5 })
  const settled = up.filter((id) => ctx.time - s.servers[id].readyAt >= FRESH)
  s.seen = settled.length ? settled.reduce((sum, id) => sum + s.servers[id].load, 0) / settled.length : up.length ? 0 : 1
  if (!p(ctx.params, 'auto', true)) {
    ;[s.wish, s.why] = [MAX, `${MAX} (fixed, autoscaling off)`]
    return resize(s, ctx, MAX)
  }
  const target = targetOf(ctx.params)
  const now = running(s).length
  const calm = Math.abs(s.seen / target - 1) <= TOLERANCE
  // A server that started serving less than FRESH s ago has no load reading of its own yet. Like the HPA, count
  // it as using nothing while the load is above target: that damps a rise and never turns it into a fall (a
  // fresh server is not one more server's worth of load). Below target, count it as being at the target.
  const formula = Math.ceil((settled.length * s.seen) / target)
  const raw = calm ? now : s.seen > target ? Math.max(now, formula) : formula + up.length - settled.length
  s.wishes = [...s.wishes.filter((w) => ctx.time - w.t < WINDOW), { t: ctx.time, n: raw }]
  const held = raw < now ? Math.min(now, Math.max(...s.wishes.map((w) => w.n))) : raw
  s.wish = Math.min(MAX, Math.max(MIN, held))
  if (calm) s.why = `${now} (within 10% of target)`
  else if (held > raw && s.wish > MIN) s.why = `${s.wish} (waits ${WINDOW} s to go down)`
  else if (raw < MIN || raw > MAX) s.why = `${s.wish} (${raw < MIN ? 'min' : 'max'}; formula says ${raw})`
  else if (raw > formula && s.seen > target) s.why = `${s.wish} (rising; formula says ${formula})`
  else s.why = `ceil(${settled.length} × ${Math.round(s.seen * 100)}% / ${Math.round(target * 100)}%)${raw > formula ? ` + ${raw - formula}` : ''} = ${raw}`
  resize(s, ctx, s.wish)
}

export const autoscaling: Scenario<S> = {
  init: (_scene, params) => {
    // Start with the pool the autoscaler settles on in quiet traffic, or all four with autoscaling off.
    const start = !p(params, 'auto', true) ? MAX : Math.min(MAX, Math.max(MIN, Math.ceil(QUIET / (CAP * targetOf(params)))))
    const servers = Object.fromEntries(APPS.map((id, i) => [id, server(i < start ? 'up' : 'off')]))
    return { acc: { t: 0 }, turn: 0, servers, nextCheck: CHECK, seen: 0, wish: start, why: String(start), wishes: [], meters: { answered: new RateMeter(), errors: new RateMeter() }, saleErrors: 0, wasSale: false }
  },

  tick(s, ctx, dt) {
    for (const id of APPS) {
      const srv = s.servers[id]
      if (ctx.failed.has(id)) srv.state = 'off' // the process is gone: it has to boot again
      else if (srv.state === 'booting' && ctx.time >= srv.readyAt) srv.state = 'up'
      srv.load = srv.state === 'up' ? Math.min(1, srv.answered.rate(ctx.time) / CAP) : 0
    }
    if (ctx.time >= s.nextCheck) {
      s.nextCheck = ctx.time + CHECK
      check(s, ctx)
    }
    const sale = inSale(ctx.time)
    if (sale && !s.wasSale) s.saleErrors = 0
    s.wasSale = sale
    every(s.acc, (sale ? p(ctx.params, 'rps', 12) : QUIET) * ctx.traffic, dt, () => {
      const up = serving(s, ctx)
      // No server is serving: the load balancer has nobody to send to and answers 503 itself.
      if (!up.length) return ctx.emit({ hops: ['client', 'lb'], color: COLORS.request, dropAt: 1, speed: FAST })
      const id = up[s.turn++ % up.length]
      const srv = s.servers[id]
      srv.room = Math.min(BURST, srv.room + (ctx.time - srv.took) * CAP)
      srv.took = ctx.time
      const full = srv.room < 1
      if (!full) srv.room--
      ;(full ? srv.away : srv.answered).mark(ctx.time)
      ctx.emit({ hops: ['client', 'lb', id], color: COLORS.request, back: true, backColor: COLORS.hit, dropAt: full ? 2 : undefined, speed: FAST, meta: { req: true } })
    })
  },

  onArrive(s, _trip, ctx, dropped) {
    if (!dropped) return
    s.meters.errors.mark(ctx.time)
    s.saleErrors++
  },

  onReturn(s, trip, ctx) {
    if (trip.meta?.req) s.meters.answered.mark(ctx.time)
  },

  loads: (s) => Object.fromEntries(APPS.map((id) => [id, s.servers[id].load])),

  stats(s, ctx) {
    const sale = inSale(ctx.time)
    const traffic = (sale ? p(ctx.params, 'rps', 12) : QUIET) * ctx.traffic
    const left = Math.ceil(CYCLE - SALE - ((ctx.time + OFFSET) % CYCLE) + (sale ? SALE : 0))
    const booting = APPS.filter((id) => s.servers[id].state === 'booting')
    const soonest = Math.ceil(Math.min(...booting.map((id) => s.servers[id].readyAt)) - ctx.time)
    const [up, on] = [serving(s, ctx).length, running(s).length]
    const [answered, errors] = [s.meters.answered.rate(ctx.time), s.meters.errors.rate(ctx.time)]
    return [
      { node: 'client', label: 'Traffic now', value: `${num(traffic)} / s (${sale ? 'sale' : 'quiet'})`, num: traffic },
      { node: 'client', label: 'Next change in', value: `${left} s (${sale ? 'sale ends' : 'sale starts'})`, num: left },
      { node: 'lb', label: 'Answered / s', value: num(answered), num: answered, tone: answered > 0 && !errors ? 'good' : 'neutral' },
      { node: 'lb', label: 'Errors / s', value: num(errors), num: errors, tone: errors ? 'bad' : 'neutral' },
      { node: 'lb', label: 'Errors, latest sale', value: String(s.saleErrors), num: s.saleErrors, tone: s.saleErrors ? 'bad' : 'neutral' },
      { node: 'hpa', label: 'Servers serving', value: `${up} (min ${MIN}, max ${MAX})`, num: up },
      { node: 'hpa', label: 'Booting', value: booting.length ? `${booting.length} · ready in ${soonest} s` : '0', num: booting.length },
      { node: 'hpa', label: 'Average load seen', value: `${Math.round(s.seen * 100)}% (target ${p(ctx.params, 'target', 60)}%)`, num: Math.round(s.seen * 100), tone: s.seen >= 0.99 ? 'bad' : 'neutral' },
      { node: 'hpa', label: 'Desired servers', value: s.why, num: s.wish },
      { node: 'hpa', label: 'Cost / hour', value: `$${(on * PRICE).toFixed(2)} (${on} × $${PRICE.toFixed(2)})`, num: on * PRICE },
      ...APPS.flatMap((id): Stat[] => {
        const [srv, away, down] = [s.servers[id], s.servers[id].away.rate(ctx.time), ctx.failed.has(id)]
        const state = down ? 'down' : srv.state === 'booting' ? `booting · ${Math.ceil(srv.readyAt - ctx.time)} s left` : srv.state === 'up' ? 'serving' : 'stopped'
        return [
          { node: id, label: 'State', value: state, tone: down ? 'bad' : srv.state === 'up' ? 'good' : 'neutral' },
          { node: id, label: 'Load', value: `${Math.round(srv.load * 100)}% of ${CAP} / s`, num: Math.round(srv.load * 100), tone: srv.load >= 0.99 ? 'bad' : 'neutral' },
          { node: id, label: 'Turned away / s', value: num(away), num: away, tone: away ? 'bad' : 'neutral' },
        ]
      }),
    ]
  },
}
