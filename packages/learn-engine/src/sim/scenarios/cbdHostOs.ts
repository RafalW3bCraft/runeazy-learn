import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── An image-based host OS: two /usr partitions, a one-try boot of the new one, and GRUB's fallback ──
//
// Flatcar Container Linux disk layout (flatcar.org/docs/latest/devguide/sdk-disk-partitions): USR-A and USR-B are two
// interchangeable active/passive partitions, one mounted read-only at /usr; each carries the GPT attributes priority,
// tries and successful; after an update Flatcar re-configures the priority attribute so the bootloader boots the
// passive, newly updated partition; the stateful ROOT partition is not touched by the update process.
// Flatcar, Performing manual rollbacks (flatcar.org/docs/latest/diagnostics/manual-rollbacks): after a download the
// new partition reads priority=2 tries=1 successful=0 ("one try to successfully boot"); GRUB looks at priority, tries
// and successful to pick the partition; GRUB rolls back automatically "if update-engine had no chance to mark the
// version as successful", which it does once the new version has kept running for around two minutes (the update
// strategies page says about 1 minute); to cover important systemd services, make them a requirement of
// update-engine.service, but "update-engine will still try to update which can cause a loop with disruptions due to
// the reboots"; SERVER=disabled in /etc/flatcar/update.conf stops automatic updates; manual rollback is
// cgpt prioritize on the passive partition (and cgpt add -T 1 if it never booted successfully).
// Flatcar, Update and reboot strategies (flatcar.org/docs/latest/updates-releases/releases/update-strategies): the
// default reboot strategy reboots with a delay of 5 minutes once the update is on the passive partition; a machine
// checks in about 10 minutes after boot and roughly every hour after that.
// systemd.unit(5) (systemd 262): with Requires= and After= on a unit that fails to activate, this unit is not
// started; FailureAction=reboot reboots when the unit enters a failed state.
// Bottlerocket (signpost README): the same Chrome OS GPT bits; upgrade-to-inactive allows the new partition set one
// boot attempt before automatically rolling back; workload failures need a manual signpost rollback-to-inactive.
//
// The story: one host runs the old release from USR-A. At t = 0 the update server offers a new release, which
// update-engine writes to USR-B. The new release is good, never boots, or boots but breaks containerd.
// Simplifications, all this example's: the host checks at t = 0 and writes the update at once (no download time);
// boots take no time; a release that does not boot, and a containerd failure with FailureAction=reboot, reboot the
// host at once; update-engine marks the boot successful at exactly 2 minutes; after a boot of the old release the next
// check is at 10 minutes and finds the same release again; "pause" means an operator stops the update server offering
// the release as soon as a host has rolled back; the count covers the first 120 minutes. Locksmith's etcd lock,
// reboot windows, waves and the hourly re-checks are described, not modelled.

export type CbhostosImage = 'good' | 'noboot' | 'brokenrt'
export type CbhostosSuccess = 'engine' | 'containerd'
export interface CbhostosSetup { image: CbhostosImage; success: CbhostosSuccess; pause: boolean }

/** Flatcar's default reboot strategy waits 5 minutes after the update is written. */
export const CBHOSTOS_REBOOT_DELAY = 5
/** A Flatcar machine checks in about 10 minutes after boot. */
export const CBHOSTOS_FIRST_CHECK = 10
/** update-engine marks the booted partition successful after around two minutes. */
export const CBHOSTOS_MARK_AFTER = 2
/** This example's: the minutes counted. */
export const CBHOSTOS_WINDOW = 120

export function cbhostosParams(params: Params): CbhostosSetup {
  const image = String(p(params, 'image', 'good'))
  const success = String(p(params, 'success', 'engine'))
  const pause: unknown = p(params, 'pause', false)
  return {
    image: (image === 'noboot' || image === 'brokenrt' ? image : 'good') as CbhostosImage,
    success: (success === 'containerd' ? 'containerd' : 'engine') as CbhostosSuccess,
    pause: pause === true || pause === 'true',
  }
}

export function cbhostosOutcome(s: CbhostosSetup) {
  // Does a boot of the new release end with update-engine marking it successful?
  const bootsAtAll = s.image !== 'noboot'
  const containersOnNew = s.image === 'good'
  const marked = bootsAtAll && (s.image === 'good' || s.success === 'engine')
  // Without a mark, the boot ends in a reboot and GRUB falls back to USR-A (tries=0, successful=0 on USR-B).
  const rollsBack = !marked
  let installs = 0
  let reboots = 0
  let rollbacks = 0
  const timeline: { at: number; what: string }[] = []
  let at = 0
  while (at < CBHOSTOS_WINDOW) {
    installs++
    timeline.push({ at, what: 'update-engine writes the new release to USR-B' })
    const reboot = at + CBHOSTOS_REBOOT_DELAY
    if (reboot >= CBHOSTOS_WINDOW) break
    reboots++
    timeline.push({ at: reboot, what: 'reboot into USR-B, tries 1 to 0' })
    if (!rollsBack) break
    reboots++
    rollbacks++
    timeline.push({ at: reboot, what: 'boot fails, reboot: GRUB falls back to USR-A' })
    if (s.pause) break
    at = reboot + CBHOSTOS_FIRST_CHECK
  }
  const onNew = !rollsBack && reboots > 0
  const containers = onNew ? containersOnNew : true
  return {
    ...s,
    bootsAtAll,
    marked,
    rollsBack,
    installs,
    reboots,
    rollbacks,
    onNew,
    containers,
    loopMinutes: CBHOSTOS_REBOOT_DELAY + CBHOSTOS_FIRST_CHECK,
    markedAt: marked ? CBHOSTOS_REBOOT_DELAY + CBHOSTOS_MARK_AFTER : null,
    usrB: onNew ? 'prio 2, tries 0, successful 1' : 'prio 2, tries 0, successful 0',
    usrA: 'prio 1, tries 0, successful 1',
    timeline,
  }
}

const imageName: Record<CbhostosImage, string> = { good: 'a good release', noboot: 'a release that does not boot', brokenrt: 'a release that breaks containerd' }

type Step = (ctx: SimContext) => void

function cbhostosSteps(s: CbhostosSetup): Step[] {
  const o = cbhostosOutcome(s)
  const offer: Step = (ctx) => {
    ctx.emit({ hops: ['engine', 'server'], color: COLORS.request, tag: 'update check', back: true, backColor: COLORS.hit, backTag: 'new release' })
    ctx.log('server', `t=0  the update server offers ${imageName[s.image]}`, 'info')
    ctx.log('engine', 'old release running from USR-A, containers up', 'ok')
  }
  const write: Step = (ctx) => {
    ctx.emit({ hops: ['engine', 'usrb'], color: COLORS.sync, tag: 'write /usr image' })
    ctx.emit({ hops: ['engine', 'usrb'], color: COLORS.request, tag: 'priority=2 tries=1', delay: 0.5 })
    ctx.log('usrb', 'USR-B: priority=2 tries=1 successful=0', 'info')
    ctx.log('engine', `UPDATE_STATUS_UPDATED_NEED_REBOOT; reboot in ${CBHOSTOS_REBOOT_DELAY} min`, 'info')
  }
  const boot: Step = (ctx) => {
    ctx.emit({ hops: ['grub', 'usrb'], color: COLORS.request, tag: 'boot USR-B, tries 1 to 0' })
    ctx.log('grub', `t=${CBHOSTOS_REBOOT_DELAY}  USR-B has the higher priority and a try left: boot it`, 'info')
    if (!o.bootsAtAll) {
      ctx.emit({ hops: ['usrb', 'engine'], color: COLORS.request, tag: 'boot', dropAt: 0.5, dropTag: 'never comes up', delay: 0.4 })
      ctx.log('usrb', 'the new release does not boot: update-engine never starts', 'err')
    } else if (s.image === 'brokenrt') {
      ctx.emit({ hops: ['usrb', 'engine'], color: COLORS.miss, tag: 'containerd failed', delay: 0.4 })
      ctx.log('engine', 'containerd.service: Failed with result exit-code', 'err')
    } else {
      ctx.emit({ hops: ['usrb', 'engine'], color: COLORS.hit, tag: 'services up', delay: 0.4 })
      ctx.log('engine', 'containerd and update-engine started', 'ok')
    }
  }
  const mark: Step = (ctx) => {
    if (o.marked) {
      ctx.emit({ hops: ['engine', 'usrb'], color: COLORS.hit, tag: 'successful=1' })
      ctx.log('usrb', `t=${o.markedAt}  update-engine marks USR-B successful`, s.image === 'good' ? 'ok' : 'warn')
      if (s.image === 'brokenrt') ctx.log('engine', 'containers are down, and GRUB will not roll back: the boot counts as good', 'err')
      return
    }
    if (s.image === 'brokenrt') {
      ctx.emit({ hops: ['engine', 'grub'], color: COLORS.error, tag: 'FailureAction=reboot' })
      ctx.log('engine', 'update-engine Requires containerd: not started, nothing marked; containerd failed, so reboot', 'warn')
    } else {
      ctx.emit({ hops: ['usrb', 'grub'], color: COLORS.error, tag: 'reboot, nothing marked' })
      ctx.log('grub', 'the failed boot ends in a reboot with USR-B still successful=0', 'warn')
    }
  }
  const fallback: Step = (ctx) => {
    if (!o.rollsBack) {
      ctx.emit({ hops: ['engine', 'server'], color: COLORS.request, tag: 'update check', back: true, backColor: COLORS.hit, backTag: 'up to date' })
      ctx.log('engine', o.containers ? 'new release running, containers up' : 'stuck on the new release until someone rolls back by hand', o.containers ? 'ok' : 'err')
      return
    }
    ctx.emit({ hops: ['grub', 'usra'], color: COLORS.hit, tag: 'tries=0 on USR-B: boot USR-A' })
    ctx.log('grub', 'USR-B: tries=0 successful=0, skip it; USR-A: successful=1, boot it', 'ok')
    if (s.pause) {
      ctx.emit({ hops: ['engine', 'server'], color: COLORS.request, tag: 'update check', delay: 0.5, back: true, backColor: COLORS.hit, backTag: 'release paused' })
      ctx.log('server', 'the release is paused after the first rollback', 'ok')
    } else {
      ctx.emit({ hops: ['engine', 'server'], color: COLORS.request, tag: 'update check, 10 min later', delay: 0.5, back: true, backColor: COLORS.miss, backTag: 'same release again' })
      ctx.log('engine', `the old release checks in again and installs the same release: a ${o.loopMinutes} min loop`, 'err')
      ctx.log('grub', `${o.reboots} reboots and ${o.rollbacks} rollbacks in ${CBHOSTOS_WINDOW} min`, 'err')
    }
  }
  return [offer, write, boot, mark, fallback, () => {}]
}

/** One step of the update and the boot per cycle, then a pause before it repeats. */
export function cbhostosCycle(round: number, ctx: SimContext) {
  const steps = cbhostosSteps(cbhostosParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function cbhostosStats(ctx: SimContext): Stat[] {
  const s = cbhostosParams(ctx.params)
  const o = cbhostosOutcome(s)
  return [
    { node: 'grub', label: 'Reboots in 2 hours', value: String(o.reboots), num: o.reboots, tone: o.reboots > 2 ? 'bad' : 'neutral' },
    { node: 'grub', label: 'Booted at 2 hours', value: o.onNew ? 'USR-B, new release' : 'USR-A, old release' },
    { node: 'engine', label: 'Containers running', value: o.containers ? 'Yes' : 'No', num: Number(o.containers), tone: o.containers ? 'good' : 'bad', failure: o.containers ? undefined : 'containerd is down and the boot was marked good' },
    { node: 'engine', label: 'Boot marked successful', value: o.markedAt === null ? 'never' : `at ${o.markedAt} min`, tone: o.marked && !o.containers ? 'bad' : 'neutral' },
    { node: 'usrb', label: 'USR-B flags', value: o.usrB },
    { node: 'usra', label: 'Rollbacks in 2 hours', value: String(o.rollbacks), num: o.rollbacks, tone: o.rollbacks > 1 ? 'bad' : 'neutral' },
    { node: 'usra', label: 'USR-A flags', value: o.usrA },
    { node: 'server', label: 'Times release installed', value: String(o.installs), num: o.installs },
  ]
}

export function cbhostosConfig(ctx: SimContext): ConfigFile[] {
  const s = cbhostosParams(ctx.params)
  const o = cbhostosOutcome(s)
  const files: ConfigFile[] = [{
    node: 'server',
    path: '/etc/flatcar/update.conf',
    text: ['GROUP=stable', 'REBOOT_STRATEGY=reboot', s.pause ? '# release paused on the update server after a rollback' : '# the server keeps offering the release'].join('\n'),
  }]
  if (s.success === 'containerd') files.push({
    node: 'engine',
    path: 'systemd drop-ins',
    text: [
      '# update-engine.service.d/10-need-containerd.conf',
      '[Unit]',
      'Requires=containerd.service',
      'After=containerd.service',
      '# containerd.service.d/10-reboot-on-failure.conf',
      '[Unit]',
      'FailureAction=reboot',
    ].join('\n'),
  })
  files.push({
    node: 'grub',
    path: 'this example',
    text: [
      `new release: ${imageName[s.image]}`,
      `boot counted good when: ${s.success === 'engine' ? 'update-engine runs 2 min' : 'containerd runs too'}`,
      ...o.timeline.map((e) => `t=${e.at} min  ${e.what}`).slice(0, 8),
      `${o.reboots} reboots, ${o.rollbacks} rollbacks in ${CBHOSTOS_WINDOW} min`,
    ].join('\n'),
  })
  return files
}
