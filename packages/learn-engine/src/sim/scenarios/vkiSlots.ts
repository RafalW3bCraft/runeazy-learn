import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Cluster: 16,384 hash slots, seen from the server: who owns a slot, and how ownership moves ──
//
// Valkey cluster specification (valkey.io/topics/cluster-spec): the key space is split into 16384 slots, HASH_SLOT =
// CRC16(key) mod 16384 (or of the first non-empty {...} tag); each primary serves a subset; every ping and pong
// carries a bitmap of the slots the sender serves and its configEpoch; a node rebinds a slot to a claimant with a
// greater configEpoch (rule 2, "last failover wins"); a node that finishes an import bumps its configEpoch without
// agreement. Legacy slot migration: SETSLOT IMPORTING / MIGRATING, then GETKEYSINSLOT and MIGRATE moves keys one
// batch at a time, so the keys of a moving slot sit partly on the source and partly on the target, and each slot
// ends with its own SETSLOT NODE. Atomic slot migration (Valkey 9.0, topics/atomic-slot-migration, the Valkey blog
// of 2025-10-29): CLUSTER MIGRATESLOTS on the source opens a replication-like link, a forked child sends a snapshot
// of the slots as commands, the parent tracks the writes made meanwhile and sends them after, pauses writes, and the
// target takes all the slots of the job at once and broadcasts it; importing slots are hidden from KEYS, SCAN,
// DBSIZE and INFO on the target and its replica; the accumulated writes must fit client-output-buffer-limit for
// the replica class; a failed or cancelled import is wiped from the target's staging area.
// Source, tag 9.2.2: cluster.h CLUSTER_SLOTS (1 << 14); cluster_legacy.h myslots[CLUSTER_SLOTS / 8] (2048 bytes);
// networking.c checkClientOutputBufferLimits treats CLIENT_TYPE_SLOT_EXPORT as a replica and drops it when
// used >= hard limit; cluster_migrateslots.c: clusterHandleSlotMigrationClientClose fails the job ("Connection
// lost to target"), finishSlotMigrationJob then delKeysNotOwnedByMyself cleans the import, performSlotImportJobFailover
// bumps the epoch and claims every slot of the job, slotExportTryDoPause pauses writes for at most
// cluster-manual-failover-timeout x CLUSTER_MF_PAUSE_MULT (5000 ms x 2). valkey.conf 9.2.2:
// client-output-buffer-limit replica 256mb 64mb 60; cluster-manual-failover-timeout 5000;
// slot-migration-max-failover-repl-bytes 0.
//
// Simplifications, all this example's: primary A owns slots 0-5460 (configEpoch 1; B 2, C 3) and gives slots 0-1364
// to a new primary D; those slots hold 4096 MB; the snapshot and the network both run at 256 MB a second, so the
// snapshot takes 16 s; the writes to the moving slots arrive as a steady stream of command bytes; the buffer grows
// by exactly that stream during the snapshot and drains at 256 MB/s minus the stream after it; the soft limit
// (64mb for 60 s) is never reached for 60 s in this window, so only the hard limit is modelled; the final write
// pause, the fork's copy-on-write memory and the time legacy migration takes are not modelled.

export type VkslotMethod = 'atomic' | 'legacy'
export type VkslotObuf = '256mb' | '1gb'
export interface VkslotSetup { method: VkslotMethod; writes: number; obuf: VkslotObuf }

export const VKSLOT_MOVING = 1365
export const VKSLOT_A_SLOTS = 5461
export const VKSLOT_DATA_MB = 4096
export const VKSLOT_RATE = 256
export const VKSLOT_SNAPSHOT_S = VKSLOT_DATA_MB / VKSLOT_RATE
/** client-output-buffer-limit replica hard limits, MB. */
export const VKSLOT_HARD: Record<VkslotObuf, number> = { '256mb': 256, '1gb': 1024 }
/** cluster-manual-failover-timeout 5000 ms x CLUSTER_MF_PAUSE_MULT 2. */
export const VKSLOT_PAUSE_CAP_S = 10
export const VKSLOT_BITMAP_BYTES = 16384 / 8

export function vkslotParams(params: Params): VkslotSetup {
  return {
    method: String(p(params, 'method', 'atomic')) === 'legacy' ? 'legacy' : 'atomic',
    writes: Number(p(params, 'writes', 10)),
    obuf: String(p(params, 'obuf', '256mb')) === '1gb' ? '1gb' : '256mb',
  }
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

export function vkslotOutcome(s: VkslotSetup) {
  const legacy = s.method === 'legacy'
  const hard = VKSLOT_HARD[s.obuf]
  const wanted = s.writes * VKSLOT_SNAPSHOT_S
  const failed = !legacy && wanted >= hard
  const droppedAt = failed ? round(hard / s.writes, 1) : null
  const peakMb = legacy ? 0 : failed ? hard : wanted
  const drainS = !legacy && !failed ? peakMb / (VKSLOT_RATE - s.writes) : 0
  const jobS = legacy ? null : failed ? droppedAt : round(VKSLOT_SNAPSHOT_S + drainS, 1)
  const moved = !failed
  return {
    legacy,
    failed,
    hard,
    peakMb,
    droppedAt,
    jobS,
    slotsD: moved ? VKSLOT_MOVING : 0,
    slotsA: moved ? VKSLOT_A_SLOTS - VKSLOT_MOVING : VKSLOT_A_SLOTS,
    handovers: legacy ? VKSLOT_MOVING : failed ? 0 : 1,
    keysLeftOnD: failed ? 0 : null,
    result: legacy ? 'slot by slot, by valkey-cli' : failed ? `failed at ${droppedAt} s` : 'success',
    hidden: legacy ? 'no: DBSIZE counts them' : failed ? 'wiped after the failure' : 'yes, until the handover',
    redirects: legacy ? 'ASK while a slot moves' : failed ? 'none: A still owns all' : 'none, then one MOVED',
    owner: moved ? 'D, configEpoch 4' : 'A, configEpoch 1',
    pause: legacy ? 'none: MIGRATE blocks' : failed ? 'none: no handover' : `at most ${VKSLOT_PAUSE_CAP_S} s`,
    replica: legacy ? 'each RESTORE, visible' : 'the stream, hidden too',
  }
}

type Step = (ctx: SimContext) => void

function vkslotSteps(s: VkslotSetup): Step[] {
  const o = vkslotOutcome(s)
  const start: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'SET {cart:12}:items', back: true, backColor: COLORS.hit })
    if (o.legacy) {
      ctx.emit({ hops: ['pd', 'pa'], color: COLORS.sync, tag: 'SETSLOT 0 IMPORTING', delay: 0.4 })
      ctx.log('pa', 'CLUSTER SETSLOT 0 MIGRATING <D-id>   (valkey-cli, one slot at a time)', 'info')
      ctx.log('pd', 'CLUSTER SETSLOT 0 IMPORTING <A-id>', 'info')
    } else {
      ctx.emit({ hops: ['pa', 'pd'], color: COLORS.sync, tag: 'SYNCSLOTS ESTABLISH', back: true, backColor: COLORS.hit, delay: 0.4 })
      ctx.log('pa', 'CLUSTER MIGRATESLOTS SLOTSRANGE 0 1364 NODE <D-id>', 'info')
      ctx.log('pa', 'fork: child snapshots slots 0-1364 as commands', 'info')
    }
  }
  const copy: Step = (ctx) => {
    if (o.legacy) {
      ctx.emit({ hops: ['pa', 'pd'], color: COLORS.sync, tag: 'RESTORE-ASKING x 10', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['pd', 'd1'], color: COLORS.sync, tag: 'RESTORE, replicated', delay: 0.5 })
      ctx.log('pd', 'keys of slot 0 arrive one batch at a time; DBSIZE counts them', 'info')
    } else {
      ctx.emit({ hops: ['pa', 'pd'], color: COLORS.sync, tag: 'snapshot as commands', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['pd', 'd1'], color: COLORS.sync, tag: 'same stream, hidden', delay: 0.5 })
      ctx.log('pd', 'importing slots 0-1364 hidden from KEYS, SCAN, DBSIZE and INFO', 'info')
    }
  }
  const writes: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: `writes ${s.writes} MB/s`, back: true, backColor: COLORS.hit })
    if (o.legacy) {
      ctx.emit({ hops: ['app', 'pd'], color: COLORS.request, tag: 'ASKING + SET', back: true, backColor: COLORS.miss, delay: 0.5 })
      ctx.log('app', 'a key already moved: -ASK 0 D, then ASKING on D for that one query', 'warn')
    } else if (o.failed) {
      ctx.emit({ hops: ['pa', 'pd'], color: COLORS.sync, tag: `buffer ${o.hard} MB`, dropAt: 1, dropTag: 'link dropped', delay: 0.4 })
      ctx.log('pa', `output buffer for D reached ${o.hard} MB at ${o.droppedAt} s: client-output-buffer-limit replica`, 'err')
      ctx.log('pa', 'Slot migration connection lost; job failed: Connection lost to target', 'err')
    } else {
      ctx.log('pa', `writes made meanwhile buffered for D: ${o.peakMb} MB by the end of the snapshot`, 'info')
    }
  }
  const tail: Step = (ctx) => {
    if (o.legacy) {
      ctx.emit({ hops: ['pd', 'bc'], color: COLORS.sync, tag: 'SETSLOT 0 NODE D', delay: 0.2 })
      ctx.log('bc', `slot 0 now D; ${VKSLOT_MOVING - 1} more slots to go, each its own ownership change`, 'info')
    } else if (o.failed) {
      ctx.log('pd', 'Cleaning up slot migration: keys in slots 0-1364 deleted from staging', 'warn')
      ctx.log('pa', 'A still owns slots 0-1364; clients saw nothing', 'ok')
    } else {
      ctx.emit({ hops: ['pa', 'pd'], color: COLORS.sync, tag: 'writes made meanwhile', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['pd', 'pa'], color: COLORS.sync, tag: 'REQUEST-PAUSE', delay: 0.5 })
      ctx.log('pa', `Pausing writes (remaining_repl_size is 0); at most ${VKSLOT_PAUSE_CAP_S} s`, 'info')
    }
  }
  const handover: Step = (ctx) => {
    if (o.failed) {
      ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'GET {cart:12}:items', back: true, backColor: COLORS.hit })
      ctx.log('pa', 'retry with a larger client-output-buffer-limit replica, or fewer writes', 'warn')
      return
    }
    ctx.emit({ hops: ['pd', 'bc'], color: COLORS.sync, tag: 'PONG: slots, epoch 4' })
    ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'GET {cart:12}:items', back: true, backColor: COLORS.miss, backTag: '-MOVED 624 D', delay: 0.4 })
    ctx.emit({ hops: ['app', 'pd'], color: COLORS.request, tag: 'GET {cart:12}:items', back: true, backColor: COLORS.hit, delay: 0.9 })
    ctx.log('bc', `${o.handovers} ownership change${o.handovers === 1 ? '' : 's'}; owner of slot 0: ${o.owner}`, 'ok')
  }
  return [start, copy, writes, tail, handover, () => {}]
}

/** One step of the migration per cycle, then a pause before it repeats. */
export function vkslotCycle(round: number, ctx: SimContext) {
  const steps = vkslotSteps(vkslotParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkslotStats(ctx: SimContext): Stat[] {
  const s = vkslotParams(ctx.params)
  const o = vkslotOutcome(s)
  return [
    { node: 'app', label: 'Ownership changes', value: String(o.handovers), num: o.handovers, tone: o.handovers > 1 ? 'bad' : 'neutral' },
    { node: 'app', label: 'Redirects while moving', value: o.redirects, tone: o.legacy ? 'bad' : 'good' },
    { node: 'pa', label: 'Buffered for D at peak', value: `${o.peakMb} MB`, num: o.peakMb, tone: o.failed ? 'bad' : 'neutral' },
    { node: 'pa', label: 'Migration result', value: o.result, tone: o.failed ? 'bad' : 'good', failure: o.failed ? 'Slot migration failed: output buffer limit' : undefined },
    { node: 'pa', label: 'Slots kept by A', value: String(o.slotsA), num: o.slotsA },
    { node: 'pa', label: 'Write pause', value: o.pause },
    { node: 'pd', label: 'Slots owned by D', value: String(o.slotsD), num: o.slotsD, tone: o.slotsD ? 'good' : 'bad' },
    { node: 'pd', label: 'Imported keys hidden', value: o.hidden },
    { node: 'pd', label: 'Job time', value: o.jobS === null ? 'no server job' : `${o.jobS} s`, num: o.jobS ?? undefined },
    { node: 'd1', label: 'Replica of D receives', value: o.replica },
    { node: 'bc', label: 'Owner of slot 0', value: o.owner },
    { node: 'bc', label: 'Slot bitmap per heartbeat', value: `${VKSLOT_BITMAP_BYTES} bytes`, num: VKSLOT_BITMAP_BYTES },
  ]
}

export function vkslotConfig(ctx: SimContext): ConfigFile[] {
  const s = vkslotParams(ctx.params)
  const o = vkslotOutcome(s)
  return [
    {
      node: 'pa',
      path: 'valkey.conf on primary A',
      text: [
        s.obuf === '1gb' ? 'client-output-buffer-limit replica 1gb 512mb 60' : 'client-output-buffer-limit replica 256mb 64mb 60   # default',
        'cluster-manual-failover-timeout 5000   # write pause, at most x 2',
        'slot-migration-max-failover-repl-bytes 0   # pause only when nothing is left to send',
      ].join('\n'),
    },
    {
      node: 'pd',
      path: 'operator shell',
      text: o.legacy
        ? [
            'valkey-cli --cluster reshard A:6379 --cluster-from <A-id> \\',
            '  --cluster-to <D-id> --cluster-slots 1365 --cluster-yes',
            '# per slot: SETSLOT IMPORTING, MIGRATING, GETKEYSINSLOT + MIGRATE, SETSLOT NODE',
          ].join('\n')
        : [
            'valkey-cli -h A CLUSTER MIGRATESLOTS SLOTSRANGE 0 1364 NODE <D-id>',
            'valkey-cli -h A CLUSTER GETSLOTMIGRATIONS   # state, cow_size, remaining_repl_size',
            '# CLUSTER CANCELSLOTMIGRATIONS on A stops it; D wipes what it imported',
          ].join('\n'),
    },
    {
      node: 'bc',
      path: 'this example',
      text: [
        `slots 0-1364 (${VKSLOT_MOVING}) move from A to D; they hold ${VKSLOT_DATA_MB} MB`,
        `snapshot and network at ${VKSLOT_RATE} MB/s: snapshot ${VKSLOT_SNAPSHOT_S} s`,
        `writes to the moving slots: ${s.writes} MB/s of commands`,
        'configEpoch: A 1, B 2, C 3; D takes 4 when it claims the slots',
      ].join('\n'),
    },
  ]
}
