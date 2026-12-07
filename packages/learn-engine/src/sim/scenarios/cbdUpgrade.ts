import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Patching a host without stopping its VMs: drain it by live migration, then reboot it ──
//
// OpenStack Nova (Configure live migrations, Live-migrate instances, Configuration Options; docs.openstack.org/nova
// latest, as read 2026-12-07): live migration copies the instance's memory to the destination while it runs; a page
// written after it was copied has to be copied again, and an instance that writes faster than pages can be copied
// prevents the migration from completing. Near the end the instance is paused so the last pages can be copied:
// live_migration_downtime is the target maximum pause, 500 ms by default, reached in live_migration_downtime_steps
// (10) steps live_migration_downtime_delay (75 s per GiB) apart. live_migration_completion_timeout is 800 s per GiB
// of RAM ("an instance with 8GiB memory will time out after 6400 seconds"), then live_migration_timeout_action,
// abort by default. live_migration_permit_auto_converge (default False) lets libvirt and QEMU throttle the guest's
// CPU; it "does not guarantee live migration success". live_migration_permit_post_copy (default False) starts the
// VM on the destination before all memory is copied and fetches missing pages on page faults; it is "certain to
// succeed", but if the network between the hosts is interrupted the instance is rebooted. Force-complete switches
// to post-copy when it is permitted.
// QEMU (QMP reference; migration/options.c and migration/ram.c at v10.1.0; docs devel/migration/postcopy): defaults
// downtime-limit 300 ms (Nova sets its own), max-bandwidth 128 MiB/s (MAX_THROTTLE), throttle-trigger-threshold 50,
// cpu-throttle-initial 20, cpu-throttle-increment 10, max-cpu-throttle 99. migration_trigger_throttle starts or
// raises the throttle when the bytes dirtied in a sync period exceed 50% of the bytes sent in it, twice
// (dirty_rate_high_cnt >= 2). Postcopy has an upper bound on traffic and time, but "during the postcopy phase, a
// failure of either side causes the guest to be lost".
//
// The story: host-1 needs a kernel patch and a reboot. It runs one customer VM with 8 GiB of RAM (Nova's own
// example size), which nova-compute live-migrates to host-2 first. The learner sets how fast the guest writes to its
// memory, the bandwidth the migration gets, and the convergence mode.
// Simplifications, all this model's: one VM, all of its 8 GiB sent on the first pass (no zero-page or compression
// savings); the guest dirties distinct pages at a steady rate, never more than its 8 GiB, so each pass sends what was
// dirtied during the one before; the downtime target is held at Nova's maximum, 500 ms, from the start instead of
// rising in 10 steps; the migration switches over as soon as the rest fits in 500 ms at full bandwidth; the device
// state sent in the pause is not counted; auto-converge checks once per pass, not once per second, and the guest's
// dirty rate falls in proportion to the CPU throttle; post-copy is chosen with force-complete right after the first
// pass; the host reboot itself is not timed.

export type CbupgradeMode = 'precopy' | 'autoconverge' | 'postcopy'
export interface CbupgradeSetup { dirty: number; bandwidth: number; mode: CbupgradeMode }

/** The VM's memory: 8 GiB, the size in Nova's own timeout example. */
export const CBUPGRADE_MEMORY_MIB = 8192
/** Nova live_migration_downtime default, in seconds. */
export const CBUPGRADE_DOWNTIME_S = 0.5
/** Nova live_migration_completion_timeout default: 800 s per GiB. */
export const CBUPGRADE_TIMEOUT_S = 800 * (CBUPGRADE_MEMORY_MIB / 1024)
/** QEMU throttle-trigger-threshold, cpu-throttle-initial, cpu-throttle-increment, max-cpu-throttle defaults. */
export const CBUPGRADE_TRIGGER = 0.5
export const CBUPGRADE_THROTTLE_INITIAL = 20
export const CBUPGRADE_THROTTLE_INCREMENT = 10
export const CBUPGRADE_THROTTLE_MAX = 99

export function cbupgradeParams(params: Params): CbupgradeSetup {
  const m = String(p(params, 'mode', 'precopy'))
  return {
    dirty: Number(p(params, 'dirty', 256)),
    bandwidth: Number(p(params, 'bandwidth', '1024')),
    mode: (m === 'autoconverge' || m === 'postcopy' ? m : 'precopy') as CbupgradeMode,
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function cbupgradeOutcome(s: CbupgradeSetup) {
  const M = CBUPGRADE_MEMORY_MIB
  const B = s.bandwidth
  const passSizes: number[] = []
  if (s.mode === 'postcopy') {
    // One full pre-copy pass, then force-complete switches to post-copy: the VM runs on host-2 and pulls the pages
    // dirtied during that pass from host-1 on demand.
    const first = M / B
    const left = Math.min(M, s.dirty * first)
    const split = left / B
    passSizes.push(M)
    return {
      ...s, completed: true, aborted: false, postcopy: true, passes: 1, passSizes,
      seconds: r1(first + split), downtimeMs: 0, lastMib: 0, throttle: 0, guestDirty: s.dirty,
      splitSeconds: r1(split), pulledMib: Math.round(left), patched: true,
    }
  }
  let elapsed = 0
  let left = M
  let throttle = 0
  let high = 0
  for (;;) {
    const t = left / B
    if (t <= CBUPGRADE_DOWNTIME_S) {
      // The rest fits in the downtime target: pause the guest, send the last pages, start it on host-2.
      elapsed += t
      passSizes.push(left)
      return {
        ...s, completed: true, aborted: false, postcopy: false, passes: passSizes.length, passSizes,
        seconds: r1(elapsed), downtimeMs: Math.round(t * 1000), lastMib: Math.round(left), throttle,
        guestDirty: Math.round(s.dirty * (1 - throttle / 100)), splitSeconds: 0, pulledMib: 0, patched: true,
      }
    }
    elapsed += t
    passSizes.push(left)
    if (elapsed >= CBUPGRADE_TIMEOUT_S) {
      // live_migration_completion_timeout reached; live_migration_timeout_action abort: the VM stays on host-1.
      return {
        ...s, completed: false, aborted: true, postcopy: false, passes: passSizes.length, passSizes,
        seconds: CBUPGRADE_TIMEOUT_S, downtimeMs: null, lastMib: Math.round(left), throttle,
        guestDirty: Math.round(s.dirty * (1 - throttle / 100)), splitSeconds: 0, pulledMib: 0, patched: false,
      }
    }
    const dirtied = Math.min(M, s.dirty * (1 - throttle / 100) * t)
    if (s.mode === 'autoconverge' && dirtied > CBUPGRADE_TRIGGER * left) {
      high += 1
      if (high >= 2) {
        high = 0
        throttle = throttle === 0 ? CBUPGRADE_THROTTLE_INITIAL : Math.min(throttle + CBUPGRADE_THROTTLE_INCREMENT, CBUPGRADE_THROTTLE_MAX)
      }
    }
    left = dirtied
  }
}

const modeName: Record<CbupgradeMode, string> = { precopy: 'pre-copy only', autoconverge: 'auto-converge', postcopy: 'post-copy' }

type Step = (ctx: SimContext) => void

function cbupgradeSteps(s: CbupgradeSetup): Step[] {
  const o = cbupgradeOutcome(s)
  const start: Step = (ctx) => {
    ctx.emit({ hops: ['vm', 'src'], color: COLORS.request, tag: `writes ${s.dirty} MiB/s` })
    ctx.emit({ hops: ['nova', 'src'], color: COLORS.request, tag: 'live-migrate to host-2', delay: 0.3 })
    ctx.log('nova', 'host-1 needs a kernel patch: nova-compute disabled, live-migrating its VM to host-2', 'info')
    ctx.log('src', `8 GiB VM, ${modeName[s.mode]}, ${s.bandwidth} MiB/s for the migration`, 'info')
  }
  const first: Step = (ctx) => {
    ctx.emit({ hops: ['src', 'link', 'dst'], color: COLORS.sync, tag: `pass 1: ${CBUPGRADE_MEMORY_MIB} MiB` })
    ctx.emit({ hops: ['vm', 'src'], color: COLORS.request, tag: 'pages written again', delay: 0.4 })
    ctx.log('link', `pass 1 sends all ${CBUPGRADE_MEMORY_MIB} MiB in ${r1(CBUPGRADE_MEMORY_MIB / s.bandwidth)} s while the VM keeps running`, 'info')
  }
  const more: Step = (ctx) => {
    if (o.postcopy) {
      ctx.emit({ hops: ['nova', 'src'], color: COLORS.request, tag: 'force complete: post-copy' })
      ctx.emit({ hops: ['dst', 'vm'], color: COLORS.hit, tag: 'VM runs on host-2', delay: 0.4 })
      ctx.log('nova', `post-copy: the VM starts on host-2 with ${o.pulledMib} MiB still on host-1`, 'warn')
      return
    }
    const second = o.passSizes[1]
    if (second !== undefined) ctx.emit({ hops: ['src', 'link', 'dst'], color: COLORS.sync, tag: `pass 2: ${Math.round(second)} MiB` })
    if (o.throttle > 0) {
      ctx.emit({ hops: ['src', 'vm'], color: COLORS.miss, tag: `CPU throttled ${o.throttle}%`, delay: 0.4 })
      ctx.log('vm', `auto-converge: dirtied more than half of what was sent, twice; throttle 20% and up to ${o.throttle}%`, 'warn')
    }
    if (o.aborted) ctx.log('link', `${o.passes} passes of ${CBUPGRADE_MEMORY_MIB} MiB: the guest writes as fast as the link sends`, 'err')
    else ctx.log('link', `${o.passes - 1} passes while running, each shorter than the last`, 'info')
  }
  const finish: Step = (ctx) => {
    if (o.postcopy) {
      ctx.emit({ hops: ['dst', 'link', 'src'], color: COLORS.miss, tag: 'page fault: fetch page', back: true, backColor: COLORS.sync, backTag: 'page' })
      ctx.log('dst', `${o.splitSeconds} s split across both hosts: a link failure now loses the VM`, 'warn')
      return
    }
    if (o.aborted) {
      ctx.emit({ hops: ['nova', 'src'], color: COLORS.error, tag: `abort after ${CBUPGRADE_TIMEOUT_S} s`, dropAt: 1, dropTag: 'still on host-1' })
      ctx.log('nova', `live migration not completed after ${CBUPGRADE_TIMEOUT_S} sec: abort`, 'err')
      return
    }
    ctx.emit({ hops: ['src', 'link', 'dst'], color: COLORS.sync, tag: `paused: last ${o.lastMib} MiB` })
    ctx.emit({ hops: ['dst', 'vm'], color: COLORS.hit, tag: 'VM runs on host-2', delay: 0.5 })
    ctx.log('dst', `paused ${o.downtimeMs} ms for the last ${o.lastMib} MiB; ${o.seconds} s in all`, 'ok')
  }
  const patch: Step = (ctx) => {
    if (o.patched) {
      ctx.emit({ hops: ['nova', 'src'], color: COLORS.hit, tag: 'empty: reboot, patched' })
      ctx.log('src', 'host-1 is empty: reboot into the patched kernel', 'ok')
    } else {
      ctx.emit({ hops: ['vm', 'src'], color: COLORS.request, tag: `writes ${s.dirty} MiB/s` })
      ctx.log('src', 'host-1 still runs the VM: no reboot, the patch waits', 'err')
    }
  }
  return [start, first, more, finish, patch, () => {}]
}

/** One step of the drain per cycle, then a pause before it repeats. */
export function cbupgradeCycle(round: number, ctx: SimContext) {
  const steps = cbupgradeSteps(cbupgradeParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function cbupgradeStats(ctx: SimContext): Stat[] {
  const s = cbupgradeParams(ctx.params)
  const o = cbupgradeOutcome(s)
  const result = o.postcopy ? 'completed by post-copy' : o.completed ? 'completed' : `aborted at ${CBUPGRADE_TIMEOUT_S} s`
  return [
    { node: 'link', label: 'Migration time', value: `${o.seconds} s`, num: o.seconds, tone: o.aborted ? 'bad' : 'neutral' },
    { node: 'link', label: 'Migration bandwidth', value: `${s.bandwidth} MiB/s`, num: s.bandwidth },
    o.downtimeMs === null
      ? { node: 'dst', label: 'Downtime, last pages', value: 'none: still on host-1', tone: 'bad' }
      : { node: 'dst', label: 'Downtime, last pages', value: `${o.downtimeMs} ms`, num: o.downtimeMs, tone: 'good' },
    { node: 'dst', label: 'Split across hosts', value: `${o.splitSeconds} s`, num: o.splitSeconds, tone: o.splitSeconds ? 'bad' : 'good' },
    { node: 'vm', label: 'Guest CPU throttled', value: `${o.throttle}%`, num: o.throttle, tone: o.throttle ? 'bad' : 'good' },
    { node: 'vm', label: 'Guest dirty rate', value: `${o.guestDirty} MiB/s`, num: o.guestDirty },
    { node: 'src', label: 'Host-1 patched', value: o.patched ? 'Yes' : 'No', num: Number(o.patched), tone: o.patched ? 'good' : 'bad', failure: o.patched ? undefined : 'The VM never left host-1' },
    { node: 'src', label: 'Copy passes', value: String(o.passes), num: o.passes },
    { node: 'nova', label: 'Migration result', value: result, tone: o.aborted ? 'bad' : o.postcopy ? 'neutral' : 'good' },
    { node: 'nova', label: 'Completion timeout', value: `${CBUPGRADE_TIMEOUT_S} s`, num: CBUPGRADE_TIMEOUT_S },
  ]
}

export function cbupgradeConfig(ctx: SimContext): ConfigFile[] {
  const s = cbupgradeParams(ctx.params)
  const o = cbupgradeOutcome(s)
  return [{
    node: 'nova',
    path: 'nova.conf on host-1 and host-2',
    text: [
      '[libvirt]',
      'live_migration_downtime = 500',
      'live_migration_completion_timeout = 800',
      'live_migration_timeout_action = abort',
      `live_migration_permit_auto_converge = ${s.mode === 'autoconverge' ? 'true' : 'false'}`,
      `live_migration_permit_post_copy = ${s.mode === 'postcopy' ? 'true' : 'false'}`,
      `live_migration_bandwidth = ${s.bandwidth}`,
    ].join('\n'),
  }, {
    node: 'link',
    path: 'this example',
    text: [
      `VM memory: ${CBUPGRADE_MEMORY_MIB} MiB; guest writes ${s.dirty} MiB/s`,
      `passes (MiB): ${o.passSizes.slice(0, 6).map((x) => Math.round(x)).join(', ')}${o.passSizes.length > 6 ? ', ...' : ''}`,
      o.aborted
        ? `timeout 800 s x 8 GiB = ${CBUPGRADE_TIMEOUT_S} s reached: aborted`
        : o.postcopy
          ? `post-copy after pass 1: ${o.pulledMib} MiB pulled on demand in ${o.splitSeconds} s`
          : `switch when the rest fits in 500 ms: ${o.lastMib} MiB in ${o.downtimeMs} ms`,
    ].join('\n'),
  }]
}
