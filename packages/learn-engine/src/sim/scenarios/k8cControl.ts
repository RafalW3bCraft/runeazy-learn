import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A control plane per customer: each cluster's own etcd, its space quota, compaction, defragmentation ──
//
// etcd v3.6 docs, as read 2026-12-07:
// - Maintenance (etcd.io/docs/v3.6/op-guide/maintenance): "If the keyspace's backend database for any member exceeds
//   the space quota, etcd raises a cluster-wide alarm that puts the cluster into a maintenance mode which only accepts
//   key reads and deletes. Only after freeing enough space in the keyspace and defragmenting the backend database,
//   along with clearing the space quota alarm can the cluster resume normal operation." Writes fail with
//   "etcdserver: mvcc: database space exceeded"; `etcdctl alarm list` shows alarm:NOSPACE. Compaction drops
//   superseded revisions; the freed space "is available for use by etcd but unavailable to the host filesystem";
//   defragmentation releases it, is issued per member, and "blocks the system from reading and writing data while
//   rebuilding its states". Recovery: etcdctl compact, etcdctl defrag, etcdctl alarm disarm.
// - System limits (dev-guide/limit) and FAQ: the default storage size limit is 2 GiB (--quota-backend-bytes);
//   8 GiB is a suggested maximum and etcd warns at startup above it. Quorum is (n/2)+1: 3 members tolerate 1 failure.
// - Source, etcd release-3.6 server/storage/quota.go: BackendQuota.Available is be.Size() + cost < maxBackendBytes,
//   and backend.go documents Size() as the size "physically allocated" (free pages included), SizeInUse() as the
//   size logically in use. So the quota is checked against the whole file, not the live data.
// Kubernetes docs (v1.37): kube-apiserver --etcd-compaction-interval, default 5m0s, sends compaction requests;
// "Operating etcd clusters for Kubernetes" recommends regular defragmentation, as infrequently as possible.
// Gardener (gardener/gardener master at 3bb9a8c, 2026-12-07): every shoot gets its own etcd-main and etcd-events in
// its namespace on the seed, managed by etcd-druid; pkg/component/etcd/etcd/etcd.go sets Quota 8Gi and the alerts
// KubeEtcd3<Role>DbSizeLimitApproaching (DB size / quota > 0.8 for 15m, warning) and ...DbSizeLimitCrossed
// (> 0.95 for 5m, critical); botanist/etcd.go gives 3 replicas for an HA control plane, else 1, and a daily
// defragmentation schedule inside the shoot's maintenance window. gardener/etcd-backup-restore (master)
// pkg/etcdutil/etcdutil.go defragments the followers one at a time, then the leader, only when every member is
// healthy, and skips a scheduled run when the DB is 3 GiB or less and free space is 1 GiB or less (the default
// freespace-threshold in pkg/types/defragmentation.go).
//
// The example: one customer's shoot with an HA control plane, three etcd-main members (etcd-main-0 the leader). The
// cluster's live objects take 1 GiB. A customer job then writes a burst of objects (B GiB) and deletes them again;
// kube-apiserver's 5 minute compaction drops the old revisions.
// Simplifications, all this example's: the 1 GiB of live data and the burst sizes; sizes in whole GiB with no Raft log,
// snapshot or page overhead; the file grows exactly by what is written and compaction frees exactly what was deleted;
// the burst is written before any compaction, so the file's peak is live data + burst; when the quota is reached the
// rest of the burst is refused; the alert is shown for the peak, taking it to last long enough for its "for" window;
// defragmentation shrinks each file to exactly the data in use, and its duration is not modelled; the nightly
// defragmentation is shown as a rule, not run in the stage; etcd-events and backups are not modelled.

export interface K8sctlSetup { burst: number; quota: number; defrag: boolean }

/** This example's: the customer cluster's live objects, in GiB. */
export const K8SCTL_LIVE = 1
export const K8SCTL_MEMBERS = 3
export const K8SCTL_QUORUM = Math.floor(K8SCTL_MEMBERS / 2) + 1
/** etcd's default quota and its suggested maximum, in GiB (dev-guide/limit, quota.go). */
export const K8SCTL_DEFAULT_QUOTA = 2
export const K8SCTL_MAX_QUOTA = 8
/** Gardener's alert thresholds, as a share of the quota (etcd.go). */
export const K8SCTL_APPROACHING = 80
export const K8SCTL_CROSSED = 95
/** etcd-backup-restore skips a scheduled defrag at or below these, in GiB (etcdutil.go, defragmentation.go). */
export const K8SCTL_DEFRAG_DB = 3
export const K8SCTL_DEFRAG_FREE = 1

export function k8sctlParams(params: Params): K8sctlSetup {
  return {
    burst: Number(p(params, 'burst', 5)),
    quota: Number(p(params, 'quota', 8)),
    defrag: p(params, 'defrag', false) === true,
  }
}

export function k8sctlOutcome(s: K8sctlSetup) {
  const demand = K8SCTL_LIVE + s.burst
  // quota.go: a write is accepted only while the allocated size plus its cost stays below the quota.
  const alarm = demand >= s.quota
  const stored = alarm ? Math.max(0, s.quota - K8SCTL_LIVE) : s.burst
  const refused = s.burst - stored
  const peak = alarm ? s.quota : demand
  const peakPct = Math.round((peak / s.quota) * 100)
  const alert = peakPct > K8SCTL_CROSSED ? 'DbSizeLimitCrossed' : peakPct > K8SCTL_APPROACHING ? 'DbSizeLimitApproaching' : 'none'
  // The job deletes its objects (deletes are allowed even under the alarm) and kube-apiserver compacts.
  const inUse = K8SCTL_LIVE
  // Compaction frees pages inside the file; only defragmentation gives them back.
  const db = s.defrag ? inUse : peak
  const free = db - inUse
  const pct = Math.round((db / s.quota) * 100)
  const alarmNow = alarm && !s.defrag
  const nightly = s.defrag ? 'not needed: done by hand'
    : alarmNow ? 'would not disarm the alarm'
    : db > K8SCTL_DEFRAG_DB || free > K8SCTL_DEFRAG_FREE ? 'runs in the window'
    : 'skipped: small, little free'
  return {
    ...s,
    demand,
    alarm,
    stored,
    refused,
    peak,
    peakPct,
    alert,
    inUse,
    db,
    free,
    pct,
    alarmNow,
    writes: alarmNow ? 'refused: NOSPACE' : 'accepted',
    alarmState: !alarm ? 'none' : alarmNow ? 'NOSPACE raised' : 'NOSPACE, now disarmed',
    serving: s.defrag ? `${K8SCTL_MEMBERS - 1} of ${K8SCTL_MEMBERS} while one defrags` : `${K8SCTL_MEMBERS} of ${K8SCTL_MEMBERS}`,
    quorumKept: K8SCTL_MEMBERS - 1 >= K8SCTL_QUORUM,
    nightly,
    overMax: s.quota > K8SCTL_MAX_QUOTA,
  }
}

type Step = (ctx: SimContext) => void

function k8sctlSteps(s: K8sctlSetup): Step[] {
  const o = k8sctlOutcome(s)
  const normal: Step = (ctx) => {
    ctx.emit({ hops: ['job', 'api'], color: COLORS.request, tag: 'create ConfigMap', back: true, backColor: COLORS.hit, backTag: '201 Created' })
    ctx.emit({ hops: ['api', 'm0'], color: COLORS.request, tag: 'Txn put', delay: 0.3 })
    ctx.emit({ hops: ['m0', 'm1'], color: COLORS.sync, tag: 'raft append', delay: 0.6 })
    ctx.emit({ hops: ['m0', 'm2'], color: COLORS.sync, tag: 'raft append', delay: 0.6 })
    ctx.log('m0', `etcd-main: ${K8SCTL_MEMBERS} members, a write needs ${K8SCTL_QUORUM}; live data ${K8SCTL_LIVE} GiB, quota ${s.quota} GiB`, 'info')
    if (o.overMax) ctx.log('m0', `quota above the suggested maximum of ${K8SCTL_MAX_QUOTA} GiB: etcd warns at startup`, 'warn')
  }
  const burst: Step = (ctx) => {
    if (s.burst === 0) {
      ctx.emit({ hops: ['job', 'api'], color: COLORS.request, tag: 'create ConfigMap', back: true, backColor: COLORS.hit, backTag: '201 Created' })
      ctx.log('job', 'no burst: the job writes nothing extra', 'info')
      return
    }
    ctx.emit({ hops: ['job', 'api'], color: COLORS.request, tag: `burst: ${s.burst} GiB of objects`, delay: 0 })
    ctx.emit({ hops: ['api', 'm0'], color: COLORS.request, tag: 'Txn put', delay: 0.3, ...(o.alarm ? { dropAt: 1, dropTag: 'database space exceeded' } : {}) })
    ctx.log('job', `the job writes ${s.burst} GiB of objects`, 'info')
    if (o.alarm) {
      ctx.log('m0', `the file reaches the ${s.quota} GiB quota: alarm:NOSPACE, cluster-wide`, 'err')
      ctx.log('api', 'etcdserver: mvcc: database space exceeded', 'err')
      ctx.log('job', `${o.stored} GiB stored, ${o.refused} GiB refused`, 'err')
    } else {
      ctx.log('m0', `the file grows to ${o.peak} GiB, ${o.peakPct}% of the quota`, o.alert === 'none' ? 'info' : 'warn')
    }
    if (o.alert !== 'none') ctx.log('m0', `alert KubeEtcd3Main${o.alert}`, o.alert === 'DbSizeLimitCrossed' ? 'err' : 'warn')
  }
  const cleanup: Step = (ctx) => {
    ctx.emit({ hops: ['job', 'api'], color: COLORS.request, tag: 'delete objects', back: true, backColor: COLORS.hit, backTag: '200 OK' })
    ctx.emit({ hops: ['api', 'm0'], color: COLORS.sync, tag: 'compact (every 5 min)', delay: 0.4 })
    ctx.log('api', 'the job deletes its objects; deletes are allowed even under the alarm', 'info')
    ctx.log('m1', `after compaction: ${o.inUse} GiB in use, ${o.peak - o.inUse} GiB free inside a ${o.peak} GiB file`, 'info')
    if (o.alarm) ctx.log('m2', 'alarm:NOSPACE is still raised: compaction does not clear it', 'err')
  }
  const recover: Step = (ctx) => {
    if (!s.defrag) {
      ctx.emit({ hops: ['job', 'api'], color: COLORS.request, tag: 'create Pod', ...(o.alarmNow ? { dropAt: 1, dropTag: 'database space exceeded' } : { back: true, backColor: COLORS.hit, backTag: '201 Created' }) })
      ctx.log('m1', `the file stays ${o.db} GiB on every member; nightly defrag: ${o.nightly}`, o.alarmNow ? 'warn' : 'info')
      return
    }
    ctx.emit({ hops: ['m1', 'm0'], color: COLORS.sync, tag: 'defrag follower 1', delay: 0 })
    ctx.emit({ hops: ['m2', 'm0'], color: COLORS.sync, tag: 'defrag follower 2', delay: 0.5 })
    ctx.emit({ hops: ['api', 'm0'], color: COLORS.sync, tag: 'defrag leader', delay: 1 })
    ctx.log('m1', `defragment one member at a time: ${o.serving}, still a quorum of ${K8SCTL_QUORUM}`, 'info')
    ctx.log('m0', `every file shrinks to ${o.db} GiB`, 'ok')
    if (o.alarm) {
      ctx.emit({ hops: ['api', 'm2'], color: COLORS.sync, tag: 'alarm disarm', delay: 1.3 })
      ctx.log('m2', 'etcdctl alarm disarm: memberID ... alarm:NOSPACE', 'ok')
    }
  }
  const result: Step = (ctx) => {
    ctx.emit({ hops: ['job', 'api'], color: COLORS.request, tag: 'create Pod', ...(o.alarmNow ? { dropAt: 1, dropTag: 'database space exceeded' } : { back: true, backColor: COLORS.hit, backTag: '201 Created' }) })
    ctx.log('api', `writes ${o.writes}; DB size ${o.db} GiB of ${s.quota} GiB`, o.alarmNow ? 'err' : 'ok')
  }
  return [normal, burst, cleanup, recover, result, () => {}]
}

/** One step of the burst, the cleanup and the recovery per cycle, then a pause before it repeats. */
export function k8sctlCycle(round: number, ctx: SimContext) {
  const steps = k8sctlSteps(k8sctlParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function k8sctlStats(ctx: SimContext): Stat[] {
  const o = k8sctlOutcome(k8sctlParams(ctx.params))
  return [
    { node: 'job', label: 'Burst stored', value: `${o.stored} GiB`, num: o.stored },
    { node: 'job', label: 'Burst refused', value: `${o.refused} GiB`, num: o.refused, tone: o.refused ? 'bad' : 'good' },
    { node: 'api', label: 'API writes now', value: o.writes, tone: o.alarmNow ? 'bad' : 'good', failure: o.alarmNow ? 'etcd NOSPACE alarm: writes refused' : undefined },
    { node: 'api', label: 'Compaction', value: 'every 5 min' },
    { node: 'm0', label: 'DB size', value: `${o.db} GiB`, num: o.db, tone: o.pct > K8SCTL_CROSSED ? 'bad' : o.pct > K8SCTL_APPROACHING ? 'neutral' : 'good' },
    { node: 'm0', label: 'Quota used', value: `${o.pct}%`, num: o.pct, tone: o.pct > K8SCTL_CROSSED ? 'bad' : o.pct > K8SCTL_APPROACHING ? 'neutral' : 'good' },
    { node: 'm0', label: 'Quota alert at peak', value: o.alert, tone: o.alert === 'none' ? 'good' : o.alert === 'DbSizeLimitCrossed' ? 'bad' : 'neutral' },
    { node: 'm1', label: 'In use', value: `${o.inUse} GiB`, num: o.inUse },
    { node: 'm1', label: 'Free inside the file', value: `${o.free} GiB`, num: o.free, tone: o.free ? 'neutral' : 'good' },
    { node: 'm1', label: 'Nightly defrag', value: o.nightly, tone: o.alarmNow ? 'bad' : 'neutral' },
    { node: 'm2', label: 'Alarm', value: o.alarmState, tone: o.alarmNow ? 'bad' : o.alarm ? 'neutral' : 'good' },
    { node: 'm2', label: 'Members serving', value: o.serving, tone: o.quorumKept ? 'good' : 'bad' },
  ]
}

export function k8sctlConfig(ctx: SimContext): ConfigFile[] {
  const s = k8sctlParams(ctx.params)
  const o = k8sctlOutcome(s)
  return [{
    node: 'm0',
    path: 'Etcd etcd-main (etcd-druid)',
    text: [
      'spec:',
      `  replicas: ${K8SCTL_MEMBERS}`,
      '  etcd:',
      `    quota: ${s.quota}Gi`,
      '    # a time in the maintenance window, every day',
      '    defragmentationSchedule: "17 3 * * *"',
      '# kube-apiserver --etcd-compaction-interval=5m0s',
    ].join('\n'),
  }, {
    node: 'm2',
    path: 'recovery (etcd maintenance guide)',
    text: [
      'etcdctl alarm list',
      'etcdctl compact $rev',
      'etcdctl defrag      # one member at a time',
      'etcdctl alarm disarm',
      '',
      `this example: live ${K8SCTL_LIVE} GiB, burst ${s.burst} GiB, quota ${s.quota} GiB`,
      `peak ${o.peak} GiB (${o.peakPct}%), ${o.alarm ? 'NOSPACE' : 'no alarm'}, now ${o.db} GiB`,
    ].join('\n'),
  }]
}
