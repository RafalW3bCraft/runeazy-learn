import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p, travelTime } from '../types'

/** Message queue: the web tier drops jobs in a queue; workers pull them at their own pace. */
const WORKERS = ['w1', 'w2', 'w3']

interface S {
  acc: { t: number }
  backlog: number
  /** Time each worker will have finished every job it has been given. */
  busyUntil: Record<string, number>
  done: RateMeter
  /** When each job a worker holds will be finished: it is counted as done only then. */
  finishing: number[]
  dropped: number
}

/** The workers in use that are not down. */
const active = (ctx: SimContext) => WORKERS.slice(0, p(ctx.params, 'workers', 2)).filter((w) => !ctx.failed.has(w))

/**
 * A worker that can be handed a job sent along these hops now. On the stage a job takes a second or more to
 * reach a worker, where a real hand-over takes milliseconds, so the trip must not keep a worker idle: a job may
 * be sent as soon as it would arrive no earlier than the worker finishes the job it has.
 */
function readyFor(s: S, ctx: SimContext, from: string[]) {
  return active(ctx).find((w) => s.busyUntil[w] - travelTime(ctx.scene, [...from, w]) <= ctx.time)
}

/** Send a job to a worker. It is worked on from the moment it arrives, or once the job before it is finished. */
function dispatch(s: S, ctx: SimContext, w: string, from: string[]) {
  const hops = [...from, w]
  const arrives = ctx.time + travelTime(ctx.scene, hops)
  const finish = Math.max(arrives, s.busyUntil[w]) + p(ctx.params, 'jobTime', 1.5)
  s.busyUntil[w] = finish
  ctx.emit({ hops, color: COLORS.request, meta: { kind: 'job', worker: w, finish } })
}

/** Workers take waiting jobs from the queue whenever they can. */
function pull(s: S, ctx: SimContext) {
  let w = readyFor(s, ctx, ['queue'])
  while (s.backlog > 0 && w) {
    s.backlog--
    dispatch(s, ctx, w, ['queue'])
    w = readyFor(s, ctx, ['queue'])
  }
}

export const messageQueue: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, backlog: 0, busyUntil: { w1: 0, w2: 0, w3: 0 }, done: new RateMeter(), finishing: [], dropped: 0 }),

  tick(s, ctx, dt) {
    const useQueue = p(ctx.params, 'useQueue', true)

    // A job counts as finished when its worker is done with it.
    if (s.finishing.some((t) => t <= ctx.time)) {
      for (const t of s.finishing) if (t <= ctx.time) s.done.mark(t)
      s.finishing = s.finishing.filter((t) => t > ctx.time)
    }

    every(s.acc, p(ctx.params, 'rps', 2) * ctx.traffic, dt, () => {
      if (useQueue) {
        ctx.emit({ hops: ['client', 'web', 'queue'], color: COLORS.request, meta: { kind: 'enqueue' } })
        return
      }
      // No queue: the web server must hand the job straight to an idle worker, or give up.
      const from = ['client', 'web', 'queue']
      const w = readyFor(s, ctx, from)
      if (w) dispatch(s, ctx, w, from)
      else {
        s.dropped++
        ctx.emit({ hops: from, color: COLORS.request, dropAt: 2 })
      }
    })

    // Workers pull waiting jobs whenever they're free. (Jobs already queued keep
    // draining even if you switch the queue off — nothing is silently thrown away.)
    pull(s, ctx)
  },

  onArrive(s, trip, ctx, dropped) {
    if (dropped) return
    if (trip.meta?.kind === 'enqueue') {
      s.backlog++
      // A worker that can take it gets it straight away.
      pull(s, ctx)
    }
    if (trip.meta?.kind === 'job') {
      const w = trip.meta.worker as string
      const finish = trip.meta.finish as number
      // Job finished: a small "done" pulse back to the queue.
      ctx.emit({ hops: [w, 'queue'], color: COLORS.hit, reply: true, delay: Math.max(0, finish - ctx.time), speed: 1.5 })
      s.finishing.push(finish)
    }
  },

  stats: (s, ctx) => {
    const workers = active(ctx).length
    const capacity = workers / p(ctx.params, 'jobTime', 1.5)
    const incoming = p(ctx.params, 'rps', 2) * ctx.traffic
    return [
      { node: 'queue', label: 'Jobs waiting in queue', value: String(s.backlog), num: s.backlog, tone: s.backlog > 15 ? 'bad' : s.backlog > 0 ? 'neutral' : 'good' },
      { node: 'queue', label: 'Incoming vs capacity', value: `${num(incoming)} / ${num(capacity)} per s`, tone: incoming > capacity ? 'bad' : 'good', num: capacity },
      { node: 'queue', label: 'Jobs finished / s', value: num(s.done.rate(ctx.time)), num: s.done.rate(ctx.time) },
      { node: 'web', label: 'Jobs lost', value: String(s.dropped), num: s.dropped, tone: s.dropped ? 'bad' : 'good' },
      // Each worker says whether it has a job in hand.
      ...WORKERS.map((w, i) => ({
        node: w,
        label: 'Now',
        value: ctx.failed.has(w) ? 'down' : i >= p(ctx.params, 'workers', 2) ? 'not in use' : s.busyUntil[w] > ctx.time ? 'working on a job' : 'idle',
        tone: (ctx.failed.has(w) ? 'bad' : 'neutral') as 'bad' | 'neutral',
      })),
    ]
  },

  loads: (s) => ({ queue: s.backlog }),
}
