import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Network security groups on a subnet and a network interface ──
//
// Microsoft Learn, "Azure network security groups overview": a network security group (NSG) holds security rules
// that allow or deny inbound or outbound traffic. Each rule has a priority between 100 and 4096; rules are processed
// in priority order, lower numbers first, and once traffic matches a rule processing stops. Two rules can't share a
// priority and direction. Every NSG gets default rules that can't be removed but can be overridden by rules with
// higher priority: inbound AllowVNetInBound (65000, VirtualNetwork to VirtualNetwork), AllowAzureLoadBalancerInBound
// (65001) and DenyAllInbound (65500). A flow record makes an NSG stateful: replies to an allowed connection need no
// rule of their own. "How network security groups filter network traffic": an NSG can be associated with a subnet,
// a network interface (NIC), or both. For inbound traffic Azure processes the subnet's NSG first, then the NIC's; if
// the subnet NSG denies, the NIC NSG never sees the traffic, and to let a port through both must allow it. The same
// order applies to traffic inside a subnet, and by default VMs in a virtual network reach each other through
// AllowVNetInBound. Microsoft's tip: associate an NSG with the subnet or the NIC, not both.
//
// Here a virtual network 10.0.0.0/16 has a web VM at 10.0.1.4 in snet-web, whose subnet has nsg-web-subnet with a
// custom Allow-HTTPS rule (priority 300, Internet to port 443), and a jump box at 10.0.2.4 in snet-mgmt (this
// example's names and ranges; public addresses are documentation ranges). Three inbound connections to the web VM
// are tried: HTTPS from an internet client, SSH from the jump box, and SSH from an internet scanner. The learner
// chooses what NSG the web VM's NIC has, whether the subnet NSG also gets a custom Deny-Everything rule, and that
// rule's priority. Simplifications: only inbound rules for TCP are modelled; outbound rules, application security
// groups, Virtual Network Manager security admin rules and the platform addresses 168.63.129.16 and 169.254.169.254
// are left out; no public IP or load balancer details are modelled (the client is assumed able to reach the VM's
// address); the AzureLoadBalancer rule is listed but no probe traffic is sent.

export type AzvnetNic = 'none' | 'defaults' | 'https'
export interface AzvnetSetup { nic: AzvnetNic; denyAll: boolean; priority: number }
export type AzvnetSource = 'Internet' | 'VirtualNetwork' | 'AzureLoadBalancer' | '*'
export interface AzvnetRule { name: string; priority: number; access: 'Allow' | 'Deny'; source: AzvnetSource; port: number | '*'; isDefault?: boolean }
export type AzvnetFlowId = 'https' | 'jump' | 'ssh'
export type AzvnetLayer = 'subnet' | 'nic'

export const AZVNET_HTTPS_PRIORITY = 300
export const AZVNET_DEFAULT_INBOUND: AzvnetRule[] = [
  { name: 'AllowVNetInBound', priority: 65000, access: 'Allow', source: 'VirtualNetwork', port: '*', isDefault: true },
  { name: 'AllowAzureLoadBalancerInBound', priority: 65001, access: 'Allow', source: 'AzureLoadBalancer', port: '*', isDefault: true },
  { name: 'DenyAllInbound', priority: 65500, access: 'Deny', source: '*', port: '*', isDefault: true },
]
const ALLOW_HTTPS: AzvnetRule = { name: 'Allow-HTTPS', priority: AZVNET_HTTPS_PRIORITY, access: 'Allow', source: 'Internet', port: 443 }

export function azvnetParams(params: Params): AzvnetSetup {
  return { nic: String(p(params, 'nic', 'defaults')) as AzvnetNic, denyAll: Boolean(p(params, 'denyall', false)), priority: Number(p(params, 'prio', 4000)) }
}

/** Inbound rules of nsg-web-subnet, sorted by priority: the custom rules, then the three default rules. */
export function azvnetSubnetRules(s: AzvnetSetup): AzvnetRule[] {
  const custom: AzvnetRule[] = [ALLOW_HTTPS]
  if (s.denyAll) custom.push({ name: 'Deny-Everything', priority: s.priority, access: 'Deny', source: '*', port: '*' })
  return [...custom, ...AZVNET_DEFAULT_INBOUND].sort((a, b) => a.priority - b.priority)
}

/** Inbound rules of nsg-web-nic, or null when the NIC has no NSG. */
export function azvnetNicRules(s: AzvnetSetup): AzvnetRule[] | null {
  if (s.nic === 'none') return null
  return s.nic === 'https' ? [ALLOW_HTTPS, ...AZVNET_DEFAULT_INBOUND] : [...AZVNET_DEFAULT_INBOUND]
}

/** One NSG: walk the rules in priority order and stop at the first that matches the source and port. */
export function azvnetEvaluate(rules: AzvnetRule[], source: AzvnetSource, port: number) {
  let checked = 0
  for (const r of rules) {
    checked++
    if ((r.source === '*' || r.source === source) && (r.port === '*' || r.port === port)) return { allow: r.access === 'Allow', rule: r.name, priority: r.priority, checked }
  }
  return { allow: false, rule: 'none', priority: 0, checked }
}

export interface AzvnetVerdict { allow: boolean; rule: string; priority: number; checked: number }
export interface AzvnetFlow { id: AzvnetFlowId; wanted: boolean; ok: boolean; at: AzvnetLayer; rule: string; priority: number; checked: number; subnet: AzvnetVerdict; nic: AzvnetVerdict | null }

/** Inbound: the subnet NSG first; only traffic it allows goes on to the NIC NSG, if there is one. */
export function azvnetFlow(s: AzvnetSetup, id: AzvnetFlowId, source: AzvnetSource, port: number, wanted: boolean): AzvnetFlow {
  const subnet = azvnetEvaluate(azvnetSubnetRules(s), source, port)
  const nicRules = azvnetNicRules(s)
  const nic = subnet.allow && nicRules ? azvnetEvaluate(nicRules, source, port) : null
  const last = nic ?? subnet
  return { id, wanted, ok: subnet.allow && (nic ? nic.allow : true), at: nic ? 'nic' : 'subnet', rule: last.rule, priority: last.priority, checked: subnet.checked + (nic?.checked ?? 0), subnet, nic }
}

export function azvnetOutcome(s: AzvnetSetup) {
  const flows = [
    azvnetFlow(s, 'https', 'Internet', 443, true),
    azvnetFlow(s, 'jump', 'VirtualNetwork', 22, true),
    azvnetFlow(s, 'ssh', 'Internet', 22, false),
  ]
  return {
    flows,
    allowed: flows.filter((f) => f.ok).length,
    wanted: flows.filter((f) => f.ok && f.wanted).length,
    sshOpen: flows[2].ok,
    httpsChecked: flows[0].checked,
    customRules: azvnetSubnetRules(s).filter((r) => !r.isDefault).length,
  }
}

const named = (v: { rule: string; priority: number }) => `${v.rule} (${v.priority})`
const where = (f: AzvnetFlow) => (f.at === 'nic' ? 'NIC NSG' : 'subnet NSG')

/** The three connections in turn, then a pause. Replies to allowed connections return on the flow record. */
export function azvnetCycle(round: number, ctx: SimContext) {
  const s = azvnetParams(ctx.params)
  const o = azvnetOutcome(s)
  const i = round % 4
  if (i === 3) return 1.6
  const f = o.flows[i]
  const path = f.id === 'jump' ? ['jump', 'subnet', 'nic', 'web'] : ['internet', 'subnet', 'nic', 'web']
  const dropAt = f.ok ? {} : { dropAt: f.at === 'subnet' ? 1 : 2, dropTag: f.rule }
  const verdict = `${f.ok ? 'allowed' : 'denied'} by ${named(f)} in the ${where(f)}`
  if (f.id === 'https') {
    ctx.emit({ hops: path, color: COLORS.request, tag: 'HTTPS tcp/443', back: f.ok, backColor: COLORS.hit, backTag: 'reply, flow record', ...dropAt })
    ctx.log('web', `inbound 203.0.113.10 -> 10.0.1.4:443 ${verdict}`, f.ok ? 'ok' : 'err')
  } else if (f.id === 'jump') {
    ctx.emit({ hops: path, color: COLORS.request, tag: 'SSH tcp/22', back: f.ok, backColor: COLORS.hit, backTag: 'reply, flow record', ...dropAt })
    ctx.log('jump', `inbound 10.0.2.4 -> 10.0.1.4:22 ${verdict}`, f.ok ? 'ok' : 'err')
  } else {
    ctx.emit({ hops: path, color: COLORS.miss, tag: 'SSH tcp/22', back: f.ok, backColor: COLORS.miss, backTag: 'port 22 open', ...dropAt })
    ctx.log('internet', `inbound 198.51.100.7 -> 10.0.1.4:22 ${verdict}`, f.ok ? 'warn' : 'ok')
  }
  return 1.4
}

export function azvnetStats(ctx: SimContext): Stat[] {
  const s = azvnetParams(ctx.params)
  const o = azvnetOutcome(s)
  const [https, jump, ssh] = o.flows
  const mark = (ok: boolean) => (ok ? 'allowed' : 'denied')
  const nicOnHttps = s.nic === 'none' ? 'no NSG' : https.nic ? named(https.nic) : 'not reached'
  return [
    { node: 'web', label: 'Wanted flows allowed', value: `${o.wanted} of 2`, num: o.wanted, tone: o.wanted === 2 ? 'good' : 'bad' },
    { node: 'web', label: 'Rules checked for HTTPS', value: String(o.httpsChecked), num: o.httpsChecked },
    { node: 'internet', label: 'HTTPS from the internet', value: mark(https.ok), tone: https.ok ? 'good' : 'bad' },
    { node: 'internet', label: 'SSH from the internet', value: mark(ssh.ok), tone: ssh.ok ? 'bad' : 'good' },
    { node: 'subnet', label: 'Subnet NSG on HTTPS', value: named(https.subnet), tone: https.subnet.allow ? 'good' : 'bad' },
    { node: 'subnet', label: 'Custom rules in subnet NSG', value: String(o.customRules), num: o.customRules },
    { node: 'nic', label: 'NIC NSG on HTTPS', value: nicOnHttps, tone: https.nic && !https.nic.allow ? 'bad' : undefined },
    { node: 'jump', label: 'SSH from the jump box', value: mark(jump.ok), tone: jump.ok ? 'good' : 'bad' },
    { node: 'jump', label: 'Jump SSH decided by', value: named(jump) },
  ]
}

const row = (r: AzvnetRule) =>
  [String(r.priority).padEnd(6), r.name.padEnd(30), r.source.padEnd(15), String(r.port).padEnd(5), r.access].join(' ')
const table = (rules: AzvnetRule[]) => ['PRIO   NAME                           SOURCE          PORT  ACCESS', ...rules.map(row)].join('\n')

export function azvnetConfig(ctx: SimContext): ConfigFile[] {
  const s = azvnetParams(ctx.params)
  const nic = azvnetNicRules(s)
  return [
    { node: 'subnet', path: 'nsg-web-subnet inbound rules (on snet-web)', text: table(azvnetSubnetRules(s)) },
    { node: 'nic', path: 'nsg-web-nic inbound rules (on the web VM NIC)', text: nic ? table(nic) : '(no network security group on this NIC:\n only the subnet NSG filters its traffic)' },
    { node: 'web', path: 'web VM', text: 'private IPv4 10.0.1.4 (snet-web 10.0.1.0/24)\nvirtual network 10.0.0.0/16\ninbound order: subnet NSG, then NIC NSG' },
    { node: 'jump', path: 'jump box', text: 'private IPv4 10.0.2.4 (snet-mgmt 10.0.2.0/24)\nsame virtual network: matches the VirtualNetwork tag' },
  ]
}
