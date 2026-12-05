import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Cloud SQL for PostgreSQL: the connection limit and Managed Connection Pooling ──
//
// Cloud SQL documentation (Configure database flags, Quotas and limits, Manage database connections, Managed
// Connection Pooling overview, Connect from Cloud Run): the max_connections flag limits concurrent connections, and
// its default depends on the instance's memory: 25 (tiny), 50 (small), 100 from 3.75 GB, 200 from 6 GB, 400 from
// 7.5 GB, 500 from 15 GB, 600 from 30 GB, 800 from 60 GB and 1,000 from 120 GB. PostgreSQL creates a process for each
// connection. When the limit is reached new connections fail with "remaining connection slots are reserved".
// Each Cloud Run instance opens its own connections, so the total grows as the service scales. With Managed
// Connection Pooling (Cloud SQL Enterprise Plus edition) clients connect to a connection pooler on port 6432; there
// is 1 pooler per 4 vCPUs, at least 1; each pooler opens at most max_pool_size (default 50) server connections per
// database and user pair, accepts up to max_client_connections (default 5,000) clients, and in the default
// transaction mode returns a server connection to the pool after each transaction. A client that finds the pool
// full waits, up to query_wait_timeout (default 120 seconds).
//
// This example's numbers and simplifications: an API on Cloud Run where every instance keeps a client pool of 10
// connections, all open during a spike, and has 1 transaction in flight at any moment; one database and one user,
// so one pool per pooler; clients spread evenly over the poolers; the flags keep their defaults. The few
// connections PostgreSQL reserves for superusers and Cloud SQL's own internal connections are not counted, so the
// model fills the limit exactly. Memory per connection is not modelled; Google publishes no figure for it.

export interface GsqlSetup { machine: string; instances: number; pooled: boolean }

/** Cloud SQL Enterprise Plus edition, N2 machine series: vCPUs and memory in GB. */
export const GSQL_MACHINES: Record<string, { name: string; vcpus: number; memory: number }> = {
  'N-2': { name: 'db-perf-optimized-N-2', vcpus: 2, memory: 16 },
  'N-4': { name: 'db-perf-optimized-N-4', vcpus: 4, memory: 32 },
  'N-8': { name: 'db-perf-optimized-N-8', vcpus: 8, memory: 64 },
}
export const GSQL_CLIENT_POOL = 10
export const GSQL_BUSY = 1
export const GSQL_MAX_POOL_SIZE = 50
export const GSQL_MAX_CLIENT_CONNECTIONS = 5000
export const GSQL_QUERY_WAIT_TIMEOUT = 120

/** The default max_connections for an instance with this much memory, from the Cloud SQL flags table. */
export function gsqlDefaultMaxConnections(memoryGb: number) {
  if (memoryGb < 1) return 25
  if (memoryGb < 3.75) return 50
  if (memoryGb < 6) return 100
  if (memoryGb < 7.5) return 200
  if (memoryGb < 15) return 400
  if (memoryGb < 30) return 500
  if (memoryGb < 60) return 600
  if (memoryGb < 120) return 800
  return 1000
}

/** Managed Connection Pooling runs 1 connection pooler for every 4 vCPUs, with a minimum of 1. */
export function gsqlPoolers(vcpus: number) {
  return Math.max(1, Math.floor(vcpus / 4))
}

export function gsqlParams(params: Params): GsqlSetup {
  return { machine: String(p(params, 'machine', 'N-2')), instances: Number(p(params, 'instances', 70)), pooled: Boolean(p(params, 'pooled', false)) }
}

export function gsqlOutcome(s: GsqlSetup) {
  const m = GSQL_MACHINES[s.machine] ?? GSQL_MACHINES['N-2']
  const limit = gsqlDefaultMaxConnections(m.memory)
  const poolers = gsqlPoolers(m.vcpus)
  const clients = s.instances * GSQL_CLIENT_POOL
  const busy = s.instances * GSQL_BUSY
  const poolLimit = Math.min(limit, poolers * GSQL_MAX_POOL_SIZE)
  const server = s.pooled ? Math.min(busy, poolLimit) : Math.min(clients, limit)
  const refused = s.pooled ? Math.max(0, clients - poolers * GSQL_MAX_CLIENT_CONNECTIONS) : clients - server
  const waiting = s.pooled ? busy - server : 0
  return {
    limit, poolers: s.pooled ? poolers : 0, clients, busy, poolLimit, server, refused, waiting,
    idle: server - Math.min(busy, server),
    state: refused ? 'errors' : waiting ? 'slow replies' : 'normal replies',
  }
}

/** Each cycle: the scaled-out service opens its connections, then the connection metric is sampled, then a pause. */
export function gsqlCycle(round: number, ctx: SimContext) {
  const s = gsqlParams(ctx.params)
  const o = gsqlOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['users', 'run'], color: COLORS.request, tag: `${s.instances} instances busy` })
    if (s.pooled) {
      ctx.emit({ hops: ['run', 'pooler'], color: COLORS.request, tag: `${o.clients} clients`, back: true, backColor: o.waiting ? COLORS.miss : COLORS.hit, delay: 0.4 })
      ctx.emit({ hops: ['pooler', 'db'], color: COLORS.request, tag: `${o.server} server conns`, back: true, backColor: COLORS.hit, delay: 0.8 })
      ctx.log('pooler', `${o.clients} client connections on ${o.poolers} pooler${o.poolers > 1 ? 's' : ''}; ${o.busy} transactions share ${o.server} server connections${o.waiting ? `; ${o.waiting} wait for one (pool limit ${o.poolLimit})` : ''}`, o.waiting ? 'warn' : 'ok')
    } else {
      ctx.emit({ hops: ['run', 'db'], color: COLORS.request, tag: `${o.clients} connections`, back: true, backColor: COLORS.hit, delay: 0.4 })
      if (o.refused) {
        ctx.emit({ hops: ['db', 'run'], color: COLORS.error, tag: `${o.refused} refused`, reply: true, delay: 1 })
        ctx.emit({ hops: ['run', 'users'], color: COLORS.error, tag: 'errors', reply: true, delay: 1.5 })
      }
      ctx.log('db', `${o.clients} connections wanted, max_connections ${o.limit}${o.refused ? `: ${o.refused} fail with "remaining connection slots are reserved"` : `: all open, ${o.idle} of them idle`}`, o.refused ? 'err' : 'ok')
    }
  } else {
    ctx.emit({ hops: ['db', 'monitor'], color: COLORS.sync, tag: `num_backends ${o.server}` })
    ctx.log('monitor', `PostgreSQL connections: ${o.server} of ${o.limit} (${Math.round((o.server * 100) / o.limit)}% of the limit)`, 'info')
  }
  return 1.3
}

export function gsqlStats(ctx: SimContext): Stat[] {
  const s = gsqlParams(ctx.params)
  const o = gsqlOutcome(s)
  return [
    { node: 'db', label: 'Refused connections', value: String(o.refused), num: o.refused, tone: o.refused ? 'bad' : 'good' },
    { node: 'db', label: 'Connection limit', value: String(o.limit), num: o.limit },
    { node: 'db', label: 'Idle server connections', value: String(o.idle), num: o.idle },
    { node: 'monitor', label: 'PostgreSQL connections', value: String(o.server), num: o.server, tone: o.server >= o.limit ? 'bad' : 'neutral' },
    { node: 'pooler', label: 'Connection poolers', value: s.pooled ? String(o.poolers) : '0 (off)', num: o.poolers },
    { node: 'pooler', label: 'Waiting for a connection', value: String(o.waiting), num: o.waiting, tone: o.waiting ? 'bad' : 'good' },
    { node: 'run', label: 'Client connections', value: String(o.clients), num: o.clients },
    { node: 'users', label: 'Users see', value: o.state, tone: o.state === 'normal replies' ? 'good' : 'bad' },
  ]
}

export function gsqlConfig(ctx: SimContext): ConfigFile[] {
  const s = gsqlParams(ctx.params)
  const o = gsqlOutcome(s)
  const m = GSQL_MACHINES[s.machine] ?? GSQL_MACHINES['N-2']
  return [
    { node: 'db', path: 'instance', text: `tier: ${m.name}  (${m.vcpus} vCPUs, ${m.memory} GB)\nedition: ENTERPRISE_PLUS\nmax_connections: ${o.limit}  (default for this memory)\nconnectionPoolingEnabled: ${s.pooled}` },
    { node: 'pooler', path: 'connection pool flags (defaults)', text: s.pooled ? `poolers: ${o.poolers}  (1 per 4 vCPUs, at least 1)\npool_mode: transaction\nmax_pool_size: ${GSQL_MAX_POOL_SIZE}  -> ${o.poolLimit} server connections\nmax_client_connections: ${GSQL_MAX_CLIENT_CONNECTIONS} per pooler\nquery_wait_timeout: ${GSQL_QUERY_WAIT_TIMEOUT} s` : `Managed Connection Pooling is off:\nclients connect straight to PostgreSQL on port 5432` },
    { node: 'run', path: 'this example', text: `${s.instances} Cloud Run instances x pool of ${GSQL_CLIENT_POOL} = ${o.clients} connections\n${GSQL_BUSY} transaction in flight per instance = ${o.busy} busy\n${s.pooled ? `port 6432 (pooler): ${o.server} server connections, ${o.waiting} waiting` : `port 5432 (direct): ${o.server} open, ${o.refused} refused`}` },
  ]
}
