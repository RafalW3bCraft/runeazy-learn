import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure DNS alias records: what a name points at after its resource is deleted ──
//
// Microsoft Learn, "Azure DNS alias records overview", "Azure DNS FAQ", "DNS zones and records overview", "Public IP
// addresses" and "Prevent dangling DNS entries and avoid subdomain takeover": an alias record set (A, AAAA or CNAME)
// references an Azure resource, such as a Standard public IP, a Traffic Manager profile, an Azure CDN endpoint or an
// Azure Front Door endpoint, or another record set in the zone. It changes automatically if the public IP address
// changes or is deleted; when the target is deleted the alias becomes an empty record set. A plain A record holds the
// address as text and keeps returning it until someone edits it: a dangling DNS record. A static public IP's address
// is released when the resource is deleted, cannot be recovered, and Azure assigns addresses from a pool, so the old
// address can later serve another application. New or updated records appear on the Azure DNS name servers within
// 60 seconds; resolvers outside Azure DNS keep cached answers for the record set's TTL (1 to 2,147,483,647 seconds;
// 3600 when the CLI creates a record set without --ttl).
//
// Here app.contoso.com points at a VM's public IP, 203.0.113.10. The team deletes the VM and its public IP. You choose
// a plain A record or an alias record set, the TTL, and how long the plain record waits before someone removes it.
// Simplifications, all this model's: the alias update is given the same 60 seconds as any record change (the docs give
// no separate figure); the worst case is counted, every resolver having cached the answer just before the change, so
// the exposure window is the time Azure DNS still serves the old address plus one TTL; the 1,200 visits an hour, and
// Azure handing 203.0.113.10 to another customer 30 minutes after release, are this example's numbers (Azure publishes
// no reuse timing); visits before the reuse simply fail. Names and addresses are this example's, from documentation
// ranges.

export type AzdnsRecord = 'static' | 'alias'
export interface AzdnsSetup { record: AzdnsRecord; ttl: number; cleanup: number }

export const AZDNS_ADDRESS = '203.0.113.10'
/** Visits a minute to app.contoso.com: 1,200 an hour, this example's. */
export const AZDNS_VISITS_PER_MIN = 20
/** Minutes after release before the address serves another customer, this example's assumption. */
export const AZDNS_REUSE_MIN = 30
/** Seconds for a record change to reach the Azure DNS name servers (documented as within 60 seconds). */
export const AZDNS_PROPAGATE_S = 60

export function azdnsParams(params: Params): AzdnsSetup {
  return {
    record: p(params, 'record', 'static') as AzdnsRecord,
    ttl: Number(p(params, 'ttl', '3600')),
    cleanup: Number(p(params, 'cleanup', '1440')),
  }
}

export function azdnsOutcome(s: AzdnsSetup) {
  // Seconds after the delete that Azure DNS itself still answers with the old address.
  const servedSec = s.record === 'alias' ? AZDNS_PROPAGATE_S : s.cleanup * 60
  // Worst case: a resolver cached the answer just before the change and keeps it for one TTL.
  const windowSec = servedSec + s.ttl
  const windowMin = Math.round(windowSec / 60)
  const toOld = windowMin * AZDNS_VISITS_PER_MIN
  const toStranger = Math.max(0, windowMin - AZDNS_REUSE_MIN) * AZDNS_VISITS_PER_MIN
  return {
    servedMin: Math.round(servedSec / 60),
    windowMin,
    toOld,
    toStranger,
    failed: toOld - toStranger,
    answer: s.record === 'alias' ? 'empty record set' : `A ${AZDNS_ADDRESS}`,
    dangling: s.record === 'static',
  }
}

const RECORD: Record<AzdnsRecord, string> = { static: 'A record', alias: 'alias record set' }

/** One cycle: a lookup before the delete, the delete, cached answers, the reused address, the end of the window. */
export function azdnsCycle(round: number, ctx: SimContext) {
  const s = azdnsParams(ctx.params)
  const o = azdnsOutcome(s)
  const turn = round % 6
  if (turn === 5) return 1.6
  if (turn === 0) {
    ctx.emit({ hops: ['users', 'resolver', 'azdns'], color: COLORS.request, tag: 'app.contoso.com A?', back: true, backColor: COLORS.hit, backTag: `${AZDNS_ADDRESS}, TTL ${s.ttl}` })
    ctx.emit({ hops: ['users', 'vm'], color: COLORS.request, tag: `GET ${AZDNS_ADDRESS}`, back: true, backColor: COLORS.hit, backTag: '200 OK', delay: 1.2 })
    ctx.log('azdns', `app.contoso.com ${s.ttl} IN A ${AZDNS_ADDRESS} (${RECORD[s.record]})`, 'info')
    return 2
  }
  if (turn === 1) {
    ctx.log('vm', `public IP pip-app deleted: ${AZDNS_ADDRESS} released to the Azure pool`, 'warn')
    if (s.record === 'alias') {
      ctx.emit({ hops: ['vm', 'azdns'], color: COLORS.sync, tag: 'target deleted' })
      ctx.log('azdns', 'alias record set app: target gone, now an empty record set', 'ok')
    } else {
      ctx.log('azdns', `A record app still holds ${AZDNS_ADDRESS}: a dangling record for ${o.servedMin} min, until removed by hand`, 'err')
    }
    return 1.4
  }
  if (turn === 2) {
    ctx.emit({ hops: ['users', 'resolver'], color: COLORS.request, tag: 'app.contoso.com A?', back: true, backColor: COLORS.miss, backTag: `cached ${AZDNS_ADDRESS}` })
    ctx.emit({ hops: ['users', 'vm'], color: COLORS.request, tag: `GET ${AZDNS_ADDRESS}`, dropAt: 1, dropTag: 'no reply', delay: 1 })
    ctx.log('resolver', `answers from its cache for up to ${s.ttl} s after it last asked`, 'warn')
    return 2
  }
  if (turn === 3) {
    if (o.toStranger) {
      ctx.emit({ hops: ['users', 'stranger'], color: COLORS.error, tag: `GET ${AZDNS_ADDRESS}`, back: true, backColor: COLORS.error, backTag: 'their page' })
      ctx.log('stranger', `another customer's resource got ${AZDNS_ADDRESS} after ${AZDNS_REUSE_MIN} min: up to ${o.toStranger} of your visits reach it`, 'err')
    } else {
      ctx.emit({ hops: ['users', 'resolver', 'azdns'], color: COLORS.request, tag: 'app.contoso.com A?', back: true, backColor: COLORS.hit, backTag: o.answer })
      ctx.log('stranger', `${AZDNS_ADDRESS} reused after ${AZDNS_REUSE_MIN} min, but every cached answer expired after ${o.windowMin} min: no visits`, 'ok')
    }
    return 2
  }
  ctx.log('users', `exposure window ${o.windowMin} min: up to ${o.toOld} visits to ${AZDNS_ADDRESS}, ${o.failed} failed, ${o.toStranger} to a stranger`, o.toStranger ? 'err' : 'ok')
  return 1.4
}

export function azdnsStats(ctx: SimContext): Stat[] {
  const s = azdnsParams(ctx.params)
  const o = azdnsOutcome(s)
  return [
    { node: 'users', label: 'Visits to a stranger', value: String(o.toStranger), num: o.toStranger, tone: o.toStranger ? 'bad' : 'good' },
    { node: 'users', label: 'Failed visits', value: String(o.failed), num: o.failed },
    { node: 'resolver', label: 'Cached for up to', value: `${s.ttl} s`, num: s.ttl },
    { node: 'azdns', label: 'Answer after delete', value: o.answer, tone: o.dangling ? 'bad' : 'good' },
    { node: 'azdns', label: 'Old answer served', value: `${o.servedMin} min`, num: o.servedMin, tone: o.dangling ? 'bad' : 'good' },
    { node: 'vm', label: 'Exposure window', value: `${o.windowMin} min`, num: o.windowMin, tone: o.toStranger ? 'bad' : 'good' },
    { node: 'stranger', label: 'Reuses the address after', value: `${AZDNS_REUSE_MIN} min`, num: AZDNS_REUSE_MIN },
  ]
}

export function azdnsConfig(ctx: SimContext): ConfigFile[] {
  const s = azdnsParams(ctx.params)
  const o = azdnsOutcome(s)
  const zone = s.record === 'alias'
    ? `app  ${s.ttl}  A  alias -> public IP pip-app\n  targetResource: .../publicIPAddresses/pip-app\nafter the delete: app  ${s.ttl}  A  (empty record set)`
    : `app  ${s.ttl}  IN  A  ${AZDNS_ADDRESS}\nafter the delete: unchanged until someone\nremoves it, ${o.servedMin} min in this example`
  return [
    { node: 'azdns', path: 'zone contoso.com, record set app', text: zone },
    { node: 'vm', path: 'this example', text: `Azure DNS serves the old address: ${o.servedMin} min\n+ one TTL in resolver caches: ${s.ttl} s\n= exposure window ${o.windowMin} min, ${AZDNS_VISITS_PER_MIN} visits a minute\naddress reused after ${AZDNS_REUSE_MIN} min: ${o.toStranger} visits to a stranger` },
  ]
}
