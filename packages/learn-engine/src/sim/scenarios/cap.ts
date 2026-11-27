import type { Scenario } from '../types'
import { COLORS, every, p } from '../types'

/**
 * CAP: two database nodes in two regions keep each other in sync. During a
 * network partition you must choose: refuse writes (CP) or accept them and diverge (AP).
 */
const SIDES = [
  { client: 'clientA', db: 'dbA', other: 'dbB' },
  { client: 'clientB', db: 'dbB', other: 'dbA' },
]

interface S {
  acc: { t: number }
  value: Record<string, number>
  /** Writes each node refused and accepted. */
  rejected: Record<string, number>
  accepted: Record<string, number>
  /**
   * Writes stored on one node whose copy was lost at the cut, since the nodes last reconciled. While there are
   * any, the nodes disagree. A copy still on its way is not a disagreement: it will arrive.
   */
  lost: number
  wasPartitioned: boolean
}

export const cap: Scenario<S> = {
  init: () => ({ acc: { t: 0 }, value: { dbA: 0, dbB: 0 }, rejected: { dbA: 0, dbB: 0 }, accepted: { dbA: 0, dbB: 0 }, lost: 0, wasPartitioned: false }),

  tick(s, ctx, dt) {
    const partition = p(ctx.params, 'partition', false)
    const mode = p(ctx.params, 'mode', 'cp')

    // When the link heals, nodes that drifted apart reconcile (here: the newest write wins).
    if (s.wasPartitioned && !partition && s.lost > 0) {
      ctx.emit({ hops: ['dbA', 'dbB'], color: COLORS.sync, meta: { kind: 'heal' } })
      ctx.emit({ hops: ['dbB', 'dbA'], color: COLORS.sync, meta: { kind: 'heal' } })
    }
    s.wasPartitioned = partition

    every(s.acc, p(ctx.params, 'rps', 3), dt, () => {
      const side = SIDES[Math.floor(ctx.rand() * 2)]
      const isWrite = ctx.rand() < 0.5
      if (!isWrite) {
        ctx.emit({ hops: [side.client, side.db], color: COLORS.request, back: true, backColor: COLORS.hit })
        return
      }
      if (partition && mode === 'cp') {
        // Can't confirm the write with the other node, so refuse it to stay consistent.
        s.rejected[side.db]++
        ctx.emit({ hops: [side.client, side.db], color: COLORS.write, dropAt: 1 })
        return
      }
      // The node decides when the write reaches it, and answers then.
      ctx.emit({ hops: [side.client, side.db], color: COLORS.write, meta: { kind: 'write', side } })
    })
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    const partition = p(ctx.params, 'partition', false)
    if (kind === 'write' && !dropped) {
      const side = trip.meta!.side as (typeof SIDES)[number]
      if (partition && p(ctx.params, 'mode', 'cp') === 'cp') {
        // The link was cut while this write was on its way. In CP mode the node cannot copy it, so it refuses it too.
        s.rejected[side.db]++
        ctx.emit({ hops: [side.db, side.client], color: COLORS.error, reply: true })
        return
      }
      s.accepted[side.db]++
      s.value[side.db]++
      ctx.emit({ hops: [side.db, side.client], color: COLORS.hit, reply: true })
      // During a cut (AP mode) the copy is lost on the way, and the two nodes now hold different data.
      if (partition) s.lost++
      ctx.emit({
        hops: [side.db, side.other],
        color: COLORS.sync,
        dropAt: partition ? 1 : undefined,
        meta: { kind: 'replicate', to: side.other, value: s.value[side.db] },
      })
    } else if (kind === 'replicate' && !dropped) {
      const to = trip.meta!.to as string
      s.value[to] = Math.max(s.value[to], trip.meta!.value as number)
    } else if (kind === 'heal' && !partition) {
      // A heal that meets a new cut is lost like any other copy; the next heal reconciles the nodes.
      const v = Math.max(s.value.dbA, s.value.dbB)
      s.value.dbA = v
      s.value.dbB = v
      s.lost = 0
    }
  },

  stats: (s) => {
    const inSync = s.lost === 0
    // The cut link itself is drawn on the stage, as a red gap between the two nodes.
    return (['dbA', 'dbB'] as const).flatMap((db) => [
      { node: db, label: 'Version', value: `v${s.value[db]}` },
      { node: db, label: 'Nodes agree?', value: inSync ? 'Yes' : 'No', tone: (inSync ? 'good' : 'bad') as 'good' | 'bad', num: inSync ? 1 : 0 },
      { node: db, label: 'Writes ok · refused', value: `${s.accepted[db]} · ${s.rejected[db]}`, tone: (s.rejected[db] ? 'bad' : 'neutral') as 'bad' | 'neutral', num: s.rejected[db] },
    ])
  },

  cutEdges: (params) => (p(params, 'partition', false) ? [['dbA', 'dbB']] : []),
}
