import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── IaaS, PaaS and SaaS: which layers of the stack you run, and who acts when something happens ──
//
// The ten areas and their owners are Microsoft Azure's responsibility matrix for on-premises, IaaS, PaaS and SaaS.
// Each event lands in one area; its owner (customer, shared or provider) is the one who must act. On Heroku, a PaaS,
// the provider updates the operating system stack about twice a month and running apps pick the update up on their
// next restart; on IaaS the customer patches the guest OS.

export const AREAS = ['Customer data', 'Configurations and settings', 'Identities and users', 'Client devices', 'Applications', 'Network controls', 'Operating system', 'Physical hosts', 'Physical network', 'Physical datacenter'] as const
type Owner = 'customer' | 'shared' | 'provider'
const C: Owner = 'customer', S: Owner = 'shared', P: Owner = 'provider'
export const MATRIX: Record<string, Owner[]> = {
  onprem: [C, C, C, C, C, C, C, C, C, C],
  iaas: [C, C, C, C, C, C, C, P, P, P],
  paas: [C, C, C, C, S, S, P, P, P, P],
  saas: [C, C, C, S, S, P, P, P, P, P],
}
export const EVENTS: Record<string, { label: string; area: number }> = {
  os: { label: 'critical OS security patch', area: 6 },
  disk: { label: 'host disk fails', area: 7 },
  app: { label: 'bug in your application code', area: 4 },
  password: { label: "a user's password is leaked", area: 2 },
  setting: { label: 'storage left open to the internet', area: 1 },
}
export interface StackSetup { model: string; event: string }

export function stackParams(params: Params): StackSetup {
  return { model: String(p(params, 'model', 'iaas')), event: String(p(params, 'event', 'os')) }
}

export function stackOutcome(s: StackSetup) {
  const row = MATRIX[s.model] ?? MATRIX.iaas
  const ev = EVENTS[s.event] ?? EVENTS.os
  const count = (o: Owner) => row.filter((x) => x === o).length
  return { row, ev, area: AREAS[ev.area], owner: row[ev.area], yours: count('customer'), shared: count('shared'), provider: count('provider') }
}

const WHO = { customer: 'you', shared: 'you and the provider', provider: 'the provider' }

/** An event happens in one layer; its owner acts. */
export function stackCycle(_round: number, ctx: SimContext) {
  const s = stackParams(ctx.params)
  const o = stackOutcome(s)
  const target = o.owner === 'provider' ? 'provider' : o.owner === 'shared' ? 'provider' : 'team'
  ctx.emit({ hops: ['event', 'stack'], color: COLORS.error, tag: o.ev.label })
  ctx.emit({ hops: ['stack', target], color: o.owner === 'customer' ? COLORS.miss : COLORS.sync, tag: `${o.area}: ${WHO[o.owner]}`, delay: 0.6 })
  if (o.owner === 'shared') ctx.emit({ hops: ['stack', 'team'], color: COLORS.miss, tag: 'your part too', delay: 0.9 })
  ctx.log('stack', `${o.ev.label} -> ${o.area}: ${WHO[o.owner]} must act`, o.owner === 'customer' ? 'warn' : 'info')
  return 2.6
}

export function stackStats(ctx: SimContext): Stat[] {
  const s = stackParams(ctx.params)
  const o = stackOutcome(s)
  return [
    { node: 'event', label: 'Layer affected', value: o.area, num: o.ev.area },
    { node: 'stack', label: 'Who must act', value: WHO[o.owner], num: o.owner === 'customer' ? 2 : o.owner === 'shared' ? 1 : 0, tone: o.owner === 'customer' ? 'bad' : 'neutral' },
    { node: 'team', label: 'Areas you run', value: `${o.yours} of 10`, num: o.yours },
    { node: 'stack', label: 'Areas shared', value: String(o.shared), num: o.shared },
    { node: 'provider', label: 'Areas the provider runs', value: String(o.provider), num: o.provider },
  ]
}

export function stackConfig(ctx: SimContext): ConfigFile[] {
  const s = stackParams(ctx.params)
  const o = stackOutcome(s)
  return [
    { node: 'stack', path: 'responsibility', text: AREAS.map((a, i) => `${a}: ${o.row[i]}`).join('\n') },
    { node: 'event', path: 'event', text: `${o.ev.label}\nlayer: ${o.area}\nowner (${s.model}): ${o.owner}` },
  ]
}
