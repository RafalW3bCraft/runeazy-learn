import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A rolling Valkey upgrade, 8.1 to 9.x, and whether an 8.1 node can still sync for a rollback ──
//
// Valkey docs, Administration ("Upgrading or restarting a Valkey instance without downtime"): with Sentinel or
// Cluster, upgrade one replica after the other, then do a manual failover to promote an upgraded replica, then
// upgrade the last node. CLUSTER FAILOVER (no option): the primary stops processing client queries, the replica waits
// until its replication offset matches, then takes over, so no write is lost; valkey.conf (9.0): the primary pauses
// for at most twice cluster-manual-failover-timeout (5000 ms by default; cluster_legacy.c pauses for
// cluster_mf_timeout * CLUSTER_MF_PAUSE_MULT, 2). A replica that joins needs a full sync, which is always an RDB
// snapshot (Valkey docs, Replication).
// RDB versions (valkey-io/valkey src/rdb.h): RDB 11 is the last open-source Redis RDB version, used by Valkey 7.x and
// 8.x (8.1 writes the magic REDIS0011); Valkey 9.0 jumped to RDB 80 (magic VALKEY080) to avoid Redis's 12 to 79.
// rdb.c: a loader refuses a version newer than its own with "Can't handle RDB format version N" unless
// rdb-version-check is relaxed (default strict, valkey.conf 8.1 and 9.0: "best-effort", "loading is aborted if
// unknown information is encountered", "also applies to replication"). Valkey 9.0 adds RDB_TYPE_HASH_2 (22), a hash
// with field-level expiration (HSETEX, since 9.0); 8.1 knows types up to 21 and aborts with "Unknown RDB encoding
// type 22". replication.c: an 8.1 replica tells its primary REPLCONF version 8.1.x. A 9.0 primary always sends its
// own RDB 80. From 9.1 (replicaRdbVersion, RDB_VERSION_MAP {11, 7.2.0}, {80, 9.0.0}) the primary sends the highest
// version the replica understands, RDB 11 to an 8.x replica that supports EOF-marked (diskless) transfers; a hash with
// field TTLs cannot be written to RDB 11 and the save fails with "Can't store key ... in RDB version 11".
// Amazon ElastiCache (Upgrading engine versions including cross engine upgrades): reads stay available, writes stop
// only during a failover of a few seconds; the only supported downgrade is Valkey 7.2 to Redis OSS 7.1.
//
// The story: a provider upgrades a customer's shard, a primary and one replica on Valkey 8.1, to the chosen 9.x. It
// replaces the replica with a 9.x node, which full-syncs from the 8.1 primary (RDB 11, which every newer version
// loads), fails over to it with CLUSTER FAILOVER, and retires the old primary. To keep a way back it then adds a fresh
// 8.1 node as a replica of the new primary: a rollback standby that a second manual failover could promote.
// Simplifications, all this example's: one shard with one replica; nodes are replaced, never restarted in place, so
// every join is a full sync (a node that stays attached could resync partially, not modelled); the 8.1 standby
// accepts EOF-marked (streamed) transfers, as 8.1 announces with REPLCONF capa eof; 2000 hashes carry field TTLs when the toggle is on, written after the
// switch; the application writes 500 times a second and the team decides to roll back 10 minutes after the switch,
// so restoring the backup taken just before it loses 300000 writes; the replacement of the old primary by a 9.x node
// and the second failover are described, not timed; commands 8.1 does not know arriving in the replication stream
// (which 8.1 logs and ignores under the default propagation-error-behavior ignore) are described, not modelled.

export type UpgradeTarget = '9.0' | '9.1'
export interface VkUpgradeSetup { target: UpgradeTarget; relaxed: boolean; fieldTtl: boolean }

/** cluster-manual-failover-timeout default, ms (valkey.conf). */
export const VKUP_MF_TIMEOUT_MS = 5000
/** CLUSTER_MF_PAUSE_MULT (cluster_legacy.h). */
export const VKUP_PAUSE_MULT = 2
/** This example's: hashes written with field TTLs after the switch. */
export const VKUP_TTL_HASHES = 2000
/** This example's: writes a second, and seconds from the switch to the rollback decision. */
export const VKUP_WRITES_S = 500
export const VKUP_DECIDE_S = 600

export function vkupgradeParams(params: Params): VkUpgradeSetup {
  return {
    target: (p(params, 'target', '9.0') === '9.1' ? '9.1' : '9.0') as UpgradeTarget,
    relaxed: Boolean(p(params, 'relaxed', false)),
    fieldTtl: Boolean(p(params, 'fieldTtl', false)),
  }
}

export type SyncResult = 'loaded' | 'version' | 'type' | 'store'

export function vkupgradeOutcome(s: VkUpgradeSetup) {
  // What the new primary sends an 8.1 replica: 9.0 its own RDB 80, 9.1 the 8.x format, RDB 11.
  const rdbSent = s.target === '9.0' ? 80 : 11
  let sync: SyncResult
  if (s.target === '9.0') sync = !s.relaxed ? 'version' : s.fieldTtl ? 'type' : 'loaded'
  else sync = s.fieldTtl ? 'store' : 'loaded'
  const ok = sync === 'loaded'
  const lost = ok ? 0 : VKUP_WRITES_S * VKUP_DECIDE_S
  const pause = (VKUP_MF_TIMEOUT_MS * VKUP_PAUSE_MULT) / 1000
  const log = {
    loaded: s.target === '9.0' ? 'loaded RDB 80, best effort' : 'loaded RDB 11',
    version: "Can't handle RDB format version 80",
    type: 'Unknown RDB encoding type 22',
    store: "Can't store key in RDB version 11",
  }[sync]
  const syncLabel = {
    loaded: s.target === '9.0' ? 'loaded, best effort' : 'loaded',
    version: 'failed: RDB 80 refused',
    type: 'failed: unknown type 22',
    store: 'failed: primary refused',
  }[sync]
  return {
    target: s.target,
    rdbSent,
    forwardRdb: 11,
    sync,
    ok,
    inSync: ok ? 1 : 0,
    lost,
    pause,
    ttlHashes: s.fieldTtl ? VKUP_TTL_HASHES : 0,
    log,
    syncLabel,
    rollback: ok ? 'fail back, no loss' : 'restore the backup',
  }
}

type Step = (ctx: SimContext) => void

function vkupgradeSteps(s: VkUpgradeSetup): Step[] {
  const o = vkupgradeOutcome(s)
  const v = `Valkey ${s.target}`
  const running: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'old'], color: COLORS.request, tag: 'SET, HSET', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['old', 'new'], color: COLORS.sync, tag: 'replication stream', delay: 0.4 })
    ctx.log('old', 'Valkey 8.1 primary; its RDB snapshots are RDB 11 (REDIS0011)', 'info')
    ctx.log('ctl', `upgrade requested: 8.1 to ${s.target}; order: replica, failover, old primary`, 'info')
  }
  const replica: Step = (ctx) => {
    ctx.emit({ hops: ['ctl', 'new'], color: COLORS.request, tag: `start ${v} node` })
    ctx.emit({ hops: ['new', 'old'], color: COLORS.request, tag: 'PSYNC ? -1', back: true, backColor: COLORS.sync, backTag: 'RDB 11 snapshot', delay: 0.4 })
    ctx.log('new', `${v} replaces the replica: full sync from the 8.1 primary`, 'info')
    ctx.log('new', 'PRIMARY <-> REPLICA sync: Loading DB in memory (RDB 11)', 'ok')
  }
  const failover: Step = (ctx) => {
    ctx.emit({ hops: ['ctl', 'new'], color: COLORS.request, tag: 'CLUSTER FAILOVER' })
    ctx.emit({ hops: ['app', 'old'], color: COLORS.request, tag: 'SET', back: true, backColor: COLORS.miss, backTag: 'paused', delay: 0.3 })
    ctx.emit({ hops: ['app', 'new'], color: COLORS.request, tag: 'SET', back: true, backColor: COLORS.hit, delay: 1 })
    ctx.log('old', `manual failover: clients paused, at most ${o.pause} s`, 'warn')
    ctx.log('new', 'offsets match: failover, I am the primary now', 'ok')
    ctx.log('ctl', 'old 8.1 primary retired; a 9.x node replaces it', 'info')
  }
  const standby: Step = (ctx) => {
    ctx.emit({ hops: ['ctl', 'rb'], color: COLORS.request, tag: 'start 8.1 standby' })
    ctx.emit({ hops: ['rb', 'new'], color: COLORS.request, tag: 'REPLCONF version 8.1', delay: 0.3 })
    if (s.fieldTtl) ctx.log('app', `${VKUP_TTL_HASHES} hashes written with HSETEX ... EX since the switch`, 'info')
    ctx.log('rb', 'fresh 8.1 node joins as a replica of the new primary: full sync', 'info')
  }
  const transfer: Step = (ctx) => {
    if (o.sync === 'store') {
      ctx.emit({ hops: ['new', 'rb'], color: COLORS.error, tag: 'RDB 11, aborted', dropAt: 1, dropTag: 'key refused' })
      ctx.log('new', "Can't store key 'session:...' (db 0) in RDB version 11", 'err')
      ctx.log('rb', 'no snapshot received: sync fails, link stays down', 'err')
    } else if (o.ok) {
      ctx.emit({ hops: ['new', 'rb'], color: COLORS.sync, tag: `RDB ${o.rdbSent} snapshot` })
      ctx.log('rb', `PRIMARY <-> REPLICA sync: ${o.log}`, 'ok')
      ctx.log('rb', 'standby in sync: a manual failover back to 8.1 loses nothing', 'ok')
    } else {
      ctx.emit({ hops: ['new', 'rb'], color: COLORS.error, tag: `RDB ${o.rdbSent} snapshot`, dropAt: 1, dropTag: 'load fails' })
      ctx.log('rb', o.log, 'err')
      ctx.log('rb', 'Failed trying to load the PRIMARY synchronization DB from disk', 'err')
      ctx.log('rb', 'Discarding the half-loaded data', 'warn')
    }
  }
  const result: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'new'], color: COLORS.request, tag: 'SET', back: true, backColor: COLORS.hit })
    if (o.ok) {
      ctx.emit({ hops: ['new', 'rb'], color: COLORS.sync, tag: 'replication stream', delay: 0.4 })
      ctx.log('ctl', 'rollback: CLUSTER FAILOVER to the 8.1 standby', 'ok')
    } else {
      ctx.log('ctl', 'rollback: only by restoring the pre-upgrade backup to 8.1', 'err')
      ctx.log('app', `${o.lost} writes since the switch would be lost`, 'err')
    }
  }
  return [running, replica, failover, standby, transfer, result, () => {}]
}

/** One step of the upgrade per cycle, then a pause before it repeats. */
export function vkupgradeCycle(round: number, ctx: SimContext) {
  const steps = vkupgradeSteps(vkupgradeParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkupgradeStats(ctx: SimContext): Stat[] {
  const s = vkupgradeParams(ctx.params)
  const o = vkupgradeOutcome(s)
  return [
    { node: 'app', label: 'Writes lost on rollback', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good' },
    { node: 'app', label: 'Write pause, worst case', value: `${o.pause} s`, num: o.pause, tone: 'neutral' },
    { node: 'ctl', label: 'Rollback to 8.1', value: o.rollback, tone: o.ok ? 'good' : 'bad', failure: o.ok ? undefined : 'No 8.1 copy in sync' },
    { node: 'old', label: 'Snapshot sent to 9.x', value: `RDB ${o.forwardRdb}`, num: o.forwardRdb, tone: 'good' },
    { node: 'new', label: 'RDB version sent', value: String(o.rdbSent), num: o.rdbSent, tone: o.rdbSent === 11 ? 'good' : 'neutral' },
    { node: 'new', label: 'Hashes with field TTLs', value: String(o.ttlHashes), num: o.ttlHashes, tone: o.ttlHashes ? 'bad' : 'neutral' },
    { node: 'rb', label: '8.1 full sync', value: o.syncLabel, tone: o.ok ? 'good' : 'bad' },
    { node: 'rb', label: '8.1 copies in sync', value: String(o.inSync), num: o.inSync, tone: o.ok ? 'good' : 'bad' },
  ]
}

export function vkupgradeConfig(ctx: SimContext): ConfigFile[] {
  const s = vkupgradeParams(ctx.params)
  const o = vkupgradeOutcome(s)
  return [
    {
      node: 'rb',
      path: 'valkey.conf (8.1 rollback standby)',
      text: [
        `rdb-version-check ${s.relaxed ? 'relaxed' : 'strict'}${s.relaxed ? '   # best effort: newer RDB accepted' : '   # the default'}`,
        'propagation-error-behavior ignore   # the default',
        'cluster-enabled yes',
        `# full sync from the ${s.target} primary: ${o.log}`,
      ].join('\n'),
    },
    {
      node: 'new',
      path: `Valkey ${s.target} primary`,
      text: [
        `RDB_VERSION 80   # magic VALKEY080`,
        s.target === '9.1' ? 'replicaRdbVersion: REPLCONF version 8.1.x -> RDB 11' : 'every replica gets RDB 80',
        'cluster-manual-failover-timeout 5000   # pause at most 2 x',
        `# hashes with field TTLs (HSETEX ... EX): ${o.ttlHashes}`,
      ].join('\n'),
    },
    {
      node: 'app',
      path: 'this example',
      text: [
        `${VKUP_WRITES_S} writes/s; rollback decided ${VKUP_DECIDE_S / 60} min after the switch`,
        `backup taken just before the switch: restoring it loses ${VKUP_WRITES_S * VKUP_DECIDE_S} writes`,
        `rollback now: ${o.rollback}`,
      ].join('\n'),
    },
  ]
}
