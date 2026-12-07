import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Copy-on-write volume snapshots: schedule, retention and a frozen guest file system ──
//
// Ceph (Squid docs, "Snapshots", docs.ceph.com/en/squid/rbd/rbd-snapshot): a snapshot is a read-only logical copy of
// an image at a point in time, made with `rbd snap create pool/image@snap`. "Because RBD is unaware of any file
// system within an image (volume), snapshots are merely crash-consistent unless they are coordinated within the
// mounting (attaching) operating system"; snapshots taken without write quiescing "could need an fsck pass before
// they are mounted again"; fsfreeze quiesces I/O, and for virtual machines qemu-guest-agent can freeze file systems
// automatically. Deleting a snapshot does not free capacity at once: OSDs trim it asynchronously ("snaptrim").
// Ceph developer docs ("Snaps", OSD internals): when the OSD services a write and a snapshot has been taken since the
// object's last clone, it first creates a clone for reads of that snapshot, then applies the write; a clone is
// removed when all of its snapshots have been removed. rbd(8): images are striped over objects of 4 MB by default.
// OpenZFS zfsconcepts(7): snapshots initially consume no additional space, and consume more as the active data
// changes. QEMU guest agent protocol: guest-fsfreeze-freeze syncs and freezes all freezable local guest file systems;
// guest-fsfreeze-thaw unfreezes them. fsfreeze(8): while frozen, new writes block, and dirty data, metadata and log
// information are written to disk. libvirt virsh: domfsfreeze / domfsthaw are for storage snapshots libvirt does not
// drive itself, such as RBD.
//
// The story, all this example's: one 200 GiB volume holds a database whose hot data is 20 GiB; the database rewrites
// 4 GiB of distinct hot blocks every hour, cycling through the hot data, and never touches the cold 180 GiB. A
// scheduler takes a snapshot every 1, 6 or 24 hours and deletes the ones older than the retention.
// Simplifications: space is counted in GiB of changed data, not in 4 MB RADOS objects (a small write to an object
// clones the whole object's range, which this example ignores); each snapshot holds exactly the hot blocks rewritten
// in the interval after it, at most the 20 GiB of hot data; the count is taken just before the next snapshot, with
// the retention full; replication of the pool (several copies of each byte) and snaptrim delay are not counted; the
// freeze is taken to succeed and its pause is not timed; "consistent" means the file system mounts without fsck, not
// that every application's own files agree (that needs the agent's fsfreeze hook or the application's own backup).

export interface CbsnapSetup { every: number; days: number; freeze: boolean }

/** This example's workload. */
export const CBSNAP_VOLUME_GIB = 200
export const CBSNAP_HOT_GIB = 20
export const CBSNAP_RATE_GIB_H = 4

export function cbsnapParams(params: Params): CbsnapSetup {
  const every = Number(p(params, 'every', '6'))
  return {
    every: every === 1 || every === 24 ? every : 6,
    days: Math.max(1, Math.min(7, Number(p(params, 'days', 1)))),
    freeze: Boolean(p(params, 'freeze', false)),
  }
}

export function cbsnapOutcome(s: CbsnapSetup) {
  const windowH = s.days * 24
  const kept = windowH / s.every
  // The first write to a block after a snapshot copies it once; later writes before the next snapshot do not.
  const perSnap = Math.min(CBSNAP_RATE_GIB_H * s.every, CBSNAP_HOT_GIB)
  const held = kept * perSnap
  return {
    ...s,
    windowH,
    kept,
    perSnap,
    held,
    heldVsVolume: Math.round((held / CBSNAP_VOLUME_GIB) * 100),
    rollbackLossH: s.every,
    consistent: s.freeze ? kept : 0,
    mount: s.freeze ? 'clean mount' : 'may need fsck',
  }
}

const everyName = (h: number) => (h === 1 ? 'every hour' : h === 24 ? 'daily' : `every ${h} hours`)

type Step = (ctx: SimContext) => void

function cbsnapSteps(s: CbsnapSetup): Step[] {
  const o = cbsnapOutcome(s)
  const writes: Step = (ctx) => {
    ctx.emit({ hops: ['vm', 'volume'], color: COLORS.request, tag: 'write hot block', back: true, backColor: COLORS.hit, backTag: 'ack' })
    ctx.emit({ hops: ['vm', 'volume'], color: COLORS.request, tag: 'write hot block', delay: 0.4 })
    ctx.log('vm', `the database rewrites ${CBSNAP_RATE_GIB_H} GiB of its ${CBSNAP_HOT_GIB} GiB hot data an hour`, 'info')
  }
  const take: Step = (ctx) => {
    if (s.freeze) {
      ctx.emit({ hops: ['sched', 'vm'], color: COLORS.request, tag: 'guest-fsfreeze-freeze', back: true, backColor: COLORS.hit, backTag: 'frozen' })
      ctx.log('vm', 'qemu-ga: sync, then freeze: new writes block until thaw', 'info')
    } else {
      ctx.emit({ hops: ['vm', 'volume'], color: COLORS.request, tag: 'write in flight', delay: 0.2 })
      ctx.log('vm', 'no freeze: the guest keeps writing while the snapshot is taken', 'warn')
    }
    ctx.emit({ hops: ['sched', 'volume'], color: COLORS.request, tag: 'rbd snap create', back: true, backColor: COLORS.hit, backTag: 'snapshot taken', delay: 0.5 })
    if (s.freeze) ctx.emit({ hops: ['sched', 'vm'], color: COLORS.request, tag: 'guest-fsfreeze-thaw', delay: 1.1 })
    ctx.log('sched', `rbd snap create volumes/db@${everyName(s.every).replace(/ /g, '-')}: no data copied yet`, 'ok')
  }
  const cow: Step = (ctx) => {
    ctx.emit({ hops: ['vm', 'volume'], color: COLORS.request, tag: 'first write after snap' })
    ctx.emit({ hops: ['volume', 'snaps'], color: COLORS.sync, tag: 'old version cloned', delay: 0.4 })
    ctx.emit({ hops: ['vm', 'volume'], color: COLORS.request, tag: 'same block again', delay: 0.9, back: true, backColor: COLORS.hit, backTag: 'no copy' })
    ctx.log('volume', 'first write to an object since the snapshot: the OSD clones it, then writes', 'info')
    ctx.log('snaps', `each snapshot ends up holding ${o.perSnap} GiB: ${CBSNAP_RATE_GIB_H} GiB an hour for ${s.every} h${CBSNAP_RATE_GIB_H * s.every > CBSNAP_HOT_GIB ? `, capped at the ${CBSNAP_HOT_GIB} GiB hot data` : ''}`, 'info')
  }
  const prune: Step = (ctx) => {
    ctx.emit({ hops: ['sched', 'snaps'], color: COLORS.request, tag: 'rbd snap rm oldest', back: true, backColor: COLORS.miss, backTag: 'snaptrim later' })
    ctx.log('sched', `retention ${s.days} day${s.days > 1 ? 's' : ''}: ${o.kept} snapshots kept, the oldest removed`, 'info')
    ctx.log('snaps', `${o.held} GiB held by snapshots, ${o.heldVsVolume}% of the ${CBSNAP_VOLUME_GIB} GiB volume`, o.held > CBSNAP_VOLUME_GIB ? 'warn' : 'info')
  }
  const restore: Step = (ctx) => {
    ctx.emit({ hops: ['snaps', 'restore'], color: COLORS.request, tag: 'rbd clone snapshot', back: true, backColor: s.freeze ? COLORS.hit : COLORS.miss, backTag: s.freeze ? 'mounts clean' : 'fsck first' })
    if (s.freeze) ctx.log('restore', 'clone of a frozen snapshot: the file system mounts clean', 'ok')
    else ctx.log('restore', 'crash-consistent clone: the file system may need an fsck pass before mount', 'warn')
  }
  return [writes, take, cow, prune, restore, () => {}]
}

/** One step of a snapshot's life per cycle, then a pause before it repeats. */
export function cbsnapCycle(round: number, ctx: SimContext) {
  const steps = cbsnapSteps(cbsnapParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function cbsnapStats(ctx: SimContext): Stat[] {
  const s = cbsnapParams(ctx.params)
  const o = cbsnapOutcome(s)
  return [
    { node: 'snaps', label: 'Space held by snapshots', value: `${o.held} GiB`, num: o.held, tone: o.held > CBSNAP_VOLUME_GIB ? 'bad' : 'neutral' },
    { node: 'snaps', label: 'Held per snapshot', value: `${o.perSnap} GiB`, num: o.perSnap },
    { node: 'snaps', label: 'Restore window', value: `${o.windowH} h`, num: o.windowH },
    { node: 'sched', label: 'Snapshots kept', value: String(o.kept), num: o.kept },
    { node: 'sched', label: 'Rollback loss, worst case', value: `${o.rollbackLossH} h`, num: o.rollbackLossH },
    { node: 'volume', label: 'Volume size', value: `${CBSNAP_VOLUME_GIB} GiB`, num: CBSNAP_VOLUME_GIB },
    { node: 'volume', label: 'Hot data', value: `${CBSNAP_HOT_GIB} GiB`, num: CBSNAP_HOT_GIB },
    { node: 'vm', label: 'Hot data rewritten an hour', value: `${CBSNAP_RATE_GIB_H} GiB`, num: CBSNAP_RATE_GIB_H },
    { node: 'vm', label: 'File system at snapshot', value: s.freeze ? 'frozen' : 'live', tone: s.freeze ? 'good' : 'bad' },
    { node: 'restore', label: 'Consistent restore points', value: String(o.consistent), num: o.consistent, tone: o.consistent ? 'good' : 'bad' },
    { node: 'restore', label: 'First mount after restore', value: o.mount, tone: s.freeze ? 'good' : 'bad' },
  ]
}

export function cbsnapConfig(ctx: SimContext): ConfigFile[] {
  const s = cbsnapParams(ctx.params)
  const o = cbsnapOutcome(s)
  return [{
    node: 'sched',
    path: 'snapshot job (this example)',
    text: [
      `schedule: ${everyName(s.every)}`,
      `retention: ${s.days} day${s.days > 1 ? 's' : ''} = ${o.kept} snapshots`,
      s.freeze ? 'virsh domfsfreeze db-vm' : '# no freeze: crash-consistent',
      'rbd snap create volumes/db@<time>',
      s.freeze ? 'virsh domfsthaw db-vm' : '',
      'rbd snap rm volumes/db@<oldest>',
    ].filter(Boolean).join('\n'),
  }, {
    node: 'snaps',
    path: 'space (this example)',
    text: [
      `volume ${CBSNAP_VOLUME_GIB} GiB, hot data ${CBSNAP_HOT_GIB} GiB, rewritten ${CBSNAP_RATE_GIB_H} GiB an hour`,
      `per snapshot: min(${CBSNAP_RATE_GIB_H} x ${s.every}, ${CBSNAP_HOT_GIB}) = ${o.perSnap} GiB`,
      `held: ${o.kept} x ${o.perSnap} = ${o.held} GiB (${o.heldVsVolume}% of the volume)`,
      `restore window ${o.windowH} h, rollback loss up to ${o.rollbackLossH} h`,
    ].join('\n'),
  }]
}
