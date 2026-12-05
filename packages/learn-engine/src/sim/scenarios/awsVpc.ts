import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── VPC routing, gateways and network ACLs ──
//
// Amazon VPC User Guide: traffic follows the most specific matching route (longest prefix match), and every route
// table has a local route for the VPC's own range; a subnet whose route table has a route to an internet gateway is a
// public subnet; an internet gateway lets a resource reach, and be reached from, the internet only if it has a public
// IPv4 (or IPv6) address; a public NAT gateway lets instances in private subnets connect out, but they can't receive
// unsolicited inbound connections; network ACLs are evaluated as traffic enters and leaves a subnet and are stateless,
// so responses need their own rule, on the client's ephemeral ports (1024-65535 covers the common clients); security
// groups are stateful. A web instance at 10.0.1.25 in a VPC of 10.0.0.0/16 has three flows: an HTTPS request from an
// internet client, a download from a package mirror, and a query to a database at 10.0.2.40 in another subnet.
// Addresses are documentation ranges.

export type VpcRoute = 'igw' | 'nat' | 'none'
export interface VpcSetup { route: VpcRoute; publicIp: boolean; nacl: boolean }
export type VpcFlowId = 'inbound' | 'download' | 'db'

export function vpcParams(params: Params): VpcSetup {
  return { route: p(params, 'route', 'igw') as VpcRoute, publicIp: Boolean(p(params, 'publicip', true)), nacl: Boolean(p(params, 'nacl', true)) }
}

/** The route the web subnet uses for a destination: the longest matching prefix wins. */
export function vpcRouteFor(s: VpcSetup, dest: string) {
  if (dest.startsWith('10.0.')) return { prefix: '10.0.0.0/16', target: 'local' }
  if (s.route === 'igw') return { prefix: '0.0.0.0/0', target: 'igw-0a1b' }
  if (s.route === 'nat') return { prefix: '0.0.0.0/0', target: 'nat-0c2d' }
  return null
}

export function vpcFlows(s: VpcSetup) {
  const flow = (id: VpcFlowId, ok: boolean, why: string) => ({ id, ok, why })
  const ret = s.nacl ? '' : 'response blocked: the network ACL has no rule for ephemeral ports'
  const inbound = s.route !== 'igw' ? (s.route === 'nat' ? 'a NAT gateway takes no unsolicited inbound connections' : 'no route to an internet gateway')
    : !s.publicIp ? 'no public IPv4 address to reach' : ret
  const download = s.route === 'none' ? 'no route matches 198.51.100.7' : s.route === 'igw' && !s.publicIp ? 'no public IPv4 address: the internet gateway cannot translate it' : ret
  return [
    flow('inbound', !inbound, inbound || 'answered'),
    flow('download', !download, download || (s.route === 'nat' ? 'completed through the NAT gateway' : 'completed through the internet gateway')),
    flow('db', !ret, ret || 'completed over the local route'),
  ]
}

export function vpcOutcome(s: VpcSetup) {
  const flows = vpcFlows(s)
  return { flows, completed: flows.filter((f) => f.ok).length, route: vpcRouteFor(s, '198.51.100.7') }
}

/** The three flows in turn, then a pause. */
export function vpcCycle(round: number, ctx: SimContext) {
  const s = vpcParams(ctx.params)
  const o = vpcOutcome(s)
  const i = round % 4
  if (i === 3) return 1.6
  const f = o.flows[i]
  if (f.id === 'inbound') {
    if (s.route === 'igw' && s.publicIp) ctx.emit({ hops: ['client', 'igw', 'web'], color: COLORS.request, tag: 'HTTPS :443', back: f.ok, backColor: COLORS.hit, ...(f.ok ? {} : { dropAt: 2, dropTag: 'reply blocked' }) })
    else ctx.emit({ hops: ['client', 'igw', 'web'], color: COLORS.request, tag: 'HTTPS :443', dropAt: 1, dropTag: 'unreachable' })
    ctx.log('web', `inbound 203.0.113.10:51544 -> 10.0.1.25:443: ${f.why}`, f.ok ? 'ok' : 'err')
  } else if (f.id === 'download') {
    const hops = s.route === 'nat' ? ['web', 'nat', 'igw', 'mirror'] : ['web', 'igw', 'mirror']
    if (o.route && (s.route === 'nat' || s.publicIp)) ctx.emit({ hops, color: COLORS.request, tag: 'GET package', back: f.ok, backColor: COLORS.hit, ...(f.ok ? {} : { dropAt: hops.length - 1, dropTag: 'reply blocked' }) })
    else ctx.emit({ hops: ['web', 'igw'], color: COLORS.request, tag: 'GET package', dropAt: 0, dropTag: o.route ? 'no public IP' : 'no route' })
    ctx.log('web', `route for 198.51.100.7: ${o.route ? `${o.route.prefix} -> ${o.route.target}` : 'none'}; download ${f.ok ? 'ok' : 'failed'}: ${f.why}`, f.ok ? 'ok' : 'err')
  } else {
    ctx.emit({ hops: ['web', 'db'], color: COLORS.request, tag: 'query :5432', back: f.ok, backColor: COLORS.hit, ...(f.ok ? {} : { dropAt: 1, dropTag: 'reply blocked' }) })
    ctx.log('db', `10.0.1.25 -> 10.0.2.40:5432 via 10.0.0.0/16 local: ${f.why}`, f.ok ? 'ok' : 'err')
  }
  return 1.4
}

export function vpcStats(ctx: SimContext): Stat[] {
  const s = vpcParams(ctx.params)
  const o = vpcOutcome(s)
  const [inbound, download, db] = o.flows
  const mark = (ok: boolean) => (ok ? 'works' : 'fails')
  return [
    { node: 'web', label: 'Flows completed', value: String(o.completed), num: o.completed, tone: o.completed === 3 ? 'good' : 'bad' },
    { node: 'web', label: 'Route to the internet', value: o.route ? `${o.route.target} (${o.route.prefix})` : 'none' },
    { node: 'client', label: 'Inbound HTTPS', value: mark(inbound.ok), tone: inbound.ok ? 'good' : 'bad' },
    { node: 'mirror', label: 'Package download', value: mark(download.ok), tone: download.ok ? 'good' : 'bad' },
    { node: 'db', label: 'Database query', value: mark(db.ok), tone: db.ok ? 'good' : 'bad' },
    { node: 'igw', label: 'ACL reply ports', value: s.nacl ? 'allowed' : 'denied', tone: s.nacl ? 'good' : 'bad' },
    { node: 'nat', label: 'Used by the subnet', value: s.route === 'nat' ? 'yes' : 'no' },
  ]
}

export function vpcConfig(ctx: SimContext): ConfigFile[] {
  const s = vpcParams(ctx.params)
  const routes = ['10.0.0.0/16   local', s.route === 'igw' ? '0.0.0.0/0     igw-0a1b' : s.route === 'nat' ? '0.0.0.0/0     nat-0c2d' : '(no default route)']
  return [
    { node: 'web', path: 'route table of the web subnet (10.0.1.0/24)', text: ['destination   target', ...routes].join('\n') },
    {
      node: 'igw',
      path: 'network ACL of the web subnet',
      text: [
        'inbound   100  TCP 443         0.0.0.0/0   ALLOW',
        s.nacl ? 'inbound   110  TCP 1024-65535  0.0.0.0/0   ALLOW' : '',
        'inbound   *    all             0.0.0.0/0   DENY',
        'outbound  100  TCP 443,5432    0.0.0.0/0   ALLOW',
        s.nacl ? 'outbound  110  TCP 1024-65535  0.0.0.0/0   ALLOW' : '',
        'outbound  *    all             0.0.0.0/0   DENY',
      ].filter(Boolean).join('\n'),
    },
    { node: 'client', path: 'web instance', text: `private IPv4 10.0.1.25\npublic IPv4 ${s.publicIp ? '192.0.2.25 (example)' : 'none'}\nsecurity group: inbound 443 from 0.0.0.0/0 (stateful)` },
  ]
}
