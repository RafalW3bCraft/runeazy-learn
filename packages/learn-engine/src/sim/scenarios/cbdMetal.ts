import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Returning a bare-metal server to the pool: Ironic automated cleaning ──
//
// OpenStack Ironic 2025.2 (Flamingo) docs, Node cleaning: with [conductor]automated_clean=true (the default) a node
// is cleaned when it goes from active to available (its instance was deleted) and from manageable to available.
// Cleaning steps run in priority order, higher first: erase_devices_metadata (99 in ironic-python-agent's
// GenericHardwareManager) early, then erase_devices (10). erase_devices uses hardware-assisted secure erase when the
// device supports it (many NVMe and some ATA drives); otherwise shred overwrites the device
// (shred_random_overwrite_iterations 1, shred_final_overwrite_with_zeros true) and "may take a very long time (hours
// or even days)". erase_devices_metadata destroys partition tables in "seconds to minutes", but data may be
// recoverable with expertise and tools. erase_devices_express (disabled by default) uses NVMe secure erase where it
// can and falls back to metadata erasure. disk_erasure_concurrency 4 erases up to 4 disks at once.
// Bare Metal State Machine: in cleaning the conductor builds the PXE configuration and configures DHCP to boot the
// ramdisk; in clean wait it waits for the ramdisk to boot or for an in-band step to finish.
// Configuration reference ([conductor]): clean_callback_timeout 1800 s, after which the node goes to clean failed;
// max_concurrent_clean 50: nodes in deleting, cleaning or clean wait at once; requests over it are rejected, not
// queued (ironic/conductor/manager.py _concurrent_action_limit, stable/2025.2; ConcurrentActionLimit is a
// TemporaryFailure, HTTP 503). agent_base.py: every agent heartbeat touches the node's provision time, so the
// timeout only fires when the agent stops heartbeating or never boots, not because a long erase runs.
//
// The story: a tenant deletes N instances at once and the nodes go back through automated cleaning.
// Simplifications, all this example's: each server has 4 disks, erased in parallel; an HDD is 18 TB written at
// 250 MB/s, so one shred pass takes 20 h and the default two passes 40 h; an NVMe secure erase and the metadata step
// each take 1 min; power on, firmware start, network boot and the agent's first heartbeat take 10 min; every node is
// identical and nothing fails; rejected nodes are sent again as soon as a wave of 50 finishes, so the batch comes
// back in whole waves. The clean_callback_timeout is described, not modelled.

export type CbmetalStep = 'full' | 'express' | 'metadata'
export type CbmetalDisks = 'hdd' | 'nvme'
export interface CbmetalSetup { step: CbmetalStep; disks: CbmetalDisks; released: number }

/** max_concurrent_clean default (Ironic 2025.2). */
export const CBMETAL_LIMIT = 50
/** This example's: BMC power on, firmware start, PXE boot of the agent ramdisk, first heartbeat. */
export const CBMETAL_BOOT_MIN = 10
/** This example's: erase_devices_metadata, and one NVMe secure erase. */
export const CBMETAL_META_MIN = 1
export const CBMETAL_NVME_MIN = 1
/** This example's HDD: 18 TB at 250 MB/s = 72000 s = 1200 min per pass. */
export const CBMETAL_HDD_TB = 18
export const CBMETAL_HDD_MBS = 250
/** shred_random_overwrite_iterations 1 + shred_final_overwrite_with_zeros true. */
export const CBMETAL_PASSES = 2
export const CBMETAL_PASS_MIN = (CBMETAL_HDD_TB * 1_000_000) / CBMETAL_HDD_MBS / 60

export function cbmetalParams(params: Params): CbmetalSetup {
  const st = String(p(params, 'step', 'full'))
  return {
    step: (st === 'express' || st === 'metadata' ? st : 'full') as CbmetalStep,
    disks: String(p(params, 'disks', 'hdd')) === 'nvme' ? 'nvme' : 'hdd',
    released: Number(p(params, 'released', 40)),
  }
}

export function cbmetalOutcome(s: CbmetalSetup) {
  const nvme = s.disks === 'nvme'
  let eraseMin: number
  let method: string
  let readable: boolean
  if (s.step === 'full') {
    eraseMin = CBMETAL_META_MIN + (nvme ? CBMETAL_NVME_MIN : CBMETAL_PASSES * CBMETAL_PASS_MIN)
    method = nvme ? 'NVMe secure erase' : 'shred, 2 passes'
    readable = false
  } else if (s.step === 'express') {
    eraseMin = nvme ? CBMETAL_NVME_MIN : CBMETAL_META_MIN
    method = nvme ? 'NVMe secure erase' : 'partition tables only'
    readable = !nvme
  } else {
    eraseMin = CBMETAL_META_MIN
    method = 'partition tables only'
    readable = true
  }
  const nodeMin = CBMETAL_BOOT_MIN + eraseMin
  const cleaning = Math.min(s.released, CBMETAL_LIMIT)
  const rejected = Math.max(0, s.released - CBMETAL_LIMIT)
  const waves = Math.ceil(s.released / CBMETAL_LIMIT)
  return { ...s, nvme, eraseMin, method, readable, nodeMin, cleaning, rejected, waves, batchMin: waves * nodeMin }
}

const stepName: Record<CbmetalStep, string> = { full: 'erase_devices', express: 'erase_devices_express', metadata: 'erase_devices_metadata' }

type Step = (ctx: SimContext) => void

function cbmetalSteps(s: CbmetalSetup): Step[] {
  const o = cbmetalOutcome(s)
  const release: Step = (ctx) => {
    ctx.emit({ hops: ['tenant', 'conductor'], color: COLORS.request, tag: `undeploy x ${s.released}`, back: true, backColor: COLORS.hit, backTag: `${o.cleaning} accepted` })
    if (o.rejected) ctx.emit({ hops: ['tenant', 'conductor'], color: COLORS.request, tag: `undeploy x ${o.rejected}`, delay: 0.4, back: true, backColor: COLORS.error, backTag: '503: limit reached' })
    ctx.log('conductor', `${o.cleaning} nodes enter cleaning (max_concurrent_clean ${CBMETAL_LIMIT})`, 'info')
    if (o.rejected) ctx.log('tenant', `${o.rejected} requests rejected: The concurrent action limit for unprovisioning has been reached`, 'err')
  }
  const power: Step = (ctx) => {
    ctx.emit({ hops: ['conductor', 'bmc'], color: COLORS.request, tag: 'boot device PXE, power on', back: true, backColor: COLORS.hit, backTag: 'OK' })
    ctx.emit({ hops: ['conductor', 'boot'], color: COLORS.sync, tag: 'PXE config + DHCP options', delay: 0.3 })
    ctx.log('bmc', 'IPMI or Redfish: set boot device, power on', 'info')
  }
  const boot: Step = (ctx) => {
    ctx.emit({ hops: ['node', 'boot'], color: COLORS.request, tag: 'DHCP, then iPXE', back: true, backColor: COLORS.hit, backTag: 'kernel + agent ramdisk' })
    ctx.emit({ hops: ['node', 'conductor'], color: COLORS.request, tag: 'heartbeat', delay: 0.8 })
    ctx.log('node', `ironic-python-agent up after ${CBMETAL_BOOT_MIN} min; node in clean wait`, 'info')
  }
  const erase: Step = (ctx) => {
    ctx.emit({ hops: ['conductor', 'node'], color: COLORS.request, tag: stepName[s.step], back: true, backColor: o.readable ? COLORS.miss : COLORS.hit, backTag: o.method })
    ctx.emit({ hops: ['node', 'conductor'], color: COLORS.sync, tag: 'heartbeat (keeps the timer fresh)', delay: 0.6 })
    ctx.log('node', `${o.method}: ${o.eraseMin} min`, o.eraseMin > 60 ? 'warn' : 'info')
    if (o.readable) ctx.log('node', 'old data is still on the disks: recoverable with expertise and tools', 'warn')
  }
  const done: Step = (ctx) => {
    ctx.emit({ hops: ['conductor', 'tenant'], color: o.readable ? COLORS.miss : COLORS.hit, tag: `available after ${o.nodeMin} min` })
    if (o.rejected) ctx.emit({ hops: ['tenant', 'conductor'], color: COLORS.request, tag: 'resend the rest', delay: 0.5 })
    ctx.log('tenant', `all ${s.released} nodes available after ${o.waves} wave${o.waves > 1 ? 's' : ''}: ${o.batchMin} min`, o.rejected ? 'warn' : 'ok')
  }
  return [release, power, boot, erase, done, () => {}]
}

/** One stage of cleaning per cycle, then a pause before it repeats. */
export function cbmetalCycle(round: number, ctx: SimContext) {
  const steps = cbmetalSteps(cbmetalParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function cbmetalStats(ctx: SimContext): Stat[] {
  const s = cbmetalParams(ctx.params)
  const o = cbmetalOutcome(s)
  return [
    { node: 'node', label: 'Time to available', value: `${o.nodeMin} min`, num: o.nodeMin, tone: o.nodeMin > 60 ? 'bad' : 'good' },
    { node: 'node', label: 'Old data readable', value: o.readable ? 'Yes' : 'No', num: Number(o.readable), tone: o.readable ? 'bad' : 'good', failure: o.readable ? 'Disks keep the last tenant\'s data' : undefined },
    { node: 'node', label: 'Erase method', value: o.method },
    { node: 'tenant', label: 'Requests rejected', value: String(o.rejected), num: o.rejected, tone: o.rejected ? 'bad' : 'good' },
    { node: 'tenant', label: 'Whole batch back after', value: `${o.batchMin} min`, num: o.batchMin },
    { node: 'conductor', label: 'Nodes cleaning', value: String(o.cleaning), num: o.cleaning },
    { node: 'conductor', label: 'Cleaning limit', value: String(CBMETAL_LIMIT), num: CBMETAL_LIMIT },
    { node: 'bmc', label: 'Boot device set to', value: 'PXE' },
    { node: 'boot', label: 'Boot to first heartbeat', value: `${CBMETAL_BOOT_MIN} min`, num: CBMETAL_BOOT_MIN },
  ]
}

export function cbmetalConfig(ctx: SimContext): ConfigFile[] {
  const s = cbmetalParams(ctx.params)
  const o = cbmetalOutcome(s)
  const deploy = s.step === 'full'
    ? ['[deploy]', '# defaults: metadata 99, then erase_devices 10']
    : s.step === 'express'
      ? ['[deploy]', 'erase_devices_priority=0', 'erase_devices_metadata_priority=0', '[conductor]', 'clean_step_priority_override=deploy.erase_devices_express:95']
      : ['[deploy]', 'erase_devices_priority=0']
  return [{
    node: 'conductor',
    path: 'ironic.conf',
    text: [
      '[conductor]',
      'automated_clean=true',
      `max_concurrent_clean=${CBMETAL_LIMIT}`,
      'clean_callback_timeout=1800',
      ...deploy,
      'shred_random_overwrite_iterations=1',
      'shred_final_overwrite_with_zeros=true',
      'disk_erasure_concurrency=4',
    ].join('\n'),
  }, {
    node: 'node',
    path: 'this example',
    text: [
      `disks: 4 x ${s.disks === 'nvme' ? 'NVMe with secure erase' : `${CBMETAL_HDD_TB} TB HDD at ${CBMETAL_HDD_MBS} MB/s`}`,
      `boot to first heartbeat: ${CBMETAL_BOOT_MIN} min`,
      `${stepName[s.step]}: ${o.method}, ${o.eraseMin} min`,
      `released at once: ${s.released}, ${o.rejected} rejected, ${o.waves} wave${o.waves > 1 ? 's' : ''}`,
    ].join('\n'),
  }]
}
