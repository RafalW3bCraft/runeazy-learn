import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Overlay tunnel keys in OVN: Geneve, VXLAN and VXLAN mode ──
//
// ovn-architecture(7), Design Decisions > Tunnel Encapsulations (OVN manual on ovn.org, read 2026-12-07): OVN tags every
// packet it tunnels with a 24-bit logical datapath (network) id, a 15-bit logical ingress port and a 16-bit logical
// egress port; Geneve carries all of it (the datapath in the VNI, both ports in a 32-bit option). When VXLAN is enabled
// on any hypervisor in a cluster, the 24-bit VXLAN VNI is split into a 12-bit datapath id and a 12-bit egress port, and
// there is no ingress port: at most 4095 networks, 2048 ports per network, and ACLs matching the logical ingress port
// are not supported. ovn-nb(5), NB_Global options:vxlan_mode: northd runs in VXLAN mode by default when at least one
// chassis has a VXLAN encap; if VXLAN is needed only for hardware VTEP gateways and the main encap is Geneve, set it to
// false. Neutron's OVN install guide: deployments using VTEP gateways also enable vxlan in ovn-encap-type.
// Source, ovn-org/ovn branch-26.03: northd/en-global-config.c is_vxlan_mode() (any chassis encap "vxlan", unless
// vxlan_mode=false); lib/ovn-util.h OVN_MAX_DP_VXLAN_KEY = 4095 and OVN_MAX_DP_KEY_LOCAL = 2^24 - 1 - (2^16 - 1) =
// 16711680 keys for local datapaths; northd/northd.c ovn_port_allocate_key() gives ports 1..2047 (12 bits) or 1..32767;
// lib/ovn-util.c ovn_allocate_tnlid() logs "all datapath tunnel ids exhausted" and northd/en-datapath-sync.c then
// deletes the candidate's southbound Datapath_Binding, so that network gets no flows; controller/physical.c puts the
// datapath key in the low 12 bits of a VXLAN VNI and reads it back from those 12 bits.
// Simplifications: every network is a logical switch or router created after the encap is chosen (keys already
// assigned are kept by northd and not modelled); with VXLAN between hypervisors and vxlan_mode=false, networks whose
// key is above 4095 are counted as not crossing hosts, because the receiver reads only 12 bits (read from the source,
// not stated in the manual); port counts are shown as the allocator's limit, not as a workload.

export const MAX_KEYS_GENEVE = 16711680
export const MAX_KEYS_VXLAN = 4095
export const ENCAPS: Record<string, string> = {
  geneve: 'Geneve on every hypervisor',
  vtep: 'Geneve, plus VXLAN for a VTEP switch',
  vxlan: 'VXLAN between hypervisors',
}
export interface CboverlaySetup { encap: string; networks: number; vxlanOff: boolean }

export function cboverlayParams(params: Params): CboverlaySetup {
  const encap = String(p(params, 'encap', 'geneve'))
  return {
    encap: ENCAPS[encap] ? encap : 'geneve',
    networks: Number(p(params, 'networks', 6000)),
    vxlanOff: Boolean(p(params, 'vxlanOff', false)),
  }
}

export function cboverlayOutcome(s: CboverlaySetup) {
  const vxlanChassis = s.encap !== 'geneve'
  const vxlanMode = vxlanChassis && !s.vxlanOff
  const maxKeys = vxlanMode ? MAX_KEYS_VXLAN : MAX_KEYS_GENEVE
  const keyed = Math.min(s.networks, maxKeys)
  const noKey = s.networks - keyed
  const crossing = s.encap === 'vxlan' ? Math.min(keyed, MAX_KEYS_VXLAN) : keyed
  return {
    vxlanChassis,
    vxlanMode,
    maxKeys,
    keyed,
    noKey,
    crossing,
    broken: s.networks - crossing,
    maxPorts: vxlanMode ? 2047 : 32767,
    inportAcls: !vxlanMode,
    tunnel: s.encap === 'vxlan' ? 'VXLAN' : 'Geneve',
  }
}

/** Neutron writes networks to the northbound DB; ovn-northd gives each a tunnel key; hypervisors tunnel with it. */
export function cboverlayCycle(round: number, ctx: SimContext) {
  const s = cboverlayParams(ctx.params)
  const o = cboverlayOutcome(s)
  ctx.emit({ hops: ['northd', 'sb'], color: COLORS.hit, tag: `keys 1 to ${o.keyed}` })
  if (o.noKey > 0) ctx.emit({ hops: ['northd', 'sb'], color: COLORS.miss, tag: `${o.noKey} without a key`, delay: 0.7 })
  ctx.emit({ hops: ['sb', 'hv'], color: COLORS.sync, tag: 'logical flows', delay: 0.9 })
  ctx.emit({ hops: ['hv', 'hv2'], color: o.broken > 0 ? COLORS.miss : COLORS.hit, tag: o.broken > 0 ? 'key cut to 12 bits' : `${o.tunnel} tunnel`, delay: 1.3 })
  if (o.vxlanChassis && s.encap === 'vtep') ctx.emit({ hops: ['hv', 'vtep'], color: COLORS.request, tag: 'VXLAN VNI', delay: 1.6 })
  if (round % 2 === 0) {
    const msg = o.noKey > 0
      ? `all datapath tunnel ids exhausted: ${o.noKey} of ${s.networks} networks get no key (VXLAN mode, max ${MAX_KEYS_VXLAN})`
      : o.broken > 0
        ? `${o.broken} networks have keys above ${MAX_KEYS_VXLAN}: a VXLAN VNI carries only 12 bits of network id`
        : `${s.networks} networks keyed, up to ${o.maxPorts} ports each${o.vxlanMode ? ' (VXLAN mode)' : ''}`
    ctx.log(o.noKey > 0 ? 'northd' : 'hv', msg, o.noKey > 0 || o.broken > 0 ? 'warn' : 'ok')
  }
  return 2.4
}

export function cboverlayStats(ctx: SimContext): Stat[] {
  const s = cboverlayParams(ctx.params)
  const o = cboverlayOutcome(s)
  return [
    { node: 'sb', label: 'Networks without a key', value: String(o.noKey), num: o.noKey, tone: o.noKey > 0 ? 'bad' : 'good' },
    { node: 'sb', label: 'Networks with a key', value: String(o.keyed), num: o.keyed },
    { node: 'northd', label: 'Networks requested', value: String(s.networks), num: s.networks },
    { node: 'northd', label: 'VXLAN mode', value: o.vxlanMode ? 'On' : 'Off', num: Number(o.vxlanMode), tone: o.vxlanMode ? 'bad' : 'good' },
    { node: 'northd', label: 'Network keys, max', value: String(o.maxKeys), num: o.maxKeys },
    { node: 'northd', label: 'Ports per network, max', value: String(o.maxPorts), num: o.maxPorts },
    { node: 'hv', label: 'Ingress port ACLs', value: o.inportAcls ? 'Supported' : 'Not supported', num: Number(o.inportAcls) },
    { node: 'hv2', label: 'Networks crossing hosts', value: String(o.crossing), num: o.crossing, tone: o.crossing < s.networks ? 'bad' : 'good' },
    { node: 'vtep', label: 'VXLAN chassis', value: o.vxlanChassis ? 'Yes' : 'No', num: Number(o.vxlanChassis) },
  ]
}

export function cboverlayConfig(ctx: SimContext): ConfigFile[] {
  const s = cboverlayParams(ctx.params)
  const o = cboverlayOutcome(s)
  const encapType = s.encap === 'geneve' ? 'geneve' : s.encap === 'vtep' ? 'geneve,vxlan' : 'vxlan'
  return [
    { node: 'hv', path: 'Open_vSwitch external_ids', text: `ovn-encap-type=${encapType}\n${o.vxlanChassis ? 'this chassis has a vxlan encap' : 'no vxlan encap on any chassis'}` },
    { node: 'northd', path: 'NB_Global options', text: `vxlan_mode=${s.vxlanOff ? 'false' : '(not set: on if any chassis has vxlan)'}\nVXLAN mode: ${o.vxlanMode ? 'on' : 'off'}\ndatapath keys 1..${o.maxKeys}, port keys 1..${o.maxPorts}` },
    { node: 'sb', path: 'Datapath_Binding', text: `${o.keyed} rows with a tunnel_key\n${o.noKey > 0 ? `${o.noKey} networks: "all datapath tunnel ids exhausted"` : 'every network has a key'}` },
  ]
}
