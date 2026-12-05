import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A provider's pooled endpoint: PgBouncer in transaction mode in front of one compute ──
//
// Neon docs, Connection pooling and Postgres compatibility (read 2026-12-05): every compute has a direct hostname and a
// pooled one, the same with -pooler added to the endpoint ID. The pooler is PgBouncer with pool_mode=transaction,
// max_client_conn=10000, default_pool_size = 90% of max_connections, max_prepared_statements=1000 and
// query_wait_timeout=120. max_connections = max(100, min(4000, floor(compute_size x 450.61))), so 450 at 1 CU, and
// seven connections are reserved for the Neon superuser; a direct connection past the rest fails with "FATAL: remaining
// connection slots are reserved". PgBouncer keeps one pool per user and database pair. In transaction mode a server
// connection goes back to the pool after each transaction and is not reset (PgBouncer runs server_reset_query only in
// session mode unless server_reset_query_always is set), so a plain SET stays on that server connection and the next
// client to get it inherits the value; SET LOCAL ends with its transaction (PostgreSQL docs, SET). PgBouncer restores
// only the parameters PostgreSQL reports to the client (client_encoding, DateStyle, TimeZone and a few more; search_path
// since PgBouncer 1.26 on PostgreSQL 18); a custom setting such as app.tenant_id is never reported, so never restored.
// Neon's list of features that need a direct connection: migrations, pg_dump, LISTEN, session-level advisory locks,
// SET and other session state.
//
// This example's numbers and simplifications, not Neon's: a schema-shared SaaS whose row-level security policies read
// current_setting('app.tenant_id'); its API runs as serverless function instances, each holding one connection and
// serving 1 request a second with 100 ms inside a transaction, so 1 in 10 instances is in a transaction at any moment;
// one database user and one database, so one pool; a 1 CU compute; Neon's own sessions and the migration job's single
// connection are left out of the connection count. "Cross-tenant read risk" counts the requests per second whose read
// depends on a SET made in an earlier transaction: the pooler does not promise the same server connection, so any of
// them may run with another tenant's app.tenant_id. Which connection PgBouncer hands out (LIFO by default) is not
// modelled.

export type PgpoolEndpoint = 'pooled' | 'direct'
export type PgpoolContext = 'local' | 'session'
export interface PgpoolSetup { instances: number; endpoint: PgpoolEndpoint; context: PgpoolContext }

/** Neon: max_connections for a 1 CU compute, floor(1 x 450.61). */
export const PGPOOL_MAX_CONNECTIONS = 450
/** Neon: connections reserved for the Neon superuser. */
export const PGPOOL_RESERVED = 7
/** Neon: default_pool_size is 90% of max_connections. */
export const PGPOOL_POOL_SIZE = Math.floor(0.9 * PGPOOL_MAX_CONNECTIONS)
export const PGPOOL_MAX_CLIENT_CONN = 10000
export const PGPOOL_QUERY_WAIT_TIMEOUT = 120
/** This example's: 100 ms of every 1 s request is inside a transaction. */
export const PGPOOL_BUSY_SHARE = 0.1

export function pgpoolParams(params: Params): PgpoolSetup {
  return {
    instances: Number(p(params, 'instances', 600)),
    endpoint: p(params, 'endpoint', 'pooled') as PgpoolEndpoint,
    context: p(params, 'context', 'local') as PgpoolContext,
  }
}

export function pgpoolOutcome(s: PgpoolSetup) {
  const appSlots = PGPOOL_MAX_CONNECTIONS - PGPOOL_RESERVED
  const pooled = s.endpoint === 'pooled'
  const busy = Math.ceil(s.instances * PGPOOL_BUSY_SHARE)
  const accepted = pooled ? Math.min(s.instances, PGPOOL_MAX_CLIENT_CONN) : Math.min(s.instances, appSlots)
  const refused = s.instances - accepted
  // pooled: only transactions in flight hold a server connection, up to the pool size
  const server = pooled ? Math.min(busy, PGPOOL_POOL_SIZE) : accepted
  const waiting = pooled ? busy - server : 0
  const slotsLeft = appSlots - server
  const served = pooled ? s.instances : accepted
  const atRisk = pooled && s.context === 'session' ? served : 0
  return {
    appSlots, busy, server, refused, waiting, slotsLeft, served, atRisk,
    poolerClients: pooled ? accepted : 0,
    migration: slotsLeft > 0 ? 'connects' : 'refused',
    tenant: atRisk ? 'may see another tenant' : 'own tenant only',
  }
}

const TENANTS = ['acme', 'globex', 'initech']

/** One cycle per beat: connect, query, the migration job, then a pause. */
export function pgpoolCycle(round: number, ctx: SimContext) {
  const s = pgpoolParams(ctx.params)
  const o = pgpoolOutcome(s)
  const turn = round % 4
  if (turn === 3) return 1.6
  if (turn === 0) {
    if (s.endpoint === 'pooled') {
      ctx.emit({ hops: ['fn', 'pooler'], color: COLORS.request, tag: `${s.instances} clients`, back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['pooler', 'pg'], color: COLORS.sync, tag: `${o.server} server conns`, delay: 0.5 })
      ctx.log('pooler', `${o.poolerClients} client connections on the -pooler host; ${o.busy} transactions in flight share ${o.server} server connections (pool limit ${PGPOOL_POOL_SIZE})`, 'ok')
    } else {
      ctx.emit({ hops: ['fn', 'pg'], color: COLORS.request, tag: `${s.instances} connections`, back: true, backColor: COLORS.hit })
      if (o.refused) {
        ctx.emit({ hops: ['fn', 'pg'], color: COLORS.error, tag: 'connect', dropAt: 1, dropTag: 'slots reserved', delay: 0.6 })
        ctx.log('pg', `${o.appSlots} of ${PGPOOL_MAX_CONNECTIONS} connections in use by the app; ${o.refused} more fail: FATAL: remaining connection slots are reserved`, 'err')
      } else {
        ctx.log('pg', `${o.server} direct connections, one per instance; ${o.slotsLeft} of ${o.appSlots} slots left`, 'ok')
      }
    }
    return 1.4
  }
  if (turn === 1) {
    const [a, b] = TENANTS
    if (o.atRisk) {
      ctx.emit({ hops: ['fn', 'pooler', 'pg'], color: COLORS.request, tag: `SET app.tenant_id='${b}'` })
      ctx.emit({ hops: ['fn', 'pooler', 'pg', 'rows'], color: COLORS.request, tag: `${a}: SELECT orders`, back: true, backColor: COLORS.error, backTag: `${b}'s orders`, delay: 0.8 })
      ctx.log('pooler', `server connection 7 was last used by ${b}'s SET and is not reset in transaction mode`, 'warn')
      ctx.log('rows', `${a}'s SELECT ran on server connection 7: the policy read app.tenant_id = '${b}'`, 'err')
    } else if (s.endpoint === 'pooled') {
      ctx.emit({ hops: ['fn', 'pooler', 'pg', 'rows'], color: COLORS.request, tag: `BEGIN; SET LOCAL ... '${a}'`, back: true, backColor: COLORS.hit, backTag: `${a}'s orders` })
      ctx.log('rows', `BEGIN; SET LOCAL app.tenant_id = '${a}'; SELECT ... FROM orders; COMMIT;  -- the setting ends with the transaction`, 'ok')
    } else {
      ctx.emit({ hops: ['fn', 'pg', 'rows'], color: COLORS.request, tag: `${a}: SELECT orders`, back: true, backColor: COLORS.hit, backTag: `${a}'s orders` })
      ctx.log('rows', `each instance has its own session, so its app.tenant_id stays its own`, 'ok')
    }
    return 1.4
  }
  if (o.migration === 'connects') {
    ctx.emit({ hops: ['migrate', 'pg'], color: COLORS.request, tag: 'pg_advisory_lock(42)', back: true, backColor: COLORS.hit })
    ctx.log('migrate', `direct connection for the migration job: ${o.slotsLeft} slots were free; the session-level lock is held by this session`, 'ok')
  } else {
    ctx.emit({ hops: ['migrate', 'pg'], color: COLORS.error, tag: 'connect', dropAt: 1, dropTag: 'slots reserved' })
    ctx.log('migrate', 'FATAL: remaining connection slots are reserved: the app holds every direct slot', 'err')
  }
  return 1.4
}

export function pgpoolStats(ctx: SimContext): Stat[] {
  const s = pgpoolParams(ctx.params)
  const o = pgpoolOutcome(s)
  return [
    { node: 'fn', label: 'Function instances', value: String(s.instances), num: s.instances },
    { node: 'fn', label: 'Refused connections', value: String(o.refused), num: o.refused, tone: o.refused ? 'bad' : 'good', failure: o.refused ? 'Connections refused: slots reserved' : undefined },
    { node: 'pooler', label: 'Pooler client connections', value: String(o.poolerClients), num: o.poolerClients },
    { node: 'pooler', label: 'Pool size limit', value: String(PGPOOL_POOL_SIZE), num: PGPOOL_POOL_SIZE },
    { node: 'pg', label: 'Postgres connections', value: String(o.server), num: o.server, tone: o.slotsLeft <= 0 ? 'bad' : 'neutral' },
    { node: 'pg', label: 'Connection limit', value: String(PGPOOL_MAX_CONNECTIONS), num: PGPOOL_MAX_CONNECTIONS },
    { node: 'rows', label: 'Cross-tenant read risk', value: `${o.atRisk}/s`, num: o.atRisk, tone: o.atRisk ? 'bad' : 'good', failure: o.atRisk ? 'Reads may use another tenant’s setting' : undefined },
    { node: 'rows', label: 'Tenant scope', value: o.tenant, tone: o.atRisk ? 'bad' : 'good' },
    { node: 'migrate', label: 'Direct slots left', value: String(o.slotsLeft), num: o.slotsLeft, tone: o.slotsLeft > 0 ? 'good' : 'bad' },
    { node: 'migrate', label: 'Migration job', value: o.migration, tone: o.migration === 'connects' ? 'good' : 'bad' },
  ]
}

export function pgpoolConfig(ctx: SimContext): ConfigFile[] {
  const s = pgpoolParams(ctx.params)
  const o = pgpoolOutcome(s)
  return [
    {
      node: 'pooler',
      path: "Neon's PgBouncer settings (not user-changeable)",
      text: [
        '[pgbouncer]',
        'pool_mode=transaction',
        `max_client_conn=${PGPOOL_MAX_CLIENT_CONN}`,
        `default_pool_size=0.9 * max_connections   # ${PGPOOL_POOL_SIZE} at 1 CU`,
        'max_prepared_statements=1000',
        `query_wait_timeout=${PGPOOL_QUERY_WAIT_TIMEOUT}`,
      ].join('\n'),
    },
    {
      node: 'pg',
      path: 'compute (1 CU, 4 GB)',
      text: `max_connections = ${PGPOOL_MAX_CONNECTIONS}   # floor(1 x 450.61)\n${PGPOOL_RESERVED} reserved for the Neon superuser: ${o.appSlots} for apps\nin use by the app: ${o.server}`,
    },
    {
      node: 'fn',
      path: 'DATABASE_URL (this example)',
      text: s.endpoint === 'pooled'
        ? 'postgresql://app@ep-cool-darkness-123456-pooler.us-east-2.aws.neon.tech/shop'
        : 'postgresql://app@ep-cool-darkness-123456.us-east-2.aws.neon.tech/shop',
    },
    {
      node: 'rows',
      path: 'per request (this example)',
      text: s.context === 'local'
        ? "BEGIN;\nSET LOCAL app.tenant_id = 'acme';\nSELECT * FROM orders;   -- policy: tenant_id = current_setting('app.tenant_id')\nCOMMIT;"
        : "SET app.tenant_id = 'acme';   -- its own transaction\nSELECT * FROM orders;          -- may run on another server connection",
    },
  ]
}
