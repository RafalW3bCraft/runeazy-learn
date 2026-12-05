import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure SQL Database: a failover group in a region outage ──
//
// Microsoft Learn (Failover groups overview & best practices, Configure a failover group, Active geo-replication,
// Business continuity in Azure SQL Database, az sql failover-group): a failover group replicates some or all
// databases of a logical server to a server in another region, asynchronously, so a forced failover can lose
// transactions committed on the primary but not yet replicated; replication_lag_sec in
// sys.dm_geo_replication_link_status shows how many seconds of commits are at risk. Two failover policies:
// customer managed (recommended; Manual in the CLI, the default) lets you fail over when you notice an outage;
// Microsoft managed (Automatic) lets the Azure SQL service force a failover of every such group in a region after a
// region-level outage, once the grace period (GracePeriodWithDataLossHours, --grace-period in hours, default 1,
// never below 1 hour) has expired; the actual time can vary significantly. Failover groups provide a read-write
// listener, <fog-name>.database.windows.net, a DNS CNAME to the current primary with a 30-second TTL; after a
// failover it points to the new primary. A connection string with the primary server's own name keeps pointing to
// that server. With a customer-managed policy or active geo-replication the documented RTO is typically less than
// 60 seconds. When the outage ends the old primary reconnects as the new secondary; failback is manual.
//
// This example's numbers and simplifications: the primary region (East US) is down for 150 minutes; the on-call
// team decides to force a failover 15 minutes in; the replication lag at the moment of the outage is 2 seconds at
// 300 commits a second, so 600 commits are at risk; Microsoft starts the forced failover exactly when the grace
// period expires, if the region is still down (a grace period equal to or longer than the outage means no
// failover); a failover takes the documented upper figure of 60 seconds (also used once a Microsoft-managed failover starts) and clients pick up the new DNS record one
// TTL (30 seconds) later. An app that uses the server name is counted as down for the whole outage; after a
// failover its server is a secondary until someone fails back, which this model does not count.

export interface AzsqlSetup { policy: string; grace: number; target: string }

export const AZSQL_OUTAGE_MIN = 150
export const AZSQL_ONCALL_MIN = 15
export const AZSQL_FAILOVER_S = 60
export const AZSQL_TTL_S = 30
export const AZSQL_LAG_S = 2
export const AZSQL_COMMITS_PER_S = 300

export function azsqlParams(params: Params): AzsqlSetup {
  return {
    policy: String(p(params, 'policy', 'automatic')),
    grace: Number(p(params, 'grace', 1)),
    target: String(p(params, 'target', 'server')),
  }
}

export function azsqlOutcome(s: AzsqlSetup) {
  const manual = s.policy === 'manual'
  const graceMin = Math.max(1, s.grace) * 60
  const failoverAt = manual ? AZSQL_ONCALL_MIN : graceMin < AZSQL_OUTAGE_MIN ? graceMin : null
  const failedOver = failoverAt !== null
  const switchMin = (AZSQL_FAILOVER_S + AZSQL_TTL_S) / 60
  const listenerDown = failedOver ? failoverAt + switchMin : AZSQL_OUTAGE_MIN
  const listener = s.target === 'listener'
  const downtime = listener ? listenerDown : AZSQL_OUTAGE_MIN
  const lost = failedOver ? AZSQL_LAG_S * AZSQL_COMMITS_PER_S : 0
  return {
    manual, failoverAt, failedOver, listener, downtime, lost, listenerDown,
    graceMin,
    pointsTo: failedOver ? 'West US' : 'East US',
    oldPrimaryRole: failedOver ? 'secondary' : 'primary',
    followed: listener && failedOver,
  }
}

/** Each cycle: a normal commit, the region outage, what the policy does, then a pause. */
export function azsqlCycle(round: number, ctx: SimContext) {
  const s = azsqlParams(ctx.params)
  const o = azsqlOutcome(s)
  const path = o.listener ? ['app', 'fog', 'primary'] : ['app', 'primary']
  const turn = round % 4
  if (turn === 3) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: path, color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['primary', 'secondary'], color: COLORS.sync, tag: `async, ${AZSQL_LAG_S} s behind`, delay: 0.6 })
    ctx.log('primary', `East US primary commits ${AZSQL_COMMITS_PER_S}/s; replication_lag_sec = ${AZSQL_LAG_S}`, 'info')
  } else if (turn === 1) {
    ctx.emit({ hops: path, color: COLORS.request, tag: 'COMMIT', dropAt: path.length - 1, dropTag: 'region down' })
    ctx.log('primary', `East US outage: ${AZSQL_OUTAGE_MIN} min in this example; the last ${AZSQL_LAG_S} s of commits are not in West US`, 'err')
  } else if (o.failedOver) {
    if (o.manual) ctx.emit({ hops: ['oncall', 'fog'], color: COLORS.request, tag: 'set-primary --allow-data-loss' })
    ctx.emit({ hops: ['fog', 'secondary'], color: COLORS.dns, tag: 'listener CNAME moves', delay: o.manual ? 0.6 : 0 })
    if (o.listener) ctx.emit({ hops: ['app', 'fog', 'secondary'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit, delay: 1 })
    else ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'COMMIT', dropAt: 1, dropTag: 'still East US', delay: 1 })
    ctx.log('fog', `${o.manual ? 'customer-managed forced failover' : 'Microsoft-managed forced failover after the grace period'} at ${o.failoverAt} min: ${o.lost} commits lost; ${o.listener ? `app back at ${o.downtime} min` : 'the server name still points to East US'}`, o.listener ? 'warn' : 'err')
  } else {
    ctx.emit({ hops: ['fog', 'primary'], color: COLORS.miss, tag: `grace ${s.grace} h not expired` })
    ctx.emit({ hops: path, color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit, delay: 1 })
    ctx.log('primary', `no failover: East US recovers at ${AZSQL_OUTAGE_MIN} min before the ${s.grace} h grace period ends; no commits lost`, 'warn')
  }
  return 1.3
}

export function azsqlStats(ctx: SimContext): Stat[] {
  const s = azsqlParams(ctx.params)
  const o = azsqlOutcome(s)
  return [
    { node: 'app', label: 'App downtime', value: `${o.downtime} min`, num: o.downtime, tone: o.downtime < 60 ? 'good' : 'bad' },
    { node: 'app', label: 'Connects to', value: o.listener ? 'listener' : 'server name' },
    { node: 'fog', label: 'Failover after', value: o.failedOver ? `${o.failoverAt} min` : 'no failover', num: o.failoverAt ?? 0 },
    { node: 'fog', label: 'Listener points to', value: o.pointsTo },
    { node: 'primary', label: 'Region outage', value: `${AZSQL_OUTAGE_MIN} min`, num: AZSQL_OUTAGE_MIN, tone: 'bad' },
    { node: 'primary', label: 'Old primary becomes', value: o.oldPrimaryRole },
    { node: 'secondary', label: 'Possible data loss', value: `${o.lost} commits`, num: o.lost, tone: o.lost ? 'bad' : 'good' },
    { node: 'secondary', label: 'Replication lag', value: `${AZSQL_LAG_S} s`, num: AZSQL_LAG_S },
    { node: 'oncall', label: 'Team acts after', value: o.manual ? `${AZSQL_ONCALL_MIN} min` : 'no action', num: o.manual ? AZSQL_ONCALL_MIN : 0 },
  ]
}

export function azsqlConfig(ctx: SimContext): ConfigFile[] {
  const s = azsqlParams(ctx.params)
  const o = azsqlOutcome(s)
  return [
    { node: 'fog', path: 'failover group', text: `az sql failover-group create --name orders-fog \\\n  --failover-policy ${o.manual ? 'Manual' : `Automatic --grace-period ${s.grace}`}\nread-write listener: orders-fog.database.windows.net\n(CNAME to the current primary, TTL 30 s)` },
    { node: 'app', path: 'connection string', text: o.listener ? 'Server=tcp:orders-fog.database.windows.net,1433;\n(follows the primary after a failover)' : 'Server=tcp:orders-east.database.windows.net,1433;\n(always the East US server)' },
    { node: 'secondary', path: 'this example', text: `outage ${AZSQL_OUTAGE_MIN} min; failover ${o.failedOver ? `at ${o.failoverAt} min` : 'none'}\nlistener app down ${o.listenerDown} min; server-name app ${AZSQL_OUTAGE_MIN} min\nat risk: ${AZSQL_LAG_S} s x ${AZSQL_COMMITS_PER_S}/s = ${AZSQL_LAG_S * AZSQL_COMMITS_PER_S} commits` },
  ]
}
