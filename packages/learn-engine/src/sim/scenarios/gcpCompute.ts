import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── What happens to a Compute Engine VM when Google needs its host ──
//
// Compute Engine documentation (About host events; Live migration process; Set the host maintenance policy; Spot VMs;
// Create and use Spot VMs; Instance groups):
// - A standard VM's host maintenance policy defaults to onHostMaintenance MIGRATE and automaticRestart true. Live
//   migration moves the running VM to another host in the same zone without a reboot; the disruption is typically
//   much less than 1 second.
// - With onHostMaintenance TERMINATE, Compute Engine sends a soft power-off signal, waits 60 seconds for a clean
//   shutdown, sets the VM to TERMINATED, and (automaticRestart) restarts it on the same host or another in the zone.
// - Spot VMs (provisioningModel SPOT) are excess capacity at discounts of up to 91%. They cannot live migrate or
//   restart automatically, so TERMINATE is their only maintenance behaviour, and Compute Engine can preempt them at
//   any time. Preemption sets the VM's `preempted` metadata value to TRUE, waits the preemption notice duration
//   (0 seconds by default, or 120 seconds), then sends ACPI G2 Soft Off, which starts any shutdown script; the
//   shutdown period is best effort and up to 30 seconds. The VM is then stopped (default) or deleted.
// - A managed instance group repeatedly tries to recreate preempted Spot VMs and succeeds only when capacity is
//   available again.
//
// This example's numbers, not Google's: a managed instance group of 10 VMs transcodes video, 3 jobs an hour per VM;
// when the event arrives every affected VM holds 12 minutes of unsaved work and needs 45 seconds to save a
// checkpoint to Cloud Storage; the Spot discount is taken as 60%. Simplifications: the event reaches its whole share
// of the fleet at once (Google staggers migrations and preempts in groups of any size); a checkpoint that does not
// fit in the time allowed is counted as lost in full; the best-effort 30 seconds is counted as fully available; how
// long a restart takes and when Spot capacity returns are not modelled, because the documentation gives no figure.

export type GceVm = 'migrate' | 'terminate' | 'spot'
export interface GceSetup { vm: GceVm; share: number; notice: boolean }

export const GCE_FLEET = 10
export const GCE_JOBS_PER_VM_HOUR = 3
export const GCE_UNSAVED_MINUTES = 12
export const GCE_SAVE_SECONDS = 45
export const GCE_TERMINATE_WAIT = 60
export const GCE_SPOT_SHUTDOWN = 30
export const GCE_SPOT_NOTICE = 120
export const GCE_SPOT_DISCOUNT = 60

export function gceParams(params: Params): GceSetup {
  const vm = String(p(params, 'vm', 'migrate'))
  return {
    vm: vm === 'terminate' || vm === 'spot' ? vm : 'migrate',
    share: Number(p(params, 'share', 40)),
    notice: Boolean(p(params, 'notice', false)),
  }
}

export function gceOutcome(s: GceSetup) {
  const spot = s.vm === 'spot'
  const affected = Math.round((GCE_FLEET * s.share) / 100)
  const migrated = s.vm === 'migrate' ? affected : 0
  const stopped = affected - migrated
  // Seconds a stopping VM has to save its work: the notice (Spot only, if asked for) plus the shutdown period.
  const notice = spot && s.notice ? GCE_SPOT_NOTICE : 0
  const shutdown = s.vm === 'migrate' ? 0 : spot ? GCE_SPOT_SHUTDOWN : GCE_TERMINATE_WAIT
  const window = notice + shutdown
  const fits = window >= GCE_SAVE_SECONDS
  const saved = fits ? stopped : 0
  const lost = (stopped - saved) * GCE_UNSAVED_MINUTES
  const working = GCE_FLEET - stopped
  return {
    affected, migrated, stopped, notice, shutdown, window, fits, saved, lost, working,
    jobs: working * GCE_JOBS_PER_VM_HOUR,
    cost: spot ? 100 - GCE_SPOT_DISCOUNT : 100,
    onHostMaintenance: s.vm === 'migrate' ? 'MIGRATE' : 'TERMINATE',
    automaticRestart: !spot,
    recovery: s.vm === 'migrate' ? 'never short' : spot ? 'when capacity returns' : 'automatic restart',
  }
}

/** Four beats, then a pause: normal work, the host event, the fleet while short, recovery. */
export function gceCycle(round: number, ctx: SimContext) {
  const s = gceParams(ctx.params)
  const o = gceOutcome(s)
  const t = round % 5
  if (t === 4) return 1.4
  const spot = s.vm === 'spot'
  const short = o.stopped > 0 && (t === 1 || t === 2)
  const vms = t === 0 || t === 3 ? GCE_FLEET : o.working
  if (vms > 0) ctx.emit({ hops: ['queue', 'vms'], color: COLORS.request, tag: `${vms} jobs running`, back: true, backColor: short ? COLORS.miss : COLORS.hit })
  else ctx.emit({ hops: ['queue', 'vms'], color: COLORS.error, tag: 'no VM to take a job', dropAt: 1, dropTag: 'waiting' })
  if (t === 1) {
    if (s.vm === 'migrate') {
      ctx.emit({ hops: ['gce', 'vms'], color: COLORS.sync, tag: `live migrate ${o.migrated}`, delay: 0.3 })
      ctx.log('gce', `compute.instances.migrateOnHostMaintenance: ${o.migrated} VMs moved to other hosts, still RUNNING`, 'ok')
    } else {
      ctx.emit({ hops: ['gce', 'vms'], color: COLORS.miss, tag: spot ? `preempt ${o.stopped}` : `terminate ${o.stopped}`, delay: 0.3 })
      ctx.log('gce', spot ? `compute.instances.preempted: ${o.stopped} Spot VMs; notice ${o.notice} s, then up to ${o.shutdown} s to shut down` : `compute.instances.terminateOnHostMaintenance: ${o.stopped} VMs; soft power-off, ${o.shutdown} s to shut down cleanly`, 'warn')
      if (o.fits) {
        ctx.emit({ hops: ['vms', 'store'], color: COLORS.sync, tag: `${o.saved} checkpoints`, delay: 0.9 })
        ctx.log('store', `${o.saved} checkpoints written in ${GCE_SAVE_SECONDS} s, inside the ${o.window} s allowed`, 'ok')
      } else {
        ctx.emit({ hops: ['vms', 'store'], color: COLORS.error, tag: 'checkpoint', dropAt: 1, dropTag: 'cut off', delay: 0.9 })
        ctx.log('store', `checkpoint needs ${GCE_SAVE_SECONDS} s but the VM is off after ${o.window} s: ${o.lost} VM-minutes of work lost`, 'err')
      }
    }
  } else if (t === 2 && o.stopped > 0) {
    ctx.emit({ hops: ['group', 'vms'], color: COLORS.sync, tag: spot ? `recreate ${o.stopped}: retrying` : `restart ${o.stopped}`, delay: 0.4 })
    ctx.log('group', spot ? `${o.working} of ${GCE_FLEET} VMs RUNNING; recreating ${o.stopped} Spot VMs, waiting for capacity` : `${o.working} of ${GCE_FLEET} VMs RUNNING; compute.instances.automaticRestart for ${o.stopped}`, 'warn')
  } else if (t === 3 && o.stopped > 0) {
    ctx.emit({ hops: ['group', 'vms'], color: COLORS.hit, tag: `${o.stopped} VMs back`, delay: 0.3 })
    if (o.saved) ctx.emit({ hops: ['store', 'vms'], color: COLORS.sync, tag: 'resume from checkpoint', delay: 0.8 })
    ctx.log('group', `${GCE_FLEET} of ${GCE_FLEET} VMs RUNNING again; ${o.saved ? 'jobs resume from their checkpoints' : `${o.stopped} jobs start again from the beginning`}`, o.saved ? 'ok' : 'warn')
  }
  return 1.5
}

export function gceStats(ctx: SimContext): Stat[] {
  const s = gceParams(ctx.params)
  const o = gceOutcome(s)
  return [
    { node: 'store', label: 'Work lost', value: `${o.lost} VM-minutes`, num: o.lost, tone: o.lost ? 'bad' : 'good' },
    { node: 'store', label: 'Checkpoints saved', value: o.stopped ? `${o.saved} of ${o.stopped}` : 'none needed', num: o.saved, tone: o.saved < o.stopped ? 'bad' : 'good' },
    { node: 'vms', label: 'VMs stopped', value: String(o.stopped), num: o.stopped, tone: o.stopped ? 'bad' : 'good' },
    { node: 'vms', label: 'Time to save', value: s.vm === 'migrate' ? 'not needed' : `${o.window} s`, num: o.window },
    { node: 'group', label: 'VMs working', value: `${o.working} of ${GCE_FLEET}`, num: o.working, tone: o.working < GCE_FLEET ? 'bad' : 'good' },
    { node: 'group', label: 'Back to full size', value: o.recovery },
    { node: 'gce', label: 'On a host event', value: s.vm === 'migrate' ? 'live migrate' : s.vm === 'spot' ? 'preempt' : 'terminate, restart' },
    { node: 'gce', label: 'Fleet price', value: `${o.cost}% of on-demand`, num: o.cost, tone: o.cost < 100 ? 'good' : 'neutral' },
    { node: 'queue', label: 'Jobs an hour', value: String(o.jobs), num: o.jobs, tone: o.working < GCE_FLEET ? 'bad' : 'good' },
  ]
}

export function gceConfig(ctx: SimContext): ConfigFile[] {
  const s = gceParams(ctx.params)
  const o = gceOutcome(s)
  const spot = s.vm === 'spot'
  const scheduling = [
    'scheduling:',
    `  provisioningModel: ${spot ? 'SPOT' : 'STANDARD'}`,
    `  onHostMaintenance: ${o.onHostMaintenance}${spot ? '   # the only value Spot VMs accept' : ''}`,
    `  automaticRestart: ${o.automaticRestart}`,
    ...(spot ? ['  instanceTerminationAction: STOP', `  preemptionNoticeDuration: ${o.notice}s`] : []),
  ]
  const sums = [
    `${GCE_FLEET} VMs, ${s.share}% affected = ${o.affected} VMs: ${o.migrated} migrated, ${o.stopped} stopped`,
    s.vm === 'migrate' ? 'time to save: not needed, the VMs keep running' : `time to save: ${o.notice} s notice + ${o.shutdown} s shutdown = ${o.window} s; a checkpoint takes ${GCE_SAVE_SECONDS} s`,
    `work lost: ${o.stopped - o.saved} VMs x ${GCE_UNSAVED_MINUTES} min = ${o.lost} VM-minutes`,
    `while short: ${o.working} VMs x ${GCE_JOBS_PER_VM_HOUR} = ${o.jobs} jobs an hour`,
    `price: ${o.cost}% of on-demand${spot ? ` (a ${GCE_SPOT_DISCOUNT}% Spot discount, this example's)` : ''}`,
  ]
  return [
    { node: 'vms', path: 'instance template (scheduling)', text: scheduling.join('\n') },
    { node: 'store', path: 'this example', text: sums.join('\n') },
  ]
}
