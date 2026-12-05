import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Patroni failover: the leader key, its TTL, the lag limit and synchronous_mode ──
//
// Patroni 4.1 docs, Dynamic Configuration Settings: loop_wait defaults to 10 s (minimum 1), ttl, the time to live of
// the leader lock and "the length of time before initiation of the automatic failover process", to 30 s (minimum
// 20), retry_timeout to 10 s (minimum 3), and the rule loop_wait + 2 * retry_timeout <= ttl must hold. Patroni's
// config.py (_validate_and_adjust_timeouts) enforces it by lowering loop_wait first, and when even loop_wait = 1 does
// not fit, sets loop_wait to 1 and retry_timeout to (ttl - 1) // 2. global_config.py: maximum_lag_on_failover
// defaults to 1048576 bytes. FAQ: the leader renews its lock every HA cycle; if it cannot for longer than ttl the
// lock expires and a leader race starts. ha.py (is_lagging, _is_healthiest_node): a replica more than
// maximum_lag_on_failover behind the leader's last published WAL position logs "My wal position exceeds maximum
// replication lag" and stays out of the race. Replication modes: by default replication is asynchronous and
// transactions not yet on the promoted standby are effectively lost; with synchronous_mode Patroni manages
// synchronous_standby_names and only the last leader or a synchronous standby may be promoted, so acknowledged
// commits are not lost, at the cost of write latency and of writes when no synchronous standby can be ensured.
// PostgreSQL 19 docs 26.2.8: with synchronous_standby_names set and synchronous_commit = on (the default) a commit
// waits until the standby has flushed its commit record.
//
// The story: a provider runs a 3-node Patroni cluster (pg1 leader, pg2 and pg3 replicas) with etcd as the DCS. At
// t = 0 the host of pg1 is lost, Patroni with it, so nobody renews the leader key.
// Simplifications, all this example's: the host dies just after a renewal, so the key lives the full ttl (the worst
// case); promotion and the pooler following the new leader take 3 s; the leader published its WAL position just
// before it died, so the lag Patroni sees equals the real lag; pg3 is always a little behind pg2, so pg2 is the
// healthiest; the workload is 512 commits a second with 4 KB of WAL each (2 MB a second, 256 commits per MB). In
// synchronous_mode pg2 is the synchronous standby and has every acknowledged commit; the lag slider then only
// describes pg3. Manual failover, the watchdog and the old primary rejoining with pg_rewind are described, not
// modelled.

export interface PghaSetup { sync: boolean; lag: number; ttl: number }

export const PGHA_LOOP_WAIT = 10
export const PGHA_RETRY_TIMEOUT = 10
/** maximum_lag_on_failover default, in bytes (Patroni global_config.py). */
export const PGHA_MAX_LAG = 1_048_576
/** This example's: seconds for the leader race, promotion and the pooler following the new leader. */
export const PGHA_PROMOTE_S = 3
/** This example's: 4 KB of WAL per commit, so 256 commits per MB. */
export const PGHA_COMMITS_PER_MB = 256
export const PGHA_COMMITS_PER_S = 512

export function pghaParams(params: Params): PghaSetup {
  return {
    sync: Boolean(p(params, 'sync', false)),
    lag: Number(p(params, 'lag', 0.5)),
    ttl: Number(p(params, 'ttl', 30)),
  }
}

/** loop_wait and retry_timeout after Patroni enforces loop_wait + 2 * retry_timeout <= ttl (config.py). */
export function pghaTimeouts(ttl: number) {
  let loopWait = PGHA_LOOP_WAIT
  let retryTimeout = PGHA_RETRY_TIMEOUT
  if (1 + 2 * retryTimeout > ttl) {
    loopWait = 1
    retryTimeout = Math.floor((ttl - 1) / 2)
  } else if (loopWait + 2 * retryTimeout > ttl) {
    loopWait = ttl - 2 * retryTimeout
  }
  return { loopWait, retryTimeout, adjusted: loopWait !== PGHA_LOOP_WAIT || retryTimeout !== PGHA_RETRY_TIMEOUT }
}

const mb = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')} MB`

export function pghaOutcome(s: PghaSetup) {
  const t = pghaTimeouts(s.ttl)
  // In synchronous_mode pg2 is the synchronous standby: it flushed every acknowledged commit.
  const pg2Lag = s.sync ? 0 : s.lag
  const lagBytes = Math.round(pg2Lag * 1_048_576)
  const eligible = lagBytes <= PGHA_MAX_LAG
  const promoted = eligible ? 'pg2' : null
  const lost = eligible ? Math.round(pg2Lag * PGHA_COMMITS_PER_MB) : 0
  /** Commits at risk if an operator forces pg2 anyway. */
  const atRisk = Math.round(pg2Lag * PGHA_COMMITS_PER_MB)
  const down = eligible ? s.ttl + PGHA_PROMOTE_S : null
  return {
    ...t,
    ttl: s.ttl,
    pg2Lag,
    lagBytes,
    eligible,
    promoted,
    lost,
    atRisk,
    down,
    lagSeconds: pg2Lag / 2,
    failover: eligible ? 'pg2 promoted' : 'none: lag over 1 MB',
    acked: s.sync ? 'pg2 flush too' : 'pg1 flush',
  }
}

type Step = (ctx: SimContext) => void

function pghaSteps(s: PghaSetup): Step[] {
  const o = pghaOutcome(s)
  const normal: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'pg1'], color: COLORS.request, tag: s.sync ? 'COMMIT, waits for pg2' : 'COMMIT', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['pg1', 'pg2'], color: COLORS.sync, tag: s.sync ? 'WAL, synchronous' : 'WAL stream', delay: 0.3 })
    ctx.emit({ hops: ['pg1', 'pg3'], color: COLORS.sync, tag: 'WAL stream', delay: 0.4 })
    ctx.emit({ hops: ['pg1', 'etcd'], color: COLORS.sync, tag: `renew leader key, ttl ${s.ttl}`, delay: 0.8 })
    ctx.log('pg1', 'INFO: no action. I am (pg1), the leader with the lock', 'info')
    ctx.log('pg2', 'INFO: no action. I am (pg2), a secondary, and following a leader (pg1)', 'info')
    if (!s.sync) ctx.log('pg2', `pg2 is ${mb(s.lag)} behind pg1: ${o.atRisk} commits not yet received`, s.lag > 1 ? 'warn' : 'info')
    else ctx.log('pg1', 'each COMMIT returns after pg2 has flushed its commit record', 'info')
  }
  const crash: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'pg1'], color: COLORS.request, tag: 'COMMIT', dropAt: 1, dropTag: 'host lost' })
    ctx.log('pg1', 't=0  host lost: PostgreSQL and Patroni stop, nobody renews the key', 'err')
    ctx.log('etcd', `/service/pgha/leader = pg1, expires in at most ${s.ttl} s`, 'warn')
    ctx.log('app', 'connection to pg1 lost; new connections fail', 'err')
  }
  const expire: Step = (ctx) => {
    ctx.emit({ hops: ['pg2', 'etcd'], color: COLORS.request, tag: 'leader key?', back: true, backColor: COLORS.miss, backTag: 'expired' })
    ctx.emit({ hops: ['pg3', 'etcd'], color: COLORS.request, tag: 'leader key?', back: true, backColor: COLORS.miss, backTag: 'expired', delay: 0.3 })
    ctx.log('etcd', `t=${s.ttl}  /service/pgha/leader expired (ttl ${s.ttl} s): leader race`, 'warn')
    ctx.log('pg2', 'INFO: Lock owner: None; I am pg2', 'info')
  }
  const race: Step = (ctx) => {
    ctx.emit({ hops: ['pg2', 'pg3'], color: COLORS.request, tag: 'GET /patroni', back: true, backColor: COLORS.hit, backTag: 'pg3 is behind me' })
    ctx.emit({ hops: ['pg2', 'pg1'], color: COLORS.request, tag: 'GET /patroni', dropAt: 1, dropTag: 'no answer', delay: 0.3 })
    if (o.eligible) {
      ctx.emit({ hops: ['pg2', 'etcd'], color: COLORS.hit, tag: 'take leader key', delay: 0.8 })
      ctx.log('pg2', 'INFO: promoted self to leader by acquiring session lock', 'ok')
      ctx.log('pg2', 'LOG:  selected new timeline ID: 2', 'info')
    } else {
      ctx.log('pg2', `${mb(s.lag)} behind > maximum_lag_on_failover (1048576 bytes)`, 'warn')
      ctx.log('pg2', 'INFO: My wal position exceeds maximum replication lag', 'warn')
      ctx.log('pg2', 'INFO: not healthy enough for leader race', 'err')
      ctx.log('pg3', 'INFO: not healthy enough for leader race', 'err')
    }
  }
  const after: Step = (ctx) => {
    if (o.eligible) {
      ctx.emit({ hops: ['app', 'pg2'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['pg2', 'pg3'], color: COLORS.sync, tag: 'WAL stream', delay: 0.4 })
      ctx.log('pg3', 'INFO: no action. I am (pg3), a secondary, and following a leader (pg2)', 'info')
      ctx.log('app', `t=${o.down}  writes accepted again on pg2`, 'ok')
      if (o.lost) ctx.log('app', `${o.lost} commits acknowledged by pg1 never reached pg2: lost`, 'err')
      else ctx.log('app', s.sync ? 'every acknowledged commit was already flushed on pg2' : 'pg2 had every commit', 'ok')
    } else {
      ctx.emit({ hops: ['app', 'pg1'], color: COLORS.request, tag: 'COMMIT', dropAt: 1, dropTag: 'no leader' })
      ctx.log('app', 'no leader: writes wait for pg1 to come back or for an operator', 'err')
      ctx.log('pg2', `patronictl failover --candidate pg2 --force would lose ${o.atRisk} commits`, 'warn')
    }
  }
  return [normal, crash, expire, race, after, () => {}]
}

/** One step of the failure and the failover per cycle, then a pause before it repeats. */
export function pghaCycle(round: number, ctx: SimContext) {
  const steps = pghaSteps(pghaParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pghaStats(ctx: SimContext): Stat[] {
  const s = pghaParams(ctx.params)
  const o = pghaOutcome(s)
  return [
    { node: 'app', label: 'Commits lost', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good' },
    o.down === null
      ? { node: 'app', label: 'Writes down, worst case', value: 'until someone acts', tone: 'bad' }
      : { node: 'app', label: 'Writes down, worst case', value: `${o.down} s`, num: o.down, tone: 'neutral' },
    { node: 'etcd', label: 'Leader key TTL', value: `${o.ttl} s`, num: o.ttl },
    { node: 'etcd', label: 'loop_wait', value: `${o.loopWait} s`, num: o.loopWait, tone: o.loopWait < PGHA_LOOP_WAIT ? 'bad' : 'neutral' },
    { node: 'etcd', label: 'retry_timeout', value: `${o.retryTimeout} s`, num: o.retryTimeout },
    { node: 'pg1', label: 'Commit acknowledged after', value: o.acked },
    { node: 'pg2', label: 'pg2 lag at the crash', value: mb(o.pg2Lag), num: o.pg2Lag, tone: o.eligible ? 'neutral' : 'bad' },
    { node: 'pg2', label: 'Failover', value: o.failover, tone: o.eligible ? 'good' : 'bad', failure: o.eligible ? undefined : 'No replica eligible to promote' },
    { node: 'pg3', label: 'pg3 follows', value: o.eligible ? 'pg2' : 'no leader yet', tone: o.eligible ? 'good' : 'bad' },
  ]
}

export function pghaConfig(ctx: SimContext): ConfigFile[] {
  const s = pghaParams(ctx.params)
  const o = pghaOutcome(s)
  const files: ConfigFile[] = [{
    node: 'etcd',
    path: '/service/pgha/config (patronictl edit-config)',
    text: [
      `ttl: ${s.ttl}`,
      `loop_wait: ${o.loopWait}${o.loopWait !== PGHA_LOOP_WAIT ? '   # 10 adjusted: loop_wait + 2 * retry_timeout <= ttl' : ''}`,
      `retry_timeout: ${o.retryTimeout}${o.retryTimeout !== PGHA_RETRY_TIMEOUT ? '   # 10 adjusted' : ''}`,
      'maximum_lag_on_failover: 1048576   # the default, 1 MB',
      `synchronous_mode: ${s.sync ? 'on' : 'off'}`,
      'postgresql:',
      '  use_pg_rewind: true',
    ].join('\n'),
  }]
  if (s.sync) files.push({ node: 'pg1', path: '/service/pgha/sync (kept by Patroni)', text: '{"leader": "pg1", "sync_standby": "pg2"}\n# only pg1 or pg2 may be promoted automatically' })
  files.push({
    node: 'pg2',
    path: 'this example',
    text: [
      `pg2 behind pg1 at the crash: ${mb(o.pg2Lag)} = ${o.lagBytes} bytes`,
      `limit: maximum_lag_on_failover = ${PGHA_MAX_LAG} bytes`,
      o.eligible ? `eligible: promoted after the key expires (${s.ttl} s) + ${PGHA_PROMOTE_S} s` : 'not eligible: no automatic failover',
      `workload: ${PGHA_COMMITS_PER_S} commits/s, 4 KB of WAL each = 2 MB/s`,
    ].join('\n'),
  })
  return files
}
