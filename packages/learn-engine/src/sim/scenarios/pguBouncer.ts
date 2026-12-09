import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── PgBouncer from the application's side: pool mode, default_pool_size and max_prepared_statements ──
//
// PgBouncer 1.26 docs (read 2026-12-08). Configuration: pool_mode decides when a server connection goes back to the
// pool: session (the default) after the client disconnects, transaction after the transaction finishes, statement
// after each query, with transactions spanning several statements disallowed. default_pool_size (20) is the most
// server connections per user/database pair; query_wait_timeout (120 s) disconnects a client whose query has not
// been assigned a server in that time; reserve_pool_size (0, disabled) and reserve_pool_timeout (5 s) add
// connections for clients waiting that long; server_reset_query runs only in session mode. max_prepared_statements
// (200 by default since 1.24.0, support added in 1.21.0): non-zero makes PgBouncer track protocol-level named
// prepared statements in transaction and statement mode and prepare them on whatever server connection the client
// gets; the value is the size of an LRU cache of prepared statements per server connection; 0 disables the support,
// and SQL-level PREPARE / EXECUTE are never tracked. Features page: in transaction mode SET/RESET, LISTEN, WITH HOLD
// cursors, PREPARE / DEALLOCATE, PRESERVE/DELETE ROWS temp tables, LOAD and session-level advisory locks never work.
// Usage: SHOW POOLS cl_waiting (clients that sent a query and have no server yet), sv_active, maxwait (how long the
// oldest waiting client has waited); SHOW STATS total_server_parse_count. Source (stable-1.26): server.c releases a
// server only when ReadyForQuery says idle ('I'), and in statement mode a 'T' state disconnects it with "transaction
// blocks not allowed in statement pooling mode", sent to the client as an error; janitor.c disconnects a waiting
// client with "query_wait_timeout"; objects.c launch_new_connection opens no more than pool_size, plus
// reserve_pool_size once the first waiting client has waited reserve_pool_timeout. PostgreSQL 18 docs 19.3:
// max_connections is typically 100, superuser_reserved_connections 3; 19.3 and PREPARE: prepared statements and
// session-level advisory locks last for the session (server connection), so a pooler moving clients between server
// connections breaks them.
//
// This example's workload and simplifications, not PgBouncer's: 400 client connections (20 app processes with 20
// connections each in their driver's pool), one database user and one database, so one pool. Each client loops: a
// transaction of 3 statements holding a server connection 20 ms, then 180 ms in application code, so 5 transactions
// a second per client, 2000 a second in all, and 40 server connections busy on average. Transactions are spread
// evenly (no random bursts), so a pool of 40 or more never queues, and a smaller pool gives the closed-loop bound:
// throughput = pool / 20 ms and waiting clients = 400 - throughput x 0.2 s. In session mode the app never closes its
// connections, so pool_size clients keep a server for good and the rest wait until query_wait_timeout, reconnect at
// once and wait again. In statement mode every BEGIN fails and the app retries at its normal rate. The driver uses
// protocol-level named prepared statements for the app's 150 distinct queries, each transaction picks 3 of them
// evenly at random, so an LRU cache of k < 150 per server connection misses 1 - k / 150 of executes; at 0 every
// execute of a statement prepared in an earlier transaction may land on a server connection that never prepared it
// ("at risk"); which server connection PgBouncer hands out (LIFO by default) is not modelled. reserve_pool_size,
// server_idle_timeout and connection setup time are described, not modelled.

export type PgbouncerMode = 'session' | 'transaction' | 'statement'
export interface PgbouncerSetup { mode: PgbouncerMode; pool: number; mps: number }

/** This example's: client connections from the app servers. */
export const PGB_CLIENTS = 400
/** This example's: seconds a transaction holds a server connection. */
export const PGB_TX_S = 0.02
/** This example's: seconds of application work between transactions. */
export const PGB_THINK_S = 0.18
export const PGB_STATEMENTS_PER_TX = 3
/** This example's: distinct prepared statements the app uses. */
export const PGB_DISTINCT = 150
/** PgBouncer query_wait_timeout default, seconds. */
export const PGB_QUERY_WAIT_TIMEOUT = 120
/** PostgreSQL max_connections (typical default) minus superuser_reserved_connections (3). */
export const PGB_APP_SLOTS = 100 - 3

export function pgbouncerParams(params: Params): PgbouncerSetup {
  return {
    mode: p(params, 'mode', 'transaction') as PgbouncerMode,
    pool: Number(p(params, 'pool', 20)),
    mps: Number(p(params, 'mps', 200)),
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function pgbouncerOutcome(s: PgbouncerSetup) {
  const cycle = PGB_TX_S + PGB_THINK_S
  /** Server connections the workload keeps busy when nobody waits: 400 x 20 ms / 200 ms = 40. */
  const needed = Math.round(PGB_CLIENTS * PGB_TX_S / cycle)
  const demand = Math.round(PGB_CLIENTS / cycle)
  let inUse = 0
  let tps = 0
  let waiting = 0
  let maxwait = 0
  let errors = 0
  if (s.mode === 'session') {
    inUse = Math.min(s.pool, PGB_CLIENTS)
    tps = Math.round(inUse / cycle)
    waiting = PGB_CLIENTS - inUse
    maxwait = waiting ? PGB_QUERY_WAIT_TIMEOUT : 0
    errors = r1(waiting / PGB_QUERY_WAIT_TIMEOUT)
  } else if (s.mode === 'transaction') {
    inUse = Math.min(s.pool, needed)
    tps = Math.round(inUse / PGB_TX_S)
    waiting = Math.round(PGB_CLIENTS - tps * cycle)
    maxwait = Math.round((PGB_CLIENTS / tps - cycle) * 100) / 100
  } else {
    errors = demand
  }
  const executes = tps * PGB_STATEMENTS_PER_TX
  const tracked = s.mode !== 'session' && s.mps > 0
  const atRisk = s.mode === 'transaction' && s.mps === 0 ? executes : 0
  const missShare = tracked && s.mps < PGB_DISTINCT ? 1 - s.mps / PGB_DISTINCT : 0
  const reparses = Math.round(executes * missShare)
  return {
    needed, demand, inUse, tps, waiting, maxwait, errors, executes, atRisk, reparses, tracked,
    slotsLeft: PGB_APP_SLOTS - s.pool,
    /** Server connections a full pool of 400 clients would take in session mode. */
    sessionNeeds: PGB_CLIENTS,
  }
}

type Step = (ctx: SimContext) => void

function pgbouncerSteps(s: PgbouncerSetup): Step[] {
  const o = pgbouncerOutcome(s)
  const traffic: Step = (ctx) => {
    if (s.mode === 'statement') {
      ctx.emit({ hops: ['app', 'bouncer', 'pg'], color: COLORS.request, tag: 'BEGIN', dropAt: 2, dropTag: 'transaction blocks not allowed' })
      ctx.log('bouncer', 'closing because: transaction blocks not allowed in statement pooling mode', 'err')
      ctx.log('app', `every transaction fails at BEGIN: ${o.errors} errors a second`, 'err')
      return
    }
    ctx.emit({ hops: ['app', 'bouncer', 'pg'], color: COLORS.request, tag: 'BEGIN; EXECUTE x3; COMMIT', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['app', 'bouncer', 'pg'], color: COLORS.request, back: true, backColor: COLORS.hit, delay: 0.3 })
    if (s.mode === 'session') ctx.log('bouncer', `${o.inUse} clients each keep a server connection until they disconnect`, 'info')
    else ctx.log('bouncer', `server connection back to the pool at COMMIT: ${o.tps} transactions/s on ${o.inUse} server connections`, 'info')
  }
  const queue: Step = (ctx) => {
    if (o.waiting) {
      ctx.emit({ hops: ['app', 'bouncer'], color: COLORS.miss, tag: `${o.waiting} clients waiting` })
      ctx.log('bouncer', s.mode === 'session'
        ? `pool full (${s.pool} >= ${s.pool}): ${o.waiting} clients wait for a session to end`
        : `pool full (${s.pool} >= ${s.pool}): ${o.waiting} clients wait, ${Math.round(o.maxwait * 1000)} ms each`, 'warn')
    } else if (s.mode === 'transaction') {
      ctx.emit({ hops: ['app', 'bouncer', 'pg'], color: COLORS.request, back: true, backColor: COLORS.hit })
      ctx.log('bouncer', `${o.inUse} of ${s.pool} pool connections busy: no client waits`, 'ok')
    }
  }
  const prepared: Step = (ctx) => {
    if (s.mode === 'session') {
      ctx.emit({ hops: ['app', 'bouncer', 'pg'], color: COLORS.request, tag: 'Parse S_1, once per session', back: true, backColor: COLORS.hit })
      ctx.log('pg', 'prepared statements live on the session: same client, same server connection', 'ok')
    } else if (s.mode === 'transaction' && s.mps === 0) {
      ctx.emit({ hops: ['app', 'bouncer', 'pg'], color: COLORS.request, tag: 'Bind S_1', dropAt: 2, dropTag: 'does not exist' })
      ctx.log('pg', 'ERROR:  prepared statement "S_1" does not exist', 'err')
      ctx.log('bouncer', `max_prepared_statements = 0: ${o.atRisk} executes/s may reach an unprepared server connection`, 'warn')
    } else if (s.mode === 'transaction') {
      ctx.emit({ hops: ['bouncer', 'pg'], color: o.reparses ? COLORS.miss : COLORS.hit, tag: o.reparses ? 'Parse PGBOUNCER_17 again' : 'Bind PGBOUNCER_17', back: true, backColor: COLORS.hit })
      ctx.log('bouncer', o.reparses
        ? `LRU of ${s.mps} per server connection < ${PGB_DISTINCT} statements: ${o.reparses} re-parses/s`
        : `S_1 renamed PGBOUNCER_17; prepared once per server connection, cache ${s.mps} >= ${PGB_DISTINCT}`, o.reparses ? 'warn' : 'ok')
    }
  }
  const console: Step = (ctx) => {
    ctx.emit({ hops: ['console', 'bouncer'], color: COLORS.sync, tag: 'SHOW POOLS', back: true, backColor: o.waiting ? COLORS.miss : COLORS.hit, backTag: `cl_waiting ${o.waiting}` })
    ctx.log('console', `pool_mode ${s.mode}  cl_waiting ${o.waiting}  sv_active ${o.inUse}  maxwait ${Math.floor(o.maxwait)}`, o.waiting ? 'warn' : 'info')
  }
  const timeout: Step = (ctx) => {
    if (s.mode === 'session' && o.waiting) {
      ctx.emit({ hops: ['app', 'bouncer'], color: COLORS.request, tag: 'SELECT', dropAt: 1, dropTag: 'query_wait_timeout' })
      ctx.log('bouncer', `closing because: query_wait_timeout: ${o.errors} clients/s after ${PGB_QUERY_WAIT_TIMEOUT} s`, 'err')
    }
  }
  return [traffic, queue, prepared, console, timeout, () => {}]
}

/** One step per cycle: transactions, the queue, prepared statements, SHOW POOLS, timeouts; then a pause. */
export function pgbouncerCycle(round: number, ctx: SimContext) {
  const steps = pgbouncerSteps(pgbouncerParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function pgbouncerStats(ctx: SimContext): Stat[] {
  const s = pgbouncerParams(ctx.params)
  const o = pgbouncerOutcome(s)
  return [
    { node: 'app', label: 'Transactions / s', value: `${o.tps}/s`, num: o.tps, tone: o.tps >= o.demand ? 'good' : 'bad' },
    { node: 'app', label: 'App errors / s', value: `${o.errors}/s`, num: o.errors, tone: o.errors ? 'bad' : 'good', failure: o.errors ? (s.mode === 'statement' ? 'Every transaction fails at BEGIN' : 'Clients cut off by query_wait_timeout') : undefined },
    { node: 'bouncer', label: 'Pool mode', value: s.mode },
    { node: 'bouncer', label: 'Executes at risk / s', value: `${o.atRisk}/s`, num: o.atRisk, tone: o.atRisk ? 'bad' : 'good' },
    { node: 'console', label: 'Clients waiting', value: String(o.waiting), num: o.waiting, tone: o.waiting ? 'bad' : 'good' },
    { node: 'console', label: 'Longest wait (maxwait)', value: `${o.maxwait} s`, num: o.maxwait, tone: o.maxwait ? 'bad' : 'good' },
    { node: 'pg', label: 'Server connections in use', value: String(o.inUse), num: o.inUse },
    { node: 'pg', label: 'Slots left at full pool', value: String(o.slotsLeft), num: o.slotsLeft },
    { node: 'pg', label: 'Server parses / s', value: `${o.reparses}/s`, num: o.reparses, tone: o.reparses ? 'bad' : 'neutral' },
  ]
}

export function pgbouncerConfig(ctx: SimContext): ConfigFile[] {
  const s = pgbouncerParams(ctx.params)
  const o = pgbouncerOutcome(s)
  return [{
    node: 'bouncer',
    path: '/etc/pgbouncer/pgbouncer.ini',
    text: [
      '[databases]',
      'appdb = host=10.0.0.20 port=5432 dbname=appdb',
      '',
      '[pgbouncer]',
      'listen_port = 6432',
      `pool_mode = ${s.mode}${s.mode === 'session' ? '   ; the default' : ''}`,
      `default_pool_size = ${s.pool}${s.pool === 20 ? '   ; the default' : ''}`,
      'max_client_conn = 1000',
      `max_prepared_statements = ${s.mps}${s.mps === 200 ? '   ; the default since 1.24.0' : ''}`,
      'query_wait_timeout = 120   ; the default',
      'reserve_pool_size = 0      ; the default: disabled',
    ].join('\n'),
  }, {
    node: 'console',
    path: 'psql -p 6432 -U admin pgbouncer: SHOW POOLS',
    text: [
      ' database | cl_active | cl_waiting | sv_active | maxwait | pool_mode',
      ` appdb    | ${String(PGB_CLIENTS - o.waiting).padEnd(9)} | ${String(o.waiting).padEnd(10)} | ${String(o.inUse).padEnd(9)} | ${String(Math.floor(o.maxwait)).padEnd(7)} | ${s.mode}`,
    ].join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `${PGB_CLIENTS} client connections: 20 app processes x 20 each`,
      'each: a 20 ms transaction of 3 statements, then 180 ms of app work',
      `demand: ${o.demand} transactions/s, ${o.needed} server connections busy`,
      `${PGB_DISTINCT} distinct protocol-level prepared statements`,
      `PostgreSQL: max_connections 100, 3 for superusers: ${PGB_APP_SLOTS} for PgBouncer`,
    ].join('\n'),
  }]
}
