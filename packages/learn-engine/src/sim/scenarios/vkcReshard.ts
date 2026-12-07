import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Resharding live: legacy slot migration (SETSLOT, GETKEYSINSLOT, MIGRATE) against atomic slot migration ──
//
// Valkey cluster specification (valkey.io/topics/cluster-spec, Live resharding): in legacy slot migration the target
// is set IMPORTING and the source MIGRATING with CLUSTER SETSLOT; a MIGRATING source serves queries for keys it
// still has and answers -ASK with the target for the others; an IMPORTING target serves a query only if it is
// preceded by ASKING, otherwise it answers -MOVED. valkey-cli gets keys with CLUSTER GETKEYSINSLOT and moves them
// with MIGRATE ... KEYS, then sends SETSLOT <slot> NODE <target>. Multi-key commands on keys that are split between
// source and target, or do not exist, get -TRYAGAIN. Reconfiguring a cluster with big keys "is not considered a wise
// procedure" when the application has latency constraints. MIGRATE (valkey.io/commands/migrate): DUMP + DEL on the
// source, RESTORE on the target; "atomic and blocks the two instances for the time required to transfer the key".
// Source, 9.2 branch: cluster.c migrateCommand sends each key as its own RESTORE-ASKING with the DUMP payload as one
// bulk string; networking.c refuses a bulk longer than proto-max-bulk-len (valkey.conf: 512mb) from an ordinary
// client; valkey-cli.c: --cluster-pipeline defaults to 10 (CLUSTER_MANAGER_MIGRATE_PIPELINE), and a failed MIGRATE
// stops the rebalance at that slot.
// Valkey blog, "Resharding, Reimagined: Introducing Atomic Slot Migration" (2025-10-29): per slot 2 round trips for
// SETSLOT to begin and 2 to end, and per batch of keys 3 (GETKEYSINSLOT, MIGRATE, the transfer). Its test: 40 GB of
// 16 KB strings (160 keys per slot), 3 to 4 shards (4096 slots), valkey-cli's default batch of 10: 212,992 round trips,
// over a minute of waiting at a 300 microsecond round trip time. Atomic slot migration (Valkey 9.0, CLUSTER
// MIGRATESLOTS; topics/atomic-slot-migration): the source forks a child that snapshots the slots as a stream of
// commands, then streams the writes made meanwhile, briefly pauses writes, and the target takes ownership of all the
// slots of the job at once; until then clients see no ASK or TRYAGAIN, afterwards MOVED. The snapshot reuses the AOF
// rewrite (cluster_migrateslots.c, aof.c), which writes a collection in commands of at most 64 items
// (AOF_REWRITE_ITEMS_PER_CMD in server.h). valkey-cli 9.1 and later: --cluster-use-atomic-slot-migration sends one
// MIGRATESLOTS per source node ("we move everything as one command").
//
// Simplifications, all this example's: the cluster and data are the blog's (3 to 4 shards, 4096 slots move, 160
// keys of 16 KB in each); the round-trip count follows the blog's formula (it leaves out the final empty
// GETKEYSINSLOT) and the big hash's own MIGRATE call is not counted in it; the big hash sits alone in the last slot
// to move; its DUMP payload is taken to be its size; DUMP, transfer and RESTORE together run at 256 MB a second, so
// a MIGRATE holds both nodes for payload / 256 seconds; atomic slot migration is shown with 3 round trips, one
// MIGRATESLOTS per source, leaving out valkey-cli's progress polls every 100 ms, and its final write pause, the fork's
// copy-on-write memory and its data transfer time are not modelled.

export type VkReshardMethod = 'legacy' | 'atomic'
export interface VkReshardSetup { method: VkReshardMethod; pipeline: number; bigHash: number }

export const VKRESHARD_SLOTS = 4096
export const VKRESHARD_KEYS_PER_SLOT = 160
export const VKRESHARD_KEY_KB = 16
export const VKRESHARD_RTT_MS = 0.3
/** proto-max-bulk-len default (valkey.conf), in MB. */
export const VKRESHARD_MAX_BULK_MB = 512
/** This example's rate for DUMP, transfer and RESTORE together, MB a second. */
export const VKRESHARD_MB_PER_S = 256
export const VKRESHARD_SOURCES = 3

export function vkreshardParams(params: Params): VkReshardSetup {
  return {
    method: String(p(params, 'method', 'legacy')) === 'atomic' ? 'atomic' : 'legacy',
    pipeline: Number(p(params, 'pipeline', 10)),
    bigHash: Number(p(params, 'bigHash', 0)),
  }
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

export function vkreshardOutcome(s: VkReshardSetup) {
  const legacy = s.method === 'legacy'
  const batches = Math.ceil(VKRESHARD_KEYS_PER_SLOT / s.pipeline)
  const perSlot = 2 + 3 * batches + 2
  const roundTrips = legacy ? VKRESHARD_SLOTS * perSlot : VKRESHARD_SOURCES
  const waitS = round((roundTrips * VKRESHARD_RTT_MS) / 1000, 1)
  /** One MIGRATE call of small keys: pipeline x 16 KB. */
  const rawBatchMb = (s.pipeline * VKRESHARD_KEY_KB) / 1024
  const batchMb = round(rawBatchMb, 2)
  const refused = legacy && s.bigHash > VKRESHARD_MAX_BULK_MB
  const rawPayloadMb = legacy ? Math.max(rawBatchMb, s.bigHash) : 0
  const payloadMb = round(rawPayloadMb, 2)
  const blockedMs = round((rawPayloadMb / VKRESHARD_MB_PER_S) * 1000, 2)
  const slotsMoved = refused ? VKRESHARD_SLOTS - 1 : VKRESHARD_SLOTS
  const handovers = legacy ? slotsMoved : VKRESHARD_SOURCES
  return {
    legacy,
    batches,
    perSlot: legacy ? perSlot : 0,
    roundTrips,
    waitS,
    batchMb,
    payloadMb,
    blockedMs,
    refused,
    slotsMoved,
    stuck: refused ? 1 : 0,
    handovers,
    redirect: legacy ? 'ASK, then MOVED' : 'MOVED only',
    mget: legacy ? 'may get TRYAGAIN' : 'served by the source',
    bigHashCommands: s.bigHash > 0 && !legacy ? 'HSET, 64 fields each' : s.bigHash > 0 ? 'one RESTORE' : 'none',
  }
}

type Step = (ctx: SimContext) => void

const mb = (n: number) => `${n} MB`

function vkreshardSteps(s: VkReshardSetup): Step[] {
  const o = vkreshardOutcome(s)
  const start: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'shard1'], color: COLORS.request, tag: 'GET user:1001', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['app', 'shard23'], color: COLORS.request, tag: 'SET cart:77', back: true, backColor: COLORS.hit, delay: 0.3 })
    if (o.legacy) {
      ctx.emit({ hops: ['cli', 'shard4'], color: COLORS.request, tag: 'SETSLOT 0 IMPORTING', back: true, backColor: COLORS.hit, delay: 0.5 })
      ctx.emit({ hops: ['cli', 'shard1'], color: COLORS.request, tag: 'SETSLOT 0 MIGRATING', back: true, backColor: COLORS.hit, delay: 0.8 })
      ctx.log('cli', `valkey-cli --cluster rebalance --cluster-use-empty-primaries --cluster-pipeline ${s.pipeline}`, 'info')
      ctx.log('cli', `>>> Rebalancing across 4 nodes. Total weight = 4.00; moving ${VKRESHARD_SLOTS} slots`, 'info')
    } else {
      ctx.emit({ hops: ['cli', 'shard1'], color: COLORS.request, tag: 'CLUSTER MIGRATESLOTS', back: true, backColor: COLORS.hit, delay: 0.5 })
      ctx.emit({ hops: ['cli', 'shard23'], color: COLORS.request, tag: 'CLUSTER MIGRATESLOTS', back: true, backColor: COLORS.hit, delay: 0.8 })
      ctx.log('cli', 'valkey-cli --cluster rebalance --cluster-use-empty-primaries --cluster-use-atomic-slot-migration', 'info')
      ctx.log('cli', 'one CLUSTER MIGRATESLOTS per source node: 3 jobs, polled with CLUSTER GETSLOTMIGRATIONS', 'info')
    }
  }
  const move: Step = (ctx) => {
    if (o.legacy) {
      ctx.emit({ hops: ['cli', 'shard1'], color: COLORS.request, tag: `GETKEYSINSLOT 0 ${s.pipeline}`, back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['shard1', 'shard4'], color: COLORS.sync, tag: `RESTORE-ASKING x ${s.pipeline}`, delay: 0.5 })
      ctx.log('shard1', `MIGRATE shard4 6379 "" 0 60000 KEYS ... (${s.pipeline} keys, ${mb(o.batchMb)})`, 'info')
      ctx.log('cli', `${o.perSlot} round trips per slot x ${VKRESHARD_SLOTS} slots = ${o.roundTrips}`, 'info')
    } else {
      ctx.emit({ hops: ['shard1', 'shard4'], color: COLORS.sync, tag: 'snapshot as commands', delay: 0.2 })
      ctx.emit({ hops: ['shard23', 'shard4'], color: COLORS.sync, tag: 'snapshot as commands', delay: 0.5 })
      ctx.log('shard1', 'fork: child streams the slots to shard4 as commands; parent keeps serving', 'info')
      ctx.log('shard4', 'importing slots hidden from clients until the handover', 'info')
    }
  }
  const clients: Step = (ctx) => {
    if (o.legacy) {
      ctx.emit({ hops: ['app', 'shard1'], color: COLORS.request, tag: 'GET user:1002', back: true, backColor: COLORS.miss, backTag: '-ASK 0 shard4' })
      ctx.emit({ hops: ['app', 'shard4'], color: COLORS.request, tag: 'ASKING + GET user:1002', back: true, backColor: COLORS.hit, delay: 0.6 })
      ctx.emit({ hops: ['app', 'shard1'], color: COLORS.request, tag: 'MGET {u:7}:a {u:7}:b', dropAt: 1, dropTag: '-TRYAGAIN', delay: 1 })
      ctx.log('app', 'GET on a moved key: -ASK, then ASKING + GET on shard4 for this query only', 'warn')
      ctx.log('app', 'MGET over keys split between shard1 and shard4: -TRYAGAIN, retry later', 'err')
    } else {
      ctx.emit({ hops: ['app', 'shard1'], color: COLORS.request, tag: 'GET user:1002', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['app', 'shard1'], color: COLORS.request, tag: 'MGET {u:7}:a {u:7}:b', back: true, backColor: COLORS.hit, delay: 0.6 })
      ctx.emit({ hops: ['shard1', 'shard4'], color: COLORS.sync, tag: 'writes made meanwhile', delay: 0.4 })
      ctx.log('app', 'the source still owns every key until the handover: no ASK, no TRYAGAIN', 'ok')
    }
  }
  const big: Step = (ctx) => {
    if (s.bigHash <= 0) {
      ctx.emit({ hops: ['shard1', 'shard4'], color: COLORS.sync, tag: o.legacy ? `next ${s.pipeline} keys` : 'last changes', back: true, backColor: COLORS.hit })
      ctx.log('shard1', o.legacy ? `each MIGRATE holds both nodes for ${o.blockedMs} ms` : 'no key is sent in one piece', 'info')
      return
    }
    if (!o.legacy) {
      ctx.emit({ hops: ['shard1', 'shard4'], color: COLORS.sync, tag: 'HSET big:h, 64 fields', back: true, backColor: COLORS.hit })
      ctx.log('shard1', `big:h (${mb(s.bigHash)}) streamed by the child as HSET commands of 64 fields`, 'ok')
    } else if (o.refused) {
      ctx.emit({ hops: ['shard1', 'shard4'], color: COLORS.sync, tag: `RESTORE-ASKING ${mb(s.bigHash)}`, dropAt: 1, dropTag: 'bulk over 512 MB' })
      ctx.log('shard4', `RESTORE payload of ${mb(s.bigHash)} > proto-max-bulk-len 512mb: refused`, 'err')
      ctx.log('cli', 'MIGRATE failed: big:h stays on shard1, slot left MIGRATING and IMPORTING', 'err')
    } else {
      ctx.emit({ hops: ['shard1', 'shard4'], color: COLORS.sync, tag: `RESTORE-ASKING ${mb(s.bigHash)}`, back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['app', 'shard1'], color: COLORS.request, tag: 'GET user:1003', back: true, backColor: COLORS.miss, backTag: `waited ${o.blockedMs} ms`, delay: 0.3 })
      ctx.log('shard1', `MIGRATE big:h: ${mb(s.bigHash)} in one payload, both nodes blocked ${o.blockedMs} ms`, 'warn')
    }
  }
  const finish: Step = (ctx) => {
    if (o.refused) {
      ctx.emit({ hops: ['app', 'shard1'], color: COLORS.request, tag: 'GET user:1004', back: true, backColor: COLORS.miss, backTag: '-ASK, still' })
      ctx.log('cli', `clusterManagerMoveSlot failed; ${o.slotsMoved} of ${VKRESHARD_SLOTS} slots moved`, 'err')
      ctx.log('cli', 'resume or roll back by hand: valkey-cli --cluster fix', 'warn')
      return
    }
    ctx.emit({ hops: ['cli', 'shard4'], color: COLORS.request, tag: o.legacy ? 'SETSLOT 0 NODE shard4' : 'GETSLOTMIGRATIONS', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['app', 'shard1'], color: COLORS.request, tag: 'GET user:1004', back: true, backColor: COLORS.miss, backTag: '-MOVED 0 shard4', delay: 0.4 })
    ctx.emit({ hops: ['app', 'shard4'], color: COLORS.request, tag: 'GET user:1004', back: true, backColor: COLORS.hit, delay: 0.9 })
    ctx.log('app', `${o.handovers} ownership changes; each one can send clients a MOVED and a slot map refresh`, 'info')
    ctx.log('cli', o.legacy ? `about ${o.waitS} s spent waiting on ${o.roundTrips} round trips` : '3 jobs finished; shard4 owns its 4096 slots', 'ok')
  }
  return [start, move, clients, big, finish, () => {}]
}

/** One step of the rebalance per cycle, then a pause before it repeats. */
export function vkreshardCycle(round: number, ctx: SimContext) {
  const steps = vkreshardSteps(vkreshardParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkreshardStats(ctx: SimContext): Stat[] {
  const s = vkreshardParams(ctx.params)
  const o = vkreshardOutcome(s)
  return [
    { node: 'cli', label: 'Round trips in the move', value: String(o.roundTrips), num: o.roundTrips, tone: o.legacy ? 'bad' : 'good' },
    { node: 'cli', label: 'Waiting on round trips', value: `${o.waitS} s`, num: o.waitS, tone: o.waitS >= 30 ? 'bad' : 'neutral' },
    { node: 'app', label: 'Redirects clients get', value: o.redirect, tone: o.legacy ? 'neutral' : 'good' },
    { node: 'app', label: 'MGET on a moving slot', value: o.mget, tone: o.legacy ? 'bad' : 'good' },
    { node: 'app', label: 'Ownership changes', value: String(o.handovers), num: o.handovers },
    { node: 'shard1', label: 'Largest MIGRATE payload', value: o.legacy ? mb(o.payloadMb) : 'none', num: o.payloadMb, tone: o.refused ? 'bad' : 'neutral' },
    { node: 'shard1', label: 'Both nodes blocked for', value: `${o.blockedMs} ms`, num: o.blockedMs, tone: o.blockedMs >= 100 ? 'bad' : 'neutral' },
    { node: 'shard4', label: 'Slots on shard 4', value: String(o.slotsMoved), num: o.slotsMoved, tone: o.refused ? 'bad' : 'good', failure: o.refused ? 'A slot is stuck in MIGRATING' : undefined },
    { node: 'shard23', label: 'Big hash sent as', value: o.bigHashCommands },
  ]
}

export function vkreshardConfig(ctx: SimContext): ConfigFile[] {
  const s = vkreshardParams(ctx.params)
  const o = vkreshardOutcome(s)
  return [
    {
      node: 'cli',
      path: 'operator shell',
      text: o.legacy
        ? [
            'valkey-cli --cluster rebalance shard1:6379 \\',
            '  --cluster-use-empty-primaries \\',
            `  --cluster-pipeline ${s.pipeline}   # keys per GETKEYSINSLOT and MIGRATE, default 10`,
            `# per slot: 2 + 3 x ceil(160 / ${s.pipeline}) + 2 = ${o.perSlot} round trips`,
          ].join('\n')
        : [
            'valkey-cli --cluster rebalance shard1:6379 \\',
            '  --cluster-use-empty-primaries \\',
            '  --cluster-use-atomic-slot-migration',
            '# sends, per source: CLUSTER MIGRATESLOTS SLOTSRANGE a b NODE <shard4-id>',
          ].join('\n'),
    },
    {
      node: 'shard4',
      path: 'valkey.conf (defaults)',
      text: [
        'proto-max-bulk-len 512mb   # longest bulk string a client may send',
        'cluster-manual-failover-timeout 5000   # also bounds MIGRATESLOTS finalization',
        'slot-migration-max-failover-repl-bytes 0',
        'cluster-slot-migration-log-max-len 1000',
      ].join('\n'),
    },
    {
      node: 'shard1',
      path: 'this example',
      text: [
        `${VKRESHARD_SLOTS} slots move (3 to 4 shards), ${VKRESHARD_KEYS_PER_SLOT} keys of ${VKRESHARD_KEY_KB} KB each`,
        `round trip ${VKRESHARD_RTT_MS} ms; DUMP + transfer + RESTORE at ${VKRESHARD_MB_PER_S} MB/s`,
        s.bigHash > 0 ? `big:h, a ${s.bigHash} MB hash, alone in the last slot to move` : 'no big key',
      ].join('\n'),
    },
  ]
}
