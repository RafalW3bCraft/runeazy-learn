import type { Scenario } from '../types'
import { COLORS, RateMeter, every, num, p, pct } from '../types'

/** Leader–follower replication: writes go to the primary and flow to replicas after a lag. */
const REPLICAS = ['r1', 'r2']
/** Seconds of reads that Stale reads and Reads served by replicas count. */
const READ_WINDOW = 10
/**
 * A change crosses from the primary to a replica in a fraction of a second (0.15 s here), as on a real network;
 * the Replication lag control is the delay on top of that. At normal packet speed the trip would take 1.2 s, and
 * even a lag of 0 would leave most reads stale.
 */
const SYNC_SPEED = 8

interface S {
  acc: { t: number }
  version: number
  replicaVersion: Record<string, number>
  cursor: number
  /** Reads answered in the last READ_WINDOW seconds, judged when they reach the node that answers them. */
  reads: { at: number; replica: boolean; stale: boolean }[]
  primaryLoad: RateMeter
  failedWrites: number
}

export const replication: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    version: 0,
    replicaVersion: { r1: 0, r2: 0 },
    cursor: 0,
    reads: [],
    primaryLoad: new RateMeter(),
    failedWrites: 0,
  }),

  tick(s, ctx, dt) {
    const writeShare = p(ctx.params, 'writePct', 20) / 100
    const useReplicas = p(ctx.params, 'readReplicas', true)
    const primaryDown = ctx.failed.has('primary')
    while (s.reads.length && s.reads[0].at < ctx.time - READ_WINDOW) s.reads.shift()

    every(s.acc, p(ctx.params, 'rps', 5), dt, () => {
      if (ctx.rand() < writeShare) {
        if (primaryDown) s.failedWrites++
        else s.primaryLoad.mark(ctx.time)
        ctx.emit({
          hops: ['client', 'app', 'primary'],
          color: COLORS.write,
          back: !primaryDown,
          backColor: COLORS.hit,
          dropAt: primaryDown ? 2 : undefined,
          meta: { kind: 'write' },
        })
        return
      }
      const healthy = REPLICAS.filter((r) => !ctx.failed.has(r))
      let target = 'primary'
      if (useReplicas && healthy.length) target = healthy[s.cursor++ % healthy.length]
      if (target === 'primary' && primaryDown) {
        ctx.emit({ hops: ['client', 'app', 'primary'], color: COLORS.request, dropAt: 2 })
        return
      }
      if (target === 'primary') s.primaryLoad.mark(ctx.time)
      ctx.emit({
        hops: ['client', 'app', target],
        color: COLORS.request,
        back: true,
        backColor: COLORS.hit,
        meta: { kind: 'read', target },
      })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    if (dropped) return
    if (trip.meta?.kind === 'write') {
      s.version++
      const v = s.version
      for (const r of REPLICAS) {
        if (ctx.failed.has(r)) continue
        ctx.emit({
          hops: ['primary', r],
          color: COLORS.sync,
          delay: p(ctx.params, 'lag', 0.5),
          speed: SYNC_SPEED,
          meta: { kind: 'replicate', replica: r, version: v },
        })
      }
    } else if (trip.meta?.kind === 'read') {
      // A replica answers with what it has applied when the read reaches it; stale if the primary already has a newer write.
      const target = trip.meta.target as string
      const stale = target !== 'primary' && s.replicaVersion[target] < s.version
      trip.backColor = stale ? COLORS.miss : COLORS.hit
      s.reads.push({ at: ctx.time, replica: target !== 'primary', stale })
    } else if (trip.meta?.kind === 'replicate') {
      const r = trip.meta.replica as string
      s.replicaVersion[r] = Math.max(s.replicaVersion[r], trip.meta.version as number)
    }
  },

  stats: (s, ctx) => {
    const n = s.reads.length
    const fromReplica = s.reads.filter((r) => r.replica).length
    const stale = s.reads.filter((r) => r.stale).length
    return [
      { node: 'primary', label: 'Primary load / s', value: num(s.primaryLoad.rate(ctx.time)) },
      { node: 'app', label: 'Reads served by replicas', value: n ? pct(fromReplica / n) : '–', tone: n && fromReplica / n > 0.5 ? 'good' : 'neutral' },
      { node: 'client', label: 'Stale reads', value: n ? pct(stale / n) : '–', tone: stale ? 'bad' : 'good' },
      ...REPLICAS.map((r) => {
        const late = s.version - s.replicaVersion[r]
        return { node: r, label: 'Behind by', value: ctx.failed.has(r) ? 'down' : `${late} write${late === 1 ? '' : 's'}`, tone: (ctx.failed.has(r) || late > 2 ? 'bad' : 'neutral') as 'bad' | 'neutral' }
      }),
      ...(s.failedWrites ? [{ node: 'primary', label: 'Failed writes', value: String(s.failedWrites), tone: 'bad' as const }] : []),
    ]
  },
}
