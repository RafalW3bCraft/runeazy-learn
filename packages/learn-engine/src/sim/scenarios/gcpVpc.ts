import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── VPC firewall rules in a global VPC network ──
//
// Google Cloud VPC documentation: a VPC network, with its routes and firewall rules, is a global resource and its
// subnets are regional; resources in one network reach each other on internal IPv4 addresses over system-generated
// subnet routes, subject to firewall rules. Cloud NGFW documentation (VPC firewall rules; evaluation order): a rule
// is ingress or egress, allow or deny, with a priority from 0 to 65535 (default 1000). Rules whose targets do not
// match the VM are disregarded, the rest are evaluated from the highest priority (lowest number) down, and when an
// allow and a deny match at the same priority the deny is enforced. If no rule matches, the implied action applies:
// deny for ingress to a VM, allow for egress. A rule applies to every instance in the network unless it names target
// network tags (or target service accounts); an ingress rule can name source network tags, which match the primary
// internal IPv4 address of VMs in the same network. Rules are stateful, so replies to an allowed connection are
// allowed, and they are enforced at each VM.
//
// Here a custom mode network, shop-net, has web-1 at 10.10.0.5 in us-central1 and db-1 at 10.20.0.9 in europe-west1
// (this example's names and ranges; public addresses are documentation ranges). Three connections are tried: HTTPS
// from an internet client to web-1, a query from web-1 to db-1 over internal addresses, and SSH to web-1 from a
// scanner on the internet. Simplifications: only VPC firewall rules are modelled (no hierarchical or network firewall
// policies, which are evaluated around them), every rule here is an IPv4 ingress rule for one TCP port, no egress
// rule exists so the implied allow egress applies, and a tag change is shown as taking effect at once (the
// documentation notes a delay of a few seconds, rarely minutes, for rules that use source tags).

export interface GvpcSetup { tag: string; dbRule: boolean; denyPriority: number }
export type GvpcFlowId = 'https' | 'query' | 'ssh'
export interface GvpcRule { name: string; priority: number; action: 'allow' | 'deny'; port: number; sourceTag?: string; targetTag?: string }
interface Peer { ip: string; tags: string[] }

export const GVPC_DEFAULT_PRIORITY = 1000
export const GVPC_IMPLIED = 'implied deny ingress'

export function gvpcParams(params: Params): GvpcSetup {
  return { tag: String(p(params, 'tag', 'web')), dbRule: Boolean(p(params, 'dbrule', true)), denyPriority: Number(p(params, 'denyprio', 1500)) }
}

/** The ingress rules of shop-net at these settings. A rule without a source tag has source range 0.0.0.0/0. */
export function gvpcRules(s: GvpcSetup): GvpcRule[] {
  const rules: GvpcRule[] = [
    { name: 'allow-https', priority: GVPC_DEFAULT_PRIORITY, action: 'allow', port: 443, targetTag: 'web' },
    { name: 'allow-ssh', priority: GVPC_DEFAULT_PRIORITY, action: 'allow', port: 22 },
    { name: 'deny-ssh', priority: s.denyPriority, action: 'deny', port: 22 },
  ]
  if (s.dbRule) rules.push({ name: 'allow-db-from-web', priority: GVPC_DEFAULT_PRIORITY, action: 'allow', port: 5432, sourceTag: 'web', targetTag: 'db' })
  return rules
}

/** Rules whose target is this VM: all instances, or a target tag the VM carries. */
export function gvpcApplies(rules: GvpcRule[], tags: string[]) {
  return rules.filter((r) => !r.targetTag || tags.includes(r.targetTag))
}

/**
 * Ingress evaluation at one VM: keep the rules that target it and match the packet, take the lowest priority number,
 * and let a deny beat an allow of the same priority. With no match the implied action for ingress to a VM is deny.
 */
export function gvpcEvaluate(rules: GvpcRule[], target: Peer, source: Peer, port: number) {
  const matching = gvpcApplies(rules, target.tags).filter((r) => r.port === port && (!r.sourceTag || source.tags.includes(r.sourceTag)))
  if (!matching.length) return { ok: false, rule: GVPC_IMPLIED, priority: null as number | null }
  const best = Math.min(...matching.map((r) => r.priority))
  const top = matching.filter((r) => r.priority === best)
  const winner = top.find((r) => r.action === 'deny') ?? top[0]
  return { ok: winner.action === 'allow', rule: winner.name, priority: winner.priority as number | null }
}

export function gvpcOutcome(s: GvpcSetup) {
  const rules = gvpcRules(s)
  const web: Peer = { ip: '10.10.0.5', tags: [s.tag] }
  const db: Peer = { ip: '10.20.0.9', tags: ['db'] }
  const outside = (ip: string): Peer => ({ ip, tags: [] })
  const flows = [
    { id: 'https' as GvpcFlowId, wanted: true, ...gvpcEvaluate(rules, web, outside('203.0.113.10'), 443) },
    { id: 'query' as GvpcFlowId, wanted: true, ...gvpcEvaluate(rules, db, web, 5432) },
    { id: 'ssh' as GvpcFlowId, wanted: false, ...gvpcEvaluate(rules, web, outside('198.51.100.7'), 22) },
  ]
  return {
    rules, flows,
    allowed: flows.filter((f) => f.ok).length,
    wanted: flows.filter((f) => f.ok && f.wanted).length,
    sshOpen: flows[2].ok,
    webRules: gvpcApplies(rules, web.tags).length,
    dbRules: gvpcApplies(rules, db.tags).length,
  }
}

const decided = (f: { rule: string; priority: number | null }) => (f.priority === null ? f.rule : `${f.rule} (${f.priority})`)

/** The three connections in turn, then the network's rules reaching both VMs. */
export function gvpcCycle(round: number, ctx: SimContext) {
  const s = gvpcParams(ctx.params)
  const o = gvpcOutcome(s)
  const i = round % 4
  if (i === 3) {
    ctx.emit({ hops: ['net', 'web'], color: COLORS.sync, tag: `${o.webRules} rules apply` })
    ctx.emit({ hops: ['net', 'db'], color: COLORS.sync, tag: `${o.dbRules} rules apply` })
    ctx.log('net', `shop-net is global: ${o.rules.length} ingress rules reach web-1 in us-central1 and db-1 in europe-west1`, 'info')
    return 1.6
  }
  const f = o.flows[i]
  const verdict = `${f.ok ? 'ALLOWED' : 'DENIED'} by ${decided(f)}`
  const drop = f.ok ? {} : { dropAt: 1, dropTag: f.priority === null ? 'implied deny' : f.rule }
  if (f.id === 'https') {
    ctx.emit({ hops: ['client', 'web'], color: COLORS.request, tag: 'HTTPS tcp:443', back: f.ok, backColor: COLORS.hit, backTag: 'reply, tracked', ...drop })
    ctx.log('web', `INGRESS 203.0.113.10 -> 10.10.0.5 tcp:443 ${verdict}`, f.ok ? 'ok' : 'err')
  } else if (f.id === 'query') {
    ctx.emit({ hops: ['web', 'db'], color: COLORS.request, tag: 'query tcp:5432', back: f.ok, backColor: COLORS.hit, backTag: 'reply, tracked', ...drop })
    ctx.log('db', `INGRESS 10.10.0.5 -> 10.20.0.9 tcp:5432 ${verdict}`, f.ok ? 'ok' : 'err')
  } else {
    ctx.emit({ hops: ['scanner', 'web'], color: COLORS.miss, tag: 'SSH tcp:22', back: f.ok, backColor: COLORS.miss, backTag: 'port 22 open', ...drop })
    ctx.log('web', `INGRESS 198.51.100.7 -> 10.10.0.5 tcp:22 ${verdict}`, f.ok ? 'warn' : 'ok')
  }
  return 1.4
}

export function gvpcStats(ctx: SimContext): Stat[] {
  const s = gvpcParams(ctx.params)
  const o = gvpcOutcome(s)
  const [https, query, ssh] = o.flows
  const mark = (ok: boolean) => (ok ? 'allowed' : 'denied')
  const right = o.wanted === 2 && !o.sshOpen
  return [
    { node: 'net', label: 'Connections allowed', value: String(o.allowed), num: o.allowed, tone: right ? 'good' : 'bad' },
    { node: 'net', label: 'Wanted connections', value: `${o.wanted} of 2`, num: o.wanted, tone: o.wanted === 2 ? 'good' : 'bad' },
    { node: 'client', label: 'HTTPS from the internet', value: mark(https.ok), tone: https.ok ? 'good' : 'bad' },
    { node: 'scanner', label: 'SSH from the internet', value: mark(ssh.ok), tone: ssh.ok ? 'bad' : 'good' },
    { node: 'scanner', label: 'SSH decided by', value: decided(ssh) },
    { node: 'db', label: 'Database query', value: mark(query.ok), tone: query.ok ? 'good' : 'bad' },
    { node: 'db', label: 'Query decided by', value: decided(query) },
    { node: 'web', label: 'Rules that apply to web-1', value: String(o.webRules), num: o.webRules },
  ]
}

export function gvpcConfig(ctx: SimContext): ConfigFile[] {
  const s = gvpcParams(ctx.params)
  const o = gvpcOutcome(s)
  const row = (r: GvpcRule) =>
    [r.name.padEnd(18), String(r.priority).padEnd(5), (r.sourceTag ? `tag:${r.sourceTag}` : '0.0.0.0/0').padEnd(10), `${r.action === 'allow' ? 'ALLOW' : 'DENY '} tcp:${String(r.port).padEnd(5)}`, r.targetTag ?? '(all)'].join(' ')
  const sorted = [...o.rules].sort((a, b) => a.priority - b.priority || (a.action === 'deny' ? -1 : 1))
  return [
    {
      node: 'net',
      path: 'ingress firewall rules of shop-net, by priority',
      text: ['NAME               PRIO  SOURCE     ACTION          TARGET_TAGS', ...sorted.map(row), '(no rule matches)  implied action: deny ingress, allow egress'].join('\n'),
    },
    { node: 'net', path: 'subnets and routes of shop-net', text: 'web-subnet  us-central1   10.10.0.0/24  subnet route\ndb-subnet   europe-west1  10.20.0.0/24  subnet route\n0.0.0.0/0   next hop: default internet gateway' },
    { node: 'web', path: 'web-1 (us-central1-a)', text: `internal IPv4 10.10.0.5 (web-subnet)\nexternal IPv4 192.0.2.25 (example)\nnetwork tags: ${s.tag}\nrules that target it: ${gvpcApplies(o.rules, [s.tag]).map((r) => r.name).join(', ')}` },
    { node: 'db', path: 'db-1 (europe-west1-b)', text: `internal IPv4 10.20.0.9 (db-subnet)\nexternal IPv4 none\nnetwork tags: db\nrules that target it: ${gvpcApplies(o.rules, ['db']).map((r) => r.name).join(', ')}` },
  ]
}
