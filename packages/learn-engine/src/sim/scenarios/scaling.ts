import type { Params } from '../../types'
import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p, pct, travelTime } from '../types'

/**
 * Scaling up and scaling out: customers reach one to four identical app servers through a load balancer.
 *
 * "Machine size" is scaling up: each size works on twice as many requests at once as the size below it, and
 * costs more than twice as much. "Number of machines" is scaling out: the load balancer hands requests to the
 * machines that are up, in turn. A machine that is full lets a few requests wait and turns the rest away.
 * A machine that fails loses the requests it was holding. Every request needs one read from the shared
 * database, which always keeps up here. The sizes and prices are made up for the lesson.
 */
const APPS = ['app1', 'app2', 'app3', 'app4']
/** Seconds of work for one request, on average. So a machine that works on 4 at once answers 4 a second. */
const WORK = 1
/** Packets on the customer's side travel a little faster, to keep the stage readable at full traffic. */
const FAST = 1.5
/** Requests worked on at once, and the monthly price in dollars. */
const SIZES: Record<string, { slots: number; price: number }> = {
  small: { slots: 2, price: 40 },
  medium: { slots: 4, price: 90 },
  large: { slots: 8, price: 200 },
  xlarge: { slots: 16, price: 450 },
}

interface Machine {
  /** The time each request being worked on will finish. */
  busy: number[]
  /** Requests waiting for a free slot. */
  waiting: number
}

interface S {
  acc: { t: number }
  turn: number
  machines: Record<string, Machine>
  /** Slots per machine at the last tick, for the fill level drawn on each machine. */
  slots: number
  answered: RateMeter
  turnedAway: RateMeter
}

const sizeOf = (params: Params) => SIZES[p(params, 'size', 'medium')] ?? SIZES.medium
/** Machines that exist right now (the "Number of machines" control adds and removes them). */
const poolOf = (params: Params) => APPS.slice(0, p(params, 'machines', 1))
const reply = (ctx: SimContext, hops: string[], ok: boolean) =>
  ctx.emit({ hops, color: ok ? COLORS.hit : COLORS.error, speed: FAST, reply: true, meta: { kind: ok ? 'ok' : 'no' } })

/** A free slot takes a request: it reads the database, and the answer is ready when that work is done. */
function start(m: Machine, id: string, ctx: SimContext) {
  const work = WORK * (0.8 + 0.4 * ctx.rand())
  m.busy.push(ctx.time + work)
  ctx.emit({ hops: [id, 'db'], color: COLORS.sync, back: true, speed: (2 * travelTime(ctx.scene, [id, 'db'])) / work })
}

export const scaling: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    turn: 0,
    machines: Object.fromEntries(APPS.map((id) => [id, { busy: [], waiting: 0 }])),
    slots: SIZES.medium.slots,
    answered: new RateMeter(),
    turnedAway: new RateMeter(),
  }),

  tick(s, ctx, dt) {
    const { slots } = sizeOf(ctx.params)
    const pool = poolOf(ctx.params)
    s.slots = slots
    for (const id of APPS) {
      const m = s.machines[id]
      if (ctx.failed.has(id) || !pool.includes(id)) {
        // The machine is gone, and the requests it was holding go with it: the load balancer answers for it.
        for (let i = m.busy.length + m.waiting; i > 0; i--) reply(ctx, ['lb', 'client'], false)
        m.busy = []
        m.waiting = 0
        continue
      }
      const done = m.busy.filter((finish) => finish <= ctx.time).length
      if (done) m.busy = m.busy.filter((finish) => finish > ctx.time)
      for (let i = 0; i < done; i++) reply(ctx, [id, 'lb', 'client'], true)
      while (m.waiting > 0 && m.busy.length < slots) {
        m.waiting--
        start(m, id, ctx)
      }
    }

    every(s.acc, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => {
      // The load balancer takes the machines that are up in turn. With none up, the request dies at a dead one.
      const up = pool.filter((id) => !ctx.failed.has(id))
      const targets = up.length ? up : pool
      const id = targets[s.turn++ % targets.length]
      ctx.emit({ hops: ['client', 'lb', id], color: COLORS.request, speed: FAST, dropAt: up.length ? undefined : 2, meta: { kind: 'in', id } })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    if (kind === 'ok') return s.answered.mark(ctx.time)
    if (kind === 'no') return s.turnedAway.mark(ctx.time)
    if (kind !== 'in') return
    if (dropped) return s.turnedAway.mark(ctx.time)

    const id = trip.meta!.id as string
    const m = s.machines[id]
    const { slots } = sizeOf(ctx.params)
    // The machine went away while the request was on its way.
    if (ctx.failed.has(id) || !poolOf(ctx.params).includes(id)) reply(ctx, ['lb', 'client'], false)
    else if (m.busy.length < slots) start(m, id, ctx)
    else if (m.waiting < slots) m.waiting++
    else reply(ctx, [id, 'lb', 'client'], false)
  },

  loads: (s) => Object.fromEntries(APPS.map((id) => [id, Math.min(1, s.machines[id].waiting / s.slots)])),

  stats(s, ctx) {
    const { slots, price } = sizeOf(ctx.params)
    const pool = poolOf(ctx.params)
    const up = pool.filter((id) => !ctx.failed.has(id)).length
    const each = slots / WORK
    const answered = s.answered.rate(ctx.time)
    const away = s.turnedAway.rate(ctx.time)
    return [
      { node: 'lb', label: 'Answered / s', value: num(answered), num: answered, tone: answered > 0 && !away ? 'good' : 'neutral' },
      { node: 'lb', label: 'Turned away / s', value: num(away), num: away, tone: away ? 'bad' : 'neutral' },
      { node: 'lb', label: 'Total capacity', value: `${up * each} / s (${up} × ${each})`, num: up * each, tone: up ? 'neutral' : 'bad' },
      { node: 'lb', label: 'Monthly cost', value: `$${pool.length * price} (${pool.length} × $${price})`, num: pool.length * price },
      { node: 'lb', label: 'Lost if one machine fails', value: `${pct(1 / pool.length)} of capacity`, tone: pool.length === 1 ? 'bad' : 'neutral' },
      // Each machine shows how full it is, on the stage.
      ...pool.flatMap((id): Stat[] => {
        const m = s.machines[id]
        if (ctx.failed.has(id)) return [{ node: id, label: 'Busy', value: 'down', tone: 'bad' }]
        return [{ node: id, label: 'Busy', value: `${m.busy.length} of ${slots} · ${m.waiting} waiting`, tone: m.waiting >= slots ? 'bad' : 'neutral' }]
      }),
    ]
  },
}
