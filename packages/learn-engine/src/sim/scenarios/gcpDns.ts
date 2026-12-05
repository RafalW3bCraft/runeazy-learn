import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Which zone answers a name in Cloud DNS ──
//
// Cloud DNS documentation, "Name resolution order", "DNS zones overview" and "Key terms": a public zone is visible to
// the internet; a private zone can be queried only from the VPC networks authorised for it, through the metadata
// server 169.254.169.254. For a VM, Cloud DNS walks the VPC name resolution order: an outbound server policy's
// alternative name servers (if the network has one, every query goes there), then response policy rules, then the
// managed private zones authorised for the network, where the zone that matches the longest suffix of the name is
// used, then Compute Engine internal DNS, then public DNS. If the most specific zone is a private zone, its record
// is returned, or NXDOMAIN when it has none, even if a public zone has the record. If it is a forwarding zone, the
// query goes to the zone's forwarding targets (SERVFAIL when none responds). A private zone may overlap a public
// zone, which gives split horizon DNS: one name, different answers by network.
//
// Here a team owns example.com: a public zone holds www and api, an internal load balancer for api sits at
// 10.128.0.20, and an on-premises name server at 192.168.10.2 knows db.corp.example.com. Three names are looked up
// from a place you choose. Simplifications: neither network has an outbound server policy or a response policy; only
// A records, so no CNAME chasing; none of the names is a Compute Engine internal DNS name; peering zones are not
// modelled; the forwarding target always responds; caches and TTLs are ignored; from the internet the client's own
// recursive resolver is drawn as part of the one hop to Cloud DNS's public name servers; matching the forwarding
// zone and sending the query to its target are drawn as two trips from Cloud DNS. Names and addresses are
// this example's, from documentation ranges.

export type GdnsZone = 'wide' | 'narrow' | 'none'
export type GdnsFrom = 'vpca' | 'vpcb' | 'internet'
export interface GdnsSetup { zone: GdnsZone; fwd: boolean; from: GdnsFrom }
export type GdnsBy = 'private' | 'forwarding' | 'public'

export const GDNS_NAMES = ['api.example.com', 'www.example.com', 'db.corp.example.com'] as const
export const GDNS_PUBLIC: Record<string, string> = { 'www.example.com': '203.0.113.10', 'api.example.com': '203.0.113.20' }
export const GDNS_PRIVATE: Record<string, string> = { 'api.example.com': '10.128.0.20' }
export const GDNS_ONPREM: Record<string, string> = { 'db.corp.example.com': '192.168.10.5' }
export const GDNS_TARGET = '192.168.10.2'
const FROM: Record<GdnsFrom, string> = { vpca: 'VM in vpc-a', vpcb: 'VM in vpc-b', internet: 'internet client' }

export function gdnsParams(params: Params): GdnsSetup {
  return { zone: p(params, 'zone', 'wide') as GdnsZone, fwd: Boolean(p(params, 'fwd', false)), from: p(params, 'from', 'vpca') as GdnsFrom }
}

/** The managed private zones the asking network is authorised for. Only vpc-a has any. */
export function gdnsZones(s: GdnsSetup) {
  if (s.from !== 'vpca') return []
  const zones: { origin: string; kind: 'private' | 'forwarding' }[] = []
  if (s.zone === 'wide') zones.push({ origin: 'example.com', kind: 'private' })
  if (s.zone === 'narrow') zones.push({ origin: 'api.example.com', kind: 'private' })
  if (s.fwd) zones.push({ origin: 'corp.example.com', kind: 'forwarding' })
  return zones
}

/** One lookup: the authorised zone with the longest matching suffix answers; with no match, public DNS does. */
export function gdnsResolve(s: GdnsSetup, name: string) {
  const match = gdnsZones(s)
    .filter((z) => name === z.origin || name.endsWith('.' + z.origin))
    .sort((a, b) => b.origin.length - a.origin.length)[0]
  if (!match) return { name, by: 'public' as GdnsBy, zone: 'example.com', answer: GDNS_PUBLIC[name] ?? null }
  if (match.kind === 'forwarding') return { name, by: 'forwarding' as GdnsBy, zone: match.origin, answer: GDNS_ONPREM[name] ?? null }
  return { name, by: 'private' as GdnsBy, zone: match.origin, answer: GDNS_PRIVATE[name] ?? null }
}

export function gdnsOutcome(s: GdnsSetup) {
  const answers = GDNS_NAMES.map((name) => gdnsResolve(s, name))
  const count = (by: GdnsBy) => answers.filter((a) => a.by === by).length
  return {
    answers,
    resolved: answers.filter((a) => a.answer).length,
    nxdomain: answers.filter((a) => !a.answer).length,
    zones: gdnsZones(s).length,
    fromPrivate: count('private'),
    forwarded: count('forwarding'),
    fromPublic: count('public'),
  }
}

const SOURCE: Record<GdnsBy, string> = { private: 'private', forwarding: 'on-prem', public: 'public' }
const NO_RECORD: Record<GdnsBy, string> = { private: 'private zone', forwarding: 'on-prem', public: 'public DNS' }

/** What the client sees for one name: "private: 10.128.0.20" or "NXDOMAIN, private zone". */
export function gdnsShown(a: { by: GdnsBy; answer: string | null }) {
  return a.answer ? `${SOURCE[a.by]}: ${a.answer}` : `NXDOMAIN, ${NO_RECORD[a.by]}`
}

/** The three names in turn, then a pause. */
export function gdnsCycle(round: number, ctx: SimContext) {
  const s = gdnsParams(ctx.params)
  const o = gdnsOutcome(s)
  const i = round % 4
  if (i === 3) return 1.6
  const a = o.answers[i]
  const inside = s.from === 'vpca'
  ctx.emit({ hops: ['vm', 'dns'], color: COLORS.request, tag: `${a.name}?` })
  const found = a.answer ? COLORS.hit : COLORS.miss
  if (a.by === 'private') ctx.emit({ hops: ['dns', 'private'], color: COLORS.request, tag: `zone ${a.zone}`, back: true, backColor: found, backTag: a.answer ?? 'no such record', delay: 0.4 })
  else if (a.by === 'forwarding') {
    ctx.emit({ hops: ['dns', 'private'], color: COLORS.request, tag: `zone ${a.zone}`, back: true, backColor: COLORS.sync, backTag: 'forwarding zone', delay: 0.4 })
    ctx.emit({ hops: ['dns', 'onprem'], color: COLORS.request, tag: `forwarded to ${GDNS_TARGET}`, back: true, backColor: found, backTag: a.answer ?? 'no such record', delay: 1.1 })
  } else ctx.emit({ hops: ['dns', 'public'], color: COLORS.request, tag: 'public zone example.com', back: true, backColor: found, backTag: a.answer ?? 'no such record', delay: 0.4 })
  ctx.emit({ hops: ['dns', 'vm'], color: a.answer ? COLORS.hit : COLORS.error, tag: a.answer ?? 'NXDOMAIN', reply: true, delay: a.by === 'forwarding' ? 1.9 : 1.1 })
  const how = a.by === 'private' ? `private zone ${a.zone} is the longest matching suffix`
    : a.by === 'forwarding' ? `forwarding zone ${a.zone} is the longest matching suffix, sent to ${GDNS_TARGET}`
    : s.from === 'internet' ? 'public zone example.com' : `no zone authorised for ${s.from === 'vpca' ? 'vpc-a' : 'vpc-b'} matches, public DNS`
  ctx.log('dns', `${a.name} A from ${FROM[s.from]}: ${how} -> ${a.answer ?? 'NXDOMAIN'}`, a.answer ? 'ok' : inside ? 'err' : 'warn')
  return a.by === 'forwarding' ? 2.2 : 1.5
}

export function gdnsStats(ctx: SimContext): Stat[] {
  const s = gdnsParams(ctx.params)
  const o = gdnsOutcome(s)
  const inside = s.from === 'vpca'
  const [api, www, db] = o.answers
  // Inside vpc-a a missing answer is a fault, and api by its public address works but is not the internal path.
  const tone = (a: { name: string; by: GdnsBy; answer: string | null }) => (!a.answer ? (inside ? 'bad' : 'neutral') : inside && a.name === 'api.example.com' && a.by === 'public' ? 'neutral' : 'good')
  return [
    { node: 'vm', label: 'Names resolved', value: `${o.resolved} of 3`, num: o.resolved, ...(inside ? { tone: o.resolved === 3 ? 'good' as const : 'bad' as const } : {}) },
    { node: 'vm', label: 'api.example.com', value: gdnsShown(api), tone: tone(api) },
    { node: 'vm', label: 'www.example.com', value: gdnsShown(www), tone: tone(www) },
    { node: 'vm', label: 'db.corp.example.com', value: gdnsShown(db), tone: tone(db) },
    { node: 'dns', label: 'NXDOMAIN answers', value: String(o.nxdomain), num: o.nxdomain, ...(inside ? { tone: o.nxdomain ? 'bad' as const : 'good' as const } : {}) },
    { node: 'dns', label: 'Zones for this network', value: String(o.zones), num: o.zones },
    { node: 'private', label: 'Private zone lookups', value: String(o.fromPrivate), num: o.fromPrivate },
    { node: 'onprem', label: 'Forwarded to on-prem', value: String(o.forwarded), num: o.forwarded },
    { node: 'public', label: 'Public DNS lookups', value: String(o.fromPublic), num: o.fromPublic },
  ]
}

export function gdnsConfig(ctx: SimContext): ConfigFile[] {
  const s = gdnsParams(ctx.params)
  const o = gdnsOutcome(s)
  const zones = [
    s.zone === 'wide' ? 'shop-private  example.com.       private     vpc-a\n  api.example.com.  A  300  10.128.0.20' : '',
    s.zone === 'narrow' ? 'api-private   api.example.com.   private     vpc-a\n  api.example.com.  A  300  10.128.0.20' : '',
    s.fwd ? `corp-forward  corp.example.com.  forwarding  vpc-a\n  forwarding targets: ${GDNS_TARGET}` : '',
  ].filter(Boolean)
  return [
    { node: 'private', path: 'managed private zones authorised for vpc-a', text: zones.length ? zones.join('\n') : '(none: vpc-a is in no private zone\'s network list)' },
    { node: 'public', path: 'public zone example.com.', text: 'www.example.com.  A  300  203.0.113.10\napi.example.com.  A  300  203.0.113.20' },
    { node: 'onprem', path: 'on-premises zone corp.example.com (this example)', text: `name server ${GDNS_TARGET}, reached over Cloud VPN\ndb.corp.example.com.  A  300  192.168.10.5` },
    { node: 'dns', path: `lookups from the ${FROM[s.from]}`, text: o.answers.map((a) => `${a.name}\n  ${a.by === 'public' ? 'public DNS' : `${a.by} zone ${a.zone}`} -> ${a.answer ?? 'NXDOMAIN'}`).join('\n') },
  ]
}
