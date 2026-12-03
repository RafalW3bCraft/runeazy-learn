import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Shared responsibility: four attacks on one cloud workload, and whose control stops each ──
//
// AWS secures the cloud itself (facilities, hardware, the host OS and virtualization); the customer secures what
// it puts in the cloud (guest OS on IaaS, data, identities, configuration). Four attacks: reading a storage bucket
// from the internet (stopped by Block Public Access, on by default for new S3 buckets; customer configuration),
// logging in with a phished admin password (stopped by MFA; customer identity), exploiting a known flaw in the
// server's operating system (on IaaS, stopped only if the customer patched; on PaaS the provider patches) and
// stealing a disk from the data centre (physical security is the provider's, and S3 encrypts new objects by default
// since January 2023). Each attack either succeeds or is stopped; no partial outcomes are modelled.

export interface SecSetup { model: string; publicBlock: string; mfa: string; patched: string }

export function secParams(params: Params): SecSetup {
  return {
    model: String(p(params, 'model', 'iaas')),
    publicBlock: String(p(params, 'publicBlock', 'on')),
    mfa: String(p(params, 'mfa', 'on')),
    patched: String(p(params, 'patched', 'yes')),
  }
}

export function secOutcome(s: SecSetup) {
  const attacks = [
    { id: 'bucket', label: 'read the bucket from the internet', owner: 'customer', stopped: s.publicBlock === 'on' },
    { id: 'phish', label: 'log in with a phished admin password', owner: 'customer', stopped: s.mfa === 'on' },
    { id: 'os', label: 'exploit an unpatched OS flaw', owner: s.model === 'paas' ? 'provider' : 'customer', stopped: s.model === 'paas' || s.patched === 'yes' },
    { id: 'disk', label: 'steal a disk from the data centre', owner: 'provider', stopped: true },
  ]
  const ok = attacks.filter((a) => !a.stopped)
  return { attacks, succeeded: ok.length, byCustomer: ok.filter((a) => a.owner === 'customer').length, customerControls: attacks.filter((a) => a.owner === 'customer').length }
}

/** Each attack meets the control that should stop it. */
export function secCycle(round: number, ctx: SimContext) {
  const s = secParams(ctx.params)
  const o = secOutcome(s)
  const a = o.attacks[round % 4]
  const target = a.id === 'bucket' ? 'data' : a.id === 'phish' ? 'identity' : a.id === 'os' ? 'guest' : 'facility'
  if (a.stopped) {
    ctx.emit({ hops: ['attacker', target], color: COLORS.error, tag: a.label, dropAt: 1, dropTag: `stopped (${a.owner})` })
    ctx.log(target, `${a.label}: stopped by a ${a.owner} control`, 'ok')
  } else {
    ctx.emit({ hops: ['attacker', target], color: COLORS.miss, tag: `${a.label}: succeeds` })
    ctx.log(target, `${a.label}: succeeds; the missing control was the ${a.owner}'s`, 'err')
  }
  return 2
}

export function secStats(ctx: SimContext): Stat[] {
  const s = secParams(ctx.params)
  const o = secOutcome(s)
  const st = (id: string) => o.attacks.find((a) => a.id === id)!
  const row = (id: string, node: string, label: string): Stat => ({ node, label, value: st(id).stopped ? 'stopped' : 'succeeds', num: st(id).stopped ? 0 : 1, tone: st(id).stopped ? 'good' : 'bad' })
  return [
    { node: 'attacker', label: 'Attacks that succeed', value: `${o.succeeded} of 4`, num: o.succeeded, tone: o.succeeded > 0 ? 'bad' : 'good', ...(o.succeeded > 0 ? { failure: `${o.succeeded} attacks succeed` } : {}) },
    { node: 'attacker', label: 'Gaps in your controls', value: String(o.byCustomer), num: o.byCustomer, tone: o.byCustomer > 0 ? 'bad' : 'good' },
    { node: 'guest', label: 'Controls you own', value: `${o.customerControls} of 4`, num: o.customerControls },
    row('bucket', 'data', 'Public bucket read'),
    row('phish', 'identity', 'Phished admin login'),
    row('os', 'guest', 'Unpatched OS exploit'),
    row('disk', 'facility', 'Disk theft'),
  ]
}

export function secConfig(ctx: SimContext): ConfigFile[] {
  const s = secParams(ctx.params)
  const o = secOutcome(s)
  return [
    { node: 'attacker', path: 'attacks', text: o.attacks.map((a) => `${a.label}: ${a.stopped ? 'stopped' : 'SUCCEEDS'} (${a.owner})`).join('\n') },
    { node: 'guest', path: 'settings', text: `service model: ${s.model === 'paas' ? 'PaaS (provider patches the OS)' : 'IaaS (you patch the guest OS)'}\nBlock Public Access: ${s.publicBlock}\nMFA on admin: ${s.mfa}\nguest OS patched: ${s.patched}` },
  ]
}
